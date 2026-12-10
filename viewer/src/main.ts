import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { FieldError, InvalidFields } from './invalidFields.js'
import { LruMap } from './lru.js'
import { addRegionOverlays, toLatLng } from './regionOverlays.js'
import type { RegionOverlays, SearchPool, SearchSettings } from './regionOverlays.js'
import { regionAt } from './regionGrid.js'
import type { Settings } from './settings.js'
import { constraintsAndScoresInForce, DEFAULT_SETTINGS, formatSettings, parseSettings, searchKey, validateSettings, worldKey } from './settings.js'
import { createSettingsPanel } from './settingsPanel.js'
import { inspectorDetails } from './siteDetails.js'
import type { TileRequest, TileResponse } from './tileWorker.js'
import type { ViewState } from './viewState.js'
import { formatViewState, parseSeed, parseViewState } from './viewState.js'
import type { PoolJob } from './workerPool.js'
import { WorkerPool } from './workerPool.js'
import type { WorldRequest } from './worldgenWorker.js'

const CLOSEST_TILE_ZOOM = -2
const CLOSEST_ZOOM = 0
const FARTHEST_ZOOM = -8
const TILE_SIZE = 256
const CACHED_TILES = 256
const UNCOLOURED = 160

type TilePixels = Exclude<TileResponse, { error: string }>

type Shown = { seed: bigint, settings: Settings, search: SearchSettings }

const mapElement = document.getElementById('map')!
const statusElement = document.getElementById('status')!
const inspectorElement = document.getElementById('inspector')!
const inspectorContent = document.getElementById('inspector-content')!
const settingsElement = document.getElementById('settings')!
showMap().catch((error: unknown) => {
	mapElement.className = 'error'
	mapElement.textContent = String(error)
	throw error
})

async function showMap() {
	const { worldgenData } = await import('./worldgenData.js')
	const worldgenJson = JSON.stringify(worldgenData)
	const workerCount = Math.max(1, Math.min(8, navigator.hardwareConcurrency - 1))
	const tilePool = new WorkerPool<TileRequest, TilePixels>(() => startWorker(new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' }), worldgenJson), workerCount)
	const searchPool: SearchPool = new WorkerPool(() => startWorker(new Worker(new URL('./searchWorker.ts', import.meta.url), { type: 'module' }), worldgenJson), workerCount)
	const jobs = new WeakMap<HTMLElement, PoolJob<TilePixels>>()
	const tiles = new LruMap<string, TilePixels>(CACHED_TILES)
	let tileWorld: WorldRequest | undefined

	class BiomeLayer extends L.GridLayer {
		createTile(coords: L.Coords, done: L.DoneCallback) {
			const canvas = document.createElement('canvas')
			canvas.width = canvas.height = TILE_SIZE
			const world = tileWorld!
			const key = `${world.key} ${coords.z} ${coords.x} ${coords.y}`
			const paint = (tile: TilePixels) => canvas.getContext('2d')!.putImageData(new ImageData(painted(tile, map.hasLayer(biomeColours), map.hasLayer(heightmap)), TILE_SIZE, TILE_SIZE), 0, 0)
			const cached = tiles.get(key)
			if (cached) {
				paint(cached)
				queueMicrotask(() => done(undefined, canvas))
				return canvas
			}
			const blocksPerPixel = 2 ** -coords.z
			const job = tilePool.run({ world, originX: coords.x * TILE_SIZE * blocksPerPixel, originZ: coords.y * TILE_SIZE * blocksPerPixel, blocksPerPixel, size: TILE_SIZE })
			jobs.set(canvas, job)
			job.promise.then(
				tile => {
					tiles.set(key, tile)
					paint(tile)
					done(undefined, canvas)
				},
				error => done(error, canvas),
			)
			return canvas
		}
	}

	const map = L.map(mapElement, { crs: L.CRS.Simple, minZoom: FARTHEST_ZOOM, maxZoom: CLOSEST_ZOOM })
	const biomeLayer = new BiomeLayer({ tileSize: TILE_SIZE, className: 'biome-tiles', minZoom: FARTHEST_ZOOM, maxNativeZoom: CLOSEST_TILE_ZOOM, maxZoom: CLOSEST_ZOOM })
		.on('tileunload', (event: L.TileEvent) => jobs.get(event.tile)?.cancel())
	const overlays = addRegionOverlays(map, searchPool, text => { statusElement.textContent = text })
	const biomeColours = L.layerGroup().addTo(map)
	overlays.layers.addOverlay(biomeColours, 'Biome colours')
	const heightmap = L.layerGroup()
	overlays.layers.addOverlay(heightmap, 'Heightmap')
	map.on('overlayadd overlayremove', event => {
		if (event.layer === biomeColours || event.layer === heightmap) biomeLayer.redraw()
	})
	let shown: Shown | undefined
	const inspector = inspectClickedBlocks(map, searchPool, () => shown, overlays)
	document.getElementById('inspector-close')!.onclick = () => inspector.clear()

	const panel = createSettingsPanel(settingsElement, worldgenData.biomeRegistry, {
		onChange: (seedText, settings) => {
			if (show(seedText, settings)) history.pushState(null, '', locationOf(shown!))
		},
		onError: message => showInvalid([{ field: null, message }]),
	})

	function show(seedText: string, settings: Settings) {
		let seed: bigint
		let valid: ReturnType<typeof validateSettings>
		try {
			seed = parseSeed(seedText)
		} catch (error) {
			showInvalid([{ field: 'seed', message: (error as Error).message }])
			return false
		}
		try {
			valid = validateSettings(settings, worldgenData.biomeRegistry)
		} catch (error) {
			showInvalid((error as InvalidFields).errors)
			return false
		}
		const world: WorldRequest = { key: worldKey(seed, settings.tectonic), seed: seed.toString(), tectonic: settings.tectonic }
		const search = { key: searchKey(seed, settings), regionGrid: valid.regionGrid, minimumSiteScore: settings.minimumSiteScore, constraintsAndScores: constraintsAndScoresInForce(settings.constraintsAndScores) }
		shown = { seed, settings, search: { key: search.key, world, search, data: valid.constraintsAndScores } }
		panel.showErrors([])
		if (tileWorld?.key !== world.key) {
			tileWorld = world
			biomeLayer.redraw()
		}
		biomeLayer.addTo(map)
		overlays.show(shown.search)
		return true
	}

	function showInvalid(errors: FieldError[]) {
		shown = undefined
		biomeLayer.remove()
		overlays.show(undefined)
		inspector.clear()
		panel.showErrors(errors)
		statusElement.textContent = `Nothing is drawn until the settings are fixed: ${errors.map(error => error.message).join('; ')}`
	}

	function locationOf({ seed, settings }: Shown) {
		const centre = map.getCenter()
		const view: ViewState = { seed, x: Math.round(centre.lng), z: Math.round(-centre.lat), zoom: map.getZoom() }
		const settingsParams = formatSettings(settings)
		return `?${formatViewState(view)}${settingsParams === '' ? '' : `&${settingsParams}`}`
	}

	function showLocation() {
		const view = parseViewState(location.search)
		// setView fires moveend, which must not write the previous settings into this history entry.
		shown = undefined
		map.setView(toLatLng(view.x, view.z), Math.min(CLOSEST_ZOOM, Math.max(FARTHEST_ZOOM, view.zoom)))
		let settings: Settings
		try {
			settings = parseSettings(location.search)
		} catch (error) {
			panel.show(view.seed.toString(), DEFAULT_SETTINGS)
			showInvalid([{ field: null, message: (error as Error).message }])
			return
		}
		panel.show(view.seed.toString(), settings)
		show(view.seed.toString(), settings)
	}

	map.on('moveend', () => {
		if (shown) history.replaceState(null, '', locationOf(shown))
	})
	window.addEventListener('popstate', showLocation)
	showLocation()
}

function painted({ pixels, shade }: TilePixels, coloured: boolean, shaded: boolean) {
	if (coloured && !shaded) return pixels
	const result = new Uint8ClampedArray(pixels.length)
	for (let i = 0; i < shade.length; i++) {
		for (let channel = 0; channel < 3; channel++) {
			const base = coloured ? pixels[i * 4 + channel] : UNCOLOURED
			result[i * 4 + channel] = shaded ? base * shade[i] / 128 : base
		}
		result[i * 4 + 3] = 255
	}
	return result
}

// Each worker takes the worldgen data as its first message, so the page downloads it once.
function startWorker(worker: Worker, worldgenJson: string) {
	worker.postMessage(worldgenJson)
	return worker
}

function inspectClickedBlocks(map: L.Map, pool: SearchPool, current: () => Shown | undefined, overlays: Pick<RegionOverlays, 'searchOf' | 'knownCellsAround'>) {
	const marker = L.circleMarker([0, 0], { radius: 5, color: '#ff00ff', weight: 2, fill: false, interactive: false })
	let latestClick = 0
	map.on('click', (event: L.LeafletMouseEvent) => {
		const shown = current()
		if (!shown) return
		const { world, search } = shown.search
		const x = Math.floor(event.latlng.lng)
		const z = Math.floor(-event.latlng.lat)
		const click = ++latestClick
		marker.setLatLng(toLatLng(x + 0.5, z + 0.5)).addTo(map)
		inspectorElement.hidden = false
		inspectorContent.replaceChildren(`Surveying block (${x}, ${z}) at its ground height…`)
		const region = regionAt(search.regionGrid, x, z)
		pool.run({ kind: 'survey', world, search, x, z, cells: overlays.knownCellsAround(region) }, { urgent: true }).promise.then(result => {
			if (!('survey' in result)) throw new Error(`Expected a Survey of block (${x}, ${z})`)
			if (click === latestClick && current() === shown) inspectorContent.replaceChildren(...inspectorDetails(result.survey, result.terms, result.verdicts, overlays.searchOf(region)))
		}).catch((error: unknown) => {
			if (click === latestClick) inspectorContent.replaceChildren(`Could not Survey block (${x}, ${z}): ${error}`)
		})
	})
	return {
		clear() {
			latestClick++
			marker.remove()
			inspectorElement.hidden = true
		},
	}
}
