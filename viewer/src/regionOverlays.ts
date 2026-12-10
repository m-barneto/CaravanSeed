import L from 'leaflet'
import type { ConstraintsAndScores, EntryKind, ScoreTerm } from './constraintsAndScores.js'
import { cellsAround, sumOfTerms } from './constraintsAndScores.js'
import { LruMap } from './lru.js'
import type { RegionSearch } from './regionSearch.js'
import type { BlockBounds, RegionCoords } from './regionView.js'
import { regionsOnScreen } from './regionView.js'
import type { SearchSettingsRequest, SearchWorkerRequest, SearchWorkerResult } from './searchWorker.js'
import { candidateSiteDetails } from './siteDetails.js'
import type { CellBlock } from './surveyor.js'
import type { PoolJob, WorkerPool } from './workerPool.js'
import type { WorldRequest } from './worldgenWorker.js'

export type SearchPool = WorkerPool<SearchWorkerRequest, SearchWorkerResult>

export type RegionOverlays = ReturnType<typeof addRegionOverlays>

// key is the same for every seed and settings that give the same Region Searches.
export type SearchSettings = { key: string, world: WorldRequest, search: SearchSettingsRequest, data: ConstraintsAndScores }

const BIOME_TIE_COLOUR = '#00ffff'
const RULED_OUT_COLOUR = '#e8392f'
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

// One checkbox per Constraint and per Score, grouped, so a few can be shown alone.
function layerGroupsControl(onChange: (hidden: Set<string>) => void) {
	const hidden = new Set<string>()
	const control = new L.Control({ position: 'topright' })
	const element = L.DomUtil.create('div', 'leaflet-control-layers layer-groups')
	L.DomEvent.disableClickPropagation(element)
	L.DomEvent.disableScrollPropagation(element)
	control.onAdd = () => element
	let ids: Record<EntryKind, string[]> = { constraints: [], scores: [] }

	function render() {
		element.replaceChildren()
		for (const kind of ['constraints', 'scores'] as const) {
			const keys = ids[kind].map(id => `${kind}:${id}`)
			const shown = keys.filter(key => !hidden.has(key)).length
			const all = Object.assign(document.createElement('input'), { type: 'checkbox', checked: shown === keys.length, indeterminate: shown > 0 && shown < keys.length })
			all.onchange = () => {
				for (const key of keys) all.checked ? hidden.delete(key) : hidden.add(key)
				changed()
			}
			const heading = document.createElement('label')
			heading.append(all, kind === 'constraints' ? ' Constraints' : ' Scores')
			element.append(heading)
			for (const key of keys) {
				const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !hidden.has(key) })
				box.onchange = () => {
					box.checked ? hidden.delete(key) : hidden.add(key)
					changed()
				}
				const only = Object.assign(document.createElement('button'), { type: 'button', textContent: 'only', title: 'Show only this layer' })
				only.onclick = () => {
					for (const kind of ['constraints', 'scores'] as const) for (const id of ids[kind]) hidden.add(`${kind}:${id}`)
					hidden.delete(key)
					changed()
				}
				const row = document.createElement('label')
				row.className = 'row'
				row.append(box, ` ${key.slice(kind.length + 1)} `, only)
				element.append(row)
			}
		}
	}

	function changed() {
		render()
		onChange(hidden)
	}

	return {
		control,
		show(data: ConstraintsAndScores) {
			ids = { constraints: data.constraints.map(c => c.id), scores: data.scores.map(s => s.id) }
			render()
		},
	}
}

export function addRegionOverlays(map: L.Map, pool: SearchPool, showStatus: (text: string) => void) {
	const renderer = L.canvas({ padding: 0.5 })
	const regionsLayer = L.layerGroup().addTo(map)
	const regionSearchesLayer = L.layerGroup().addTo(map)
	const candidateSitesLayer = L.layerGroup().addTo(map)
	const biomeTiesLayer = L.layerGroup().addTo(map)
	const layers = L.control.layers(undefined, { 'Regions': regionsLayer, 'Region Searches': regionSearchesLayer, 'Biome Ties': biomeTiesLayer, 'Candidate Sites': candidateSitesLayer }, { collapsed: false }).addTo(map)
	let hidden = new Set<string>()
	const layerGroups = layerGroupsControl(changed => {
		hidden = changed
		updateScoreRange()
		for (const key of [...drawn.keys()]) undraw(key)
		refresh()
	})
	layerGroups.control.addTo(map)

	const legend = new L.Control({ position: 'bottomright' })
	legend.onAdd = () => {
		const swatch = (colour: string, label: string) => `<div><i style="background:${colour}"></i>${label}</div>`
		const element = L.DomUtil.create('div', 'legend')
		element.innerHTML = [
			swatch(heatColour(1), 'passes, high Site Score'),
			swatch(heatColour(0), 'passes, low Site Score'),
			swatch(RULED_OUT_COLOUR, 'ruled out by a Constraint'),
			swatch(BIOME_TIE_COLOUR, 'Biome Tie'),
		].join('')
		return element
	}
	legend.addTo(map)

	const searchesBySettings = new LruMap<string, Map<string, RegionSearch>>(CACHED_SETTINGS)
	// The cell blocks taken so far by world and Region grid, then by Region: every search shares them, whatever its Constraints and Scores.
	const cellsByWorld = new LruMap<string, Map<string, CellBlock>>(CACHED_SETTINGS)
	const cellJobs = new Map<string, PoolJob<SearchWorkerResult>>()
	let settings: SearchSettings | undefined
	let searches = new Map<string, RegionSearch>()
	let lowestSiteScore = 0
	let highestSiteScore = 0
	const pending = new Map<string, PoolJob<SearchWorkerResult>>()
	const drawn = new Map<string, L.Layer[]>()
	const failures: string[] = []
	let onScreen = new Set<string>()

	const shownConstraint = (id: string) => !hidden.has(`constraints:${id}`)
	const shownScore = (id: string) => !hidden.has(`scores:${id}`)
	const shownTerms = (terms: ScoreTerm[]) => terms.filter(term => shownScore(term.id))
	const scoredColour = (terms: ScoreTerm[]) => heatColour((sumOfTerms(shownTerms(terms)) - lowestSiteScore) / (highestSiteScore - lowestSiteScore))

	function updateScoreRange() {
		const weights = (settings?.data.scores ?? []).filter(score => shownScore(score.id)).map(score => score.weight)
		lowestSiteScore = weights.reduce((sum, weight) => sum + Math.min(0, weight), 0)
		highestSiteScore = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0)
	}

	function draw(key: string, search: RegionSearch) {
		const { coarseSpacing } = search.region.grid
		const half = coarseSpacing / 2
		const shape = { renderer, interactive: false, stroke: false, fillOpacity: 0.7 }
		const searchShapes = L.layerGroup()
		const tieShapes = L.layerGroup()
		const cell = (x: number, z: number, fillColor: string) => L.rectangle(blockSquare(x - half, z - half, coarseSpacing), { ...shape, fillColor }).addTo(fillColor === BIOME_TIE_COLOUR ? tieShapes : searchShapes)
		const anyScoreShown = settings!.data.scores.some(score => shownScore(score.id))
		for (const { sighting, ruledOutBy } of search.sightings) {
			if (sighting.biomeTie) cell(sighting.x, sighting.z, BIOME_TIE_COLOUR)
			else if (ruledOutBy !== null && shownConstraint(ruledOutBy)) cell(sighting.x, sighting.z, RULED_OUT_COLOUR)
		}
		for (const { survey, ruledOutBy, terms } of search.surveys) {
			if (survey.biomeTie) cell(survey.sighting.x, survey.sighting.z, BIOME_TIE_COLOUR)
			else if (ruledOutBy !== null) {
				if (shownConstraint(ruledOutBy)) cell(survey.sighting.x, survey.sighting.z, RULED_OUT_COLOUR)
			} else if (anyScoreShown) cell(survey.sighting.x, survey.sighting.z, scoredColour(terms))
		}
		const layers: L.Layer[] = [searchShapes.addTo(regionSearchesLayer), tieShapes.addTo(biomeTiesLayer)]
		const site = search.candidateSite
		if (site !== null) {
			const marker = L.circleMarker(toLatLng(site.x + 0.5, site.z + 0.5), { renderer, radius: 6, color: '#ffffff', weight: 2, fillColor: '#000000', fillOpacity: 1 })
				.bindTooltip(candidateSiteDetails(search))
			layers.push(marker.addTo(candidateSitesLayer))
		}
		drawn.set(key, layers)
	}

	function undraw(key: string) {
		for (const layer of drawn.get(key)!) {
			regionSearchesLayer.removeLayer(layer)
			biomeTiesLayer.removeLayer(layer)
			candidateSitesLayer.removeLayer(layer)
		}
		drawn.delete(key)
	}

	const cellsKey = ({ world, search }: SearchSettings) => `${world.key} ${search.regionGrid.size} ${search.regionGrid.coarseSpacing}`

	// The Regions whose cell blocks a search of region reads.
	function regionsAround(region: RegionCoords, shown: SearchSettings): RegionCoords[] {
		const { size, coarseSpacing } = shown.search.regionGrid
		const reach = Math.ceil(cellsAround(shown.data) / (size / coarseSpacing))
		const around: RegionCoords[] = []
		for (let x = region.x - reach; x <= region.x + reach; x++) {
			for (let z = region.z - reach; z <= region.z + reach; z++) around.push({ x, z })
		}
		return around
	}

	function cellBlock(region: RegionCoords, shown: SearchSettings): Promise<CellBlock> {
		const cells = cellsByWorld.getOrCreate(cellsKey(shown), () => new Map())
		const known = cells.get(regionKey(region))
		if (known) return Promise.resolve(known)
		const jobKey = `${cellsKey(shown)} ${regionKey(region)}`
		let job = cellJobs.get(jobKey)
		if (!job) {
			const started = pool.run({ kind: 'cells', world: shown.world, search: shown.search, regionX: region.x, regionZ: region.z })
			cellJobs.set(jobKey, started)
			const done = () => {
				if (cellJobs.get(jobKey) === started) cellJobs.delete(jobKey)
			}
			started.promise.then(result => {
				if ('cells' in result) cells.set(regionKey(region), result.cells)
				done()
			}, done)
			job = started
		}
		return job.promise.then(result => {
			if (!('cells' in result)) throw new Error(`Expected the cell block of Region (${regionKey(region)})`)
			return result.cells
		})
	}

	// Cancels the cell jobs no pending search waits on; one already running still keeps its cell block.
	function cancelUnneededCellJobs() {
		const needed = new Set<string>()
		if (settings) {
			for (const key of pending.keys()) {
				const [x, z] = key.split(',').map(Number)
				for (const region of regionsAround({ x, z }, settings)) needed.add(`${cellsKey(settings)} ${regionKey(region)}`)
			}
		}
		for (const [jobKey, job] of cellJobs) {
			if (!needed.has(jobKey)) {
				job.cancel()
				cellJobs.delete(jobKey)
			}
		}
	}

	// Waits for the cell blocks around region, then searches it; like a pool job, a cancelled one never settles.
	function searchJob(region: RegionCoords, shown: SearchSettings): PoolJob<SearchWorkerResult> {
		let cancelled = false
		let job: PoolJob<SearchWorkerResult> | undefined
		const promise = Promise.all(regionsAround(region, shown).map(around => cellBlock(around, shown))).then(cells => {
			if (cancelled) return new Promise<never>(() => {})
			job = pool.run({ kind: 'search', world: shown.world, search: shown.search, regionX: region.x, regionZ: region.z, cells })
			return job.promise
		})
		return {
			promise,
			cancel() {
				cancelled = true
				job?.cancel()
			},
		}
	}

	function request(region: RegionCoords, shown: SearchSettings) {
		const key = regionKey(region)
		const job = searchJob(region, shown)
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
		const done = [...onScreen].filter(key => searches.has(key)).length
		const failed = failures.length > 0 ? ` Failed: ${failures.join('; ')}` : ''
		showStatus(`Region Searches on screen: ${done} of ${onScreen.size} done.${failed}`)
	}

	function refresh() {
		const visible = settings ? regionsOnScreen(settings.search.regionGrid, screenBounds(map)) : []
		onScreen = new Set(visible.map(regionKey))
		regionsLayer.clearLayers()
		for (const { x, z } of visible) {
			const grid = settings!.search.regionGrid
			L.rectangle(blockSquare(x * grid.size, z * grid.size, grid.size), { renderer, interactive: false, fill: false, color: REGION_COLOUR, weight: 1 }).addTo(regionsLayer)
		}
		const searching = map.hasLayer(regionSearchesLayer) || map.hasLayer(biomeTiesLayer) || map.hasLayer(candidateSitesLayer)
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
		cancelUnneededCellJobs()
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
			layerGroups.show(shown.data)
		}
		updateScoreRange()
		refresh()
	}

	map.on('moveend overlayadd overlayremove', refresh)
	// The cell blocks taken so far around region.
	function knownCellsAround(region: RegionCoords): CellBlock[] {
		if (!settings) return []
		const cells = cellsByWorld.get(cellsKey(settings))
		return regionsAround(region, settings).flatMap(around => cells?.get(regionKey(around)) ?? [])
	}

	return { layers, searchOf: (region: RegionCoords) => searches.get(regionKey(region)), knownCellsAround, show }
}

function screenBounds(map: L.Map): BlockBounds {
	const bounds = map.getBounds()
	return { minX: bounds.getWest(), minZ: -bounds.getNorth(), maxX: bounds.getEast(), maxZ: -bounds.getSouth() }
}
