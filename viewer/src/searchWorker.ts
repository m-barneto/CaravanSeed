import tectonicConfigText from '../../fixtures/tectonic-default/tectonic.json?raw'
import biomeTable from '../../fixtures/tectonic-default/overworld_biome_table.json'
import type { RegionSearch } from './regionSearch.js'
import { searchRegion } from './regionSearch.js'
import { constraintsAndScores, regionGrid } from './searchSettings.js'
import type { Survey, Surveyor } from './surveyor.js'
import { createSurveyor } from './surveyor.js'
import { parseTectonicConfig } from './tectonic.js'
import type { BiomeTableEntry, DatapackFile } from './world.js'
import { createWorld } from './world.js'

export type SearchWorkerRequest = { seed: string } & ({ kind: 'search', regionX: number, regionZ: number } | { kind: 'survey', x: number, z: number })
export type SearchWorkerResult = { search: RegionSearch } | { survey: Survey }

const worldgenFiles = import.meta.glob<unknown>([
	'../../fixtures/vanilla-1.21.1/data/*/worldgen/{density_function,noise,noise_settings}/**/*.json',
	'../../fixtures/tectonic-3.0.28/data/*/worldgen/{density_function,noise,noise_settings}/**/*.json',
], { eager: true, import: 'default' })

const datapacks: DatapackFile[] = Object.entries(worldgenFiles)
	.sort(([a], [b]) => Number(a.includes('/tectonic-')) - Number(b.includes('/tectonic-')))
	.map(([file, json]) => ({ path: file.substring(file.indexOf('/data/') + 1), json }))
const tectonicConfig = parseTectonicConfig(tectonicConfigText)
const biomeTableEntries = (biomeTable as { entries: BiomeTableEntry[] }).entries

let surveyor: Surveyor | undefined
let surveyorSeed: string | undefined

self.onmessage = (event: MessageEvent<SearchWorkerRequest>) => {
	try {
		self.postMessage(handle(event.data))
	} catch (error) {
		self.postMessage({ error: String(error) })
	}
}

function handle(request: SearchWorkerRequest): SearchWorkerResult {
	if (request.seed !== surveyorSeed) {
		surveyor = createSurveyor(createWorld(datapacks, tectonicConfig, BigInt(request.seed), biomeTableEntries), regionGrid)
		surveyorSeed = request.seed
	}
	if (request.kind === 'search') {
		return { search: searchRegion({ grid: regionGrid, x: request.regionX, z: request.regionZ }, surveyor!, constraintsAndScores) }
	}
	return { survey: surveyor!.survey(request.x, request.z) }
}
