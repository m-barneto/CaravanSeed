import L from 'leaflet'
import type { ConstraintsAndScores } from './constraintsAndScores.js'
import { LruMap } from './lru.js'
import type { RegionSearch } from './regionSearch.js'
import type { BlockBounds, RegionCoords } from './regionView.js'
import { regionsOnScreen, regionsVisibleAtZoom } from './regionView.js'
import type { SearchSettingsRequest, SearchWorkerRequest, SearchWorkerResult } from './searchWorker.js'
import { candidateSiteDetails } from './siteDetails.js'
import type { PoolJob, WorkerPool } from './workerPool.js'
import type { WorldRequest } from './worldgenWorker.js'

export type SearchPool = WorkerPool<SearchWorkerRequest, SearchWorkerResult>

// key is the same for every seed and settings that give the same Region Searches.
export type SearchSettings = { key: string, world: WorldRequest, search: SearchSettingsRequest, data: ConstraintsAndScores }

const BIOME_TIE_COLOUR = '#00ffff'
const RULED_OUT_COLOUR = '#e8392f'
const REFINED_CELL_COLOUR = '#ffeb3b'
const REGION_COLOUR = '#ffffff'
const VIRIDIS: [number, number, number][] = [[68, 1, 84], [33, 145, 140], [253, 231, 37]]
const CACHED_SETTINGS = 8

export function toLatLng(x: number, z: number) {
	return L.latLng(-z, x)
}

function blockSquare(x: number, z: number, width: number) {
	return L.latLngBounds(toLatLng(x, z), toLatLng(x + width, z + width))
}

function heatColour(fraction: number) {
	const scaled = Math.min(1, Math.max(0, fraction)) * (VIRIDIS.length - 1)
	const index = Math.min(VIRIDIS.length - 2, Math.floor(scaled))
	const [from, to] = [VIRIDIS[index], VIRIDIS[index + 1]]
	const channel = (i: number) => Math.round(from[i] + (to[i] - from[i]) * (scaled - index))
	return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`
}

function regionKey({ x, z }: RegionCoords) {
	return `${x},${z}`
}

export function addRegionOverlays(map: L.Map, pool: SearchPool, showStatus: (text: string) => void) {
	const renderer = L.canvas({ padding: 0.5 })
	const regionsLayer = L.layerGroup().addTo(map)
	const regionSearchesLayer = L.layerGroup().addTo(map)
	const candidateSitesLayer = L.layerGroup().addTo(map)
	const layers = L.control.layers(undefined, { 'Regions': regionsLayer, 'Region Searches': regionSearchesLayer, 'Candidate Sites': candidateSitesLayer }, { collapsed: false }).addTo(map)

	const legend = new L.Control({ position: 'bottomright' })
	legend.onAdd = () => {
		const swatch = (colour: string, label: string) => `<div><i style="background:${colour}"></i>${label}</div>`
		const element = L.DomUtil.create('div', 'legend')
		element.innerHTML = [
			swatch(heatColour(1), 'passes, high Estimate or Site Score'),
			swatch(heatColour(0), 'passes, low Estimate or Site Score'),
			swatch(RULED_OUT_COLOUR, 'ruled out by a Constraint'),
			swatch(BIOME_TIE_COLOUR, 'Biome Tie'),
			`<div><i style="border:2px solid ${REFINED_CELL_COLOUR}"></i>refined cell</div>`,
			'<div>faint squares: coarse Sightings; solid: fine Surveys</div>',
		].join('')
		return element
	}
	legend.addTo(map)

	const searchesBySettings = new LruMap<string, Map<string, RegionSearch>>(CACHED_SETTINGS)
	let settings: SearchSettings | undefined
	let searches = new Map<string, RegionSearch>()
	let lowestSiteScore = 0
	let highestSiteScore = 0
	const pending = new Map<string, PoolJob<SearchWorkerResult>>()
	const drawn = new Map<string, L.Layer[]>()
	const failures: string[] = []
	let onScreen = new Set<string>()

	const colourOf = (ruledOutBy: string | null, biomeTie: boolean, score: number) =>
		biomeTie ? BIOME_TIE_COLOUR : ruledOutBy !== null ? RULED_OUT_COLOUR : heatColour((score - lowestSiteScore) / (highestSiteScore - lowestSiteScore))

	function draw(key: string, search: RegionSearch) {
		const { coarseSpacing, fineSpacing } = search.region.grid
		const half = coarseSpacing / 2
		const shape = { renderer, interactive: false }
		const searchShapes = L.layerGroup()
		for (const { sighting, ruledOutBy, estimate } of search.sightings) {
			L.rectangle(blockSquare(sighting.x - half, sighting.z - half, coarseSpacing), { ...shape, stroke: false, fillColor: colourOf(ruledOutBy, sighting.biomeTie, estimate), fillOpacity: 0.55 }).addTo(searchShapes)
		}
		for (const { survey, ruledOutBy, siteScore } of search.surveys) {
			L.rectangle(blockSquare(survey.sighting.x, survey.sighting.z, fineSpacing), { ...shape, stroke: false, fillColor: colourOf(ruledOutBy, survey.biomeTie, siteScore), fillOpacity: 0.9 }).addTo(searchShapes)
		}
		for (const { sighting } of search.sightings.filter(j => j.refined)) {
			L.rectangle(blockSquare(sighting.x - half, sighting.z - half, coarseSpacing), { ...shape, fill: false, color: REFINED_CELL_COLOUR, weight: 1.5 }).addTo(searchShapes)
		}
		const layers: L.Layer[] = [searchShapes.addTo(regionSearchesLayer)]
		const site = search.candidateSite
		if (site !== null) {
			const marker = L.circleMarker(toLatLng(site.x + 0.5, site.z + 0.5), { renderer, radius: 6, color: '#ffffff', weight: 2, fillColor: '#000000', fillOpacity: 1 })
				.bindTooltip(candidateSiteDetails(search, settings!.data))
			layers.push(marker.addTo(candidateSitesLayer))
		}
		drawn.set(key, layers)
	}

	function undraw(key: string) {
		for (const layer of drawn.get(key)!) {
			regionSearchesLayer.removeLayer(layer)
			candidateSitesLayer.removeLayer(layer)
		}
		drawn.delete(key)
	}

	function request(region: RegionCoords, { world, search }: SearchSettings) {
		const key = regionKey(region)
		const job = pool.run({ kind: 'search', world, search, regionX: region.x, regionZ: region.z })
		const searchesOfJob = searches
		pending.set(key, job)
		job.promise.then(result => {
			if (!('search' in result)) throw new Error(`Expected a Region Search for Region (${key})`)
			searchesOfJob.set(key, result.search)
			if (searchesOfJob !== searches) return
			if (pending.get(key) === job) pending.delete(key)
			if (onScreen.has(key) && !drawn.has(key)) draw(key, result.search)
			updateStatus()
		}).catch((error: unknown) => {
			if (searchesOfJob !== searches) return
			if (pending.get(key) === job) pending.delete(key)
			failures.push(`Region (${key}): ${error}`)
			updateStatus()
		})
	}

	function updateStatus() {
		if (!settings) return
		if (!regionsVisibleAtZoom(settings.search.regionGrid, map.getZoom())) {
			showStatus('Zoom in to see Regions and their Region Searches.')
			return
		}
		const done = [...onScreen].filter(key => searches.has(key)).length
		const failed = failures.length > 0 ? ` Failed: ${failures.join('; ')}` : ''
		showStatus(`Region Searches on screen: ${done} of ${onScreen.size} done.${failed}`)
	}

	function refresh() {
		const visible = settings ? regionsOnScreen(settings.search.regionGrid, screenBounds(map), map.getZoom()) : []
		onScreen = new Set(visible.map(regionKey))
		regionsLayer.clearLayers()
		for (const { x, z } of visible) {
			const grid = settings!.search.regionGrid
			L.rectangle(blockSquare(x * grid.size, z * grid.size, grid.size), { renderer, interactive: false, fill: false, color: REGION_COLOUR, weight: 1 }).addTo(regionsLayer)
		}
		const searching = map.hasLayer(regionSearchesLayer) || map.hasLayer(candidateSitesLayer)
		for (const [key, job] of pending) {
			if (!searching || !onScreen.has(key)) {
				job.cancel()
				pending.delete(key)
			}
		}
		for (const key of [...drawn.keys()]) {
			if (!onScreen.has(key)) undraw(key)
		}
		for (const region of visible) {
			const key = regionKey(region)
			const search = searches.get(key)
			if (search && !drawn.has(key)) draw(key, search)
			else if (!search && searching && !pending.has(key)) request(region, settings!)
		}
		updateStatus()
	}

	function show(shown: SearchSettings | undefined) {
		for (const job of pending.values()) job.cancel()
		pending.clear()
		for (const key of [...drawn.keys()]) undraw(key)
		failures.length = 0
		settings = shown
		if (shown) {
			searches = searchesBySettings.getOrCreate(shown.key, () => new Map())
			lowestSiteScore = shown.data.scores.reduce((sum, score) => sum + Math.min(0, score.weight), 0)
			highestSiteScore = shown.data.scores.reduce((sum, score) => sum + Math.max(0, score.weight), 0)
		}
		refresh()
	}

	map.on('moveend overlayadd overlayremove', refresh)
	return { layers, searchOf: (region: RegionCoords) => searches.get(regionKey(region)), show }
}

function screenBounds(map: L.Map): BlockBounds {
	const bounds = map.getBounds()
	return { minX: bounds.getWest(), minZ: -bounds.getNorth(), maxX: bounds.getEast(), maxZ: -bounds.getSouth() }
}
