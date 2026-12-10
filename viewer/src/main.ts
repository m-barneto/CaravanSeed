import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { addRegionOverlays, toLatLng } from './regionOverlays.js'
import type { SearchPool } from './regionOverlays.js'
import type { RegionSearch } from './regionSearch.js'
import { regionAt } from './regionGrid.js'
import { constraintsAndScores, regionGrid } from './searchSettings.js'
import { inspectorDetails } from './siteDetails.js'
import type { TileRequest, TileResponse } from './tileWorker.js'
import { formatViewState, parseViewState } from './viewState.js'
import type { PoolJob } from './workerPool.js'
import { WorkerPool } from './workerPool.js'

const CLOSEST_TILE_ZOOM = -2
const CLOSEST_ZOOM = 0
const FARTHEST_ZOOM = -8
const TILE_SIZE = 256

type TilePixels = Exclude<TileResponse, { error: string }>

const mapElement = document.getElementById('map')!
const statusElement = document.getElementById('status')!
const inspectorElement = document.getElementById('inspector')!
try {
	showMap()
} catch (error) {
	mapElement.className = 'error'
	mapElement.textContent = String(error)
	throw error
}

function showMap() {
	const view = parseViewState(location.search)
	const seed = view.seed.toString()
	const workerCount = Math.max(1, Math.min(8, navigator.hardwareConcurrency - 1))
	const tilePool = new WorkerPool<TileRequest, TilePixels>(() => new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' }), workerCount)
	const searchPool: SearchPool = new WorkerPool(() => new Worker(new URL('./searchWorker.ts', import.meta.url), { type: 'module' }), workerCount)
	const jobs = new WeakMap<HTMLElement, PoolJob<TilePixels>>()

	class BiomeLayer extends L.GridLayer {
		createTile(coords: L.Coords, done: L.DoneCallback) {
			const canvas = document.createElement('canvas')
			canvas.width = canvas.height = TILE_SIZE
			const blocksPerPixel = 2 ** -coords.z
			const job = tilePool.run({ seed, originX: coords.x * TILE_SIZE * blocksPerPixel, originZ: coords.y * TILE_SIZE * blocksPerPixel, blocksPerPixel, size: TILE_SIZE })
			jobs.set(canvas, job)
			job.promise.then(
				({ pixels }) => {
					canvas.getContext('2d')!.putImageData(new ImageData(pixels, TILE_SIZE, TILE_SIZE), 0, 0)
					done(undefined, canvas)
				},
				error => done(error, canvas),
			)
			return canvas
		}
	}

	const map = L.map(mapElement, { crs: L.CRS.Simple, minZoom: FARTHEST_ZOOM, maxZoom: CLOSEST_ZOOM })
	new BiomeLayer({ tileSize: TILE_SIZE, className: 'biome-tiles', minZoom: FARTHEST_ZOOM, maxNativeZoom: CLOSEST_TILE_ZOOM, maxZoom: CLOSEST_ZOOM })
		.on('tileunload', (event: L.TileEvent) => jobs.get(event.tile)?.cancel())
		.addTo(map)
	map.setView(toLatLng(view.x, view.z), Math.min(CLOSEST_ZOOM, Math.max(FARTHEST_ZOOM, view.zoom)))
	map.on('moveend', () => {
		const centre = map.getCenter()
		const search = formatViewState({ seed: view.seed, x: Math.round(centre.lng), z: Math.round(-centre.lat), zoom: map.getZoom() })
		history.replaceState(null, '', `?${search}`)
	})
	const overlays = addRegionOverlays(map, searchPool, seed, regionGrid, constraintsAndScores, text => { statusElement.textContent = text })
	inspectClickedBlocks(map, searchPool, seed, region => overlays.searchOf(region))
}

function inspectClickedBlocks(map: L.Map, pool: SearchPool, seed: string, searchOf: (region: { x: number, z: number }) => RegionSearch | undefined) {
	const marker = L.circleMarker([0, 0], { radius: 5, color: '#ff00ff', weight: 2, fill: false, interactive: false })
	let latestClick = 0
	map.on('click', (event: L.LeafletMouseEvent) => {
		const x = Math.floor(event.latlng.lng)
		const z = Math.floor(-event.latlng.lat)
		const click = ++latestClick
		marker.setLatLng(toLatLng(x + 0.5, z + 0.5)).addTo(map)
		inspectorElement.hidden = false
		inspectorElement.replaceChildren(`Surveying block (${x}, ${z}) at its ground height…`)
		pool.run({ kind: 'survey', seed, x, z }, { urgent: true }).promise.then(result => {
			if (!('survey' in result)) throw new Error(`Expected a Survey of block (${x}, ${z})`)
			if (click === latestClick) inspectorElement.replaceChildren(...inspectorDetails(result.survey, constraintsAndScores, searchOf(regionAt(regionGrid, x, z))))
		}).catch((error: unknown) => {
			if (click === latestClick) inspectorElement.replaceChildren(`Could not Survey block (${x}, ${z}): ${error}`)
		})
	})
}
