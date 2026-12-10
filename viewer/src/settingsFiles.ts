import { strToU8, zipSync } from 'fflate'
import { CONSTRAINTS_AND_SCORES_BASES, datapackEntry } from './builtInConstraintsAndScores.js'
import type { RegionGrid } from './regionGrid.js'
import type { ConstraintsAndScoresJson, LayeredConstraintsAndScores } from './settings.js'
import { canonicalJson, constraintsAndScoresInForce, DEFAULT_REGION_GRID, REGION_GRID_KEYS } from './settings.js'
import type { TectonicConfig } from './tectonicSettings.js'
import { completeTectonicConfig, parseTectonicConfig } from './tectonicSettings.js'

// A file of a datapack folder, at its path relative to the folder picked.
export type TextFile = { path: string, text: string }

// The data pack format of Minecraft 1.21.1, from its version.json.
const DATA_PACK_FORMAT = 48

export function exportTectonicJson(config: TectonicConfig): string {
	return `${JSON.stringify(config, null, 2)}\n`
}

export function importTectonicJson(text: string): TectonicConfig {
	return completeTectonicConfig(parseTectonicConfig(text))
}

export function exportServerConfig(grid: RegionGrid): string {
	return (Object.entries(REGION_GRID_KEYS) as [keyof RegionGrid, string][]).map(([field, key]) => `${key} = ${grid[field]}\n`).join('')
}

// Reads the RegionGrid from caravanseed-server.toml; a missing value takes its default, like NeoForge.
export function importServerConfig(text: string): RegionGrid {
	const grid = { ...DEFAULT_REGION_GRID }
	const fields = Object.entries(REGION_GRID_KEYS) as [keyof RegionGrid, string][]
	for (const line of text.split(/\r?\n/)) {
		const content = line.replace(/#.*$/, '').trim()
		if (content === '') continue
		const match = content.match(/^([a-z_]+)\s*=\s*(-?\d+)$/)
		if (!match) throw new Error(`caravanseed-server.toml: can't read "${line.trim()}"`)
		const field = fields.find(([, key]) => key === match[1])?.[0]
		if (field === undefined) throw new Error(`caravanseed-server.toml: unknown value ${match[1]}`)
		grid[field] = Number(match[2])
	}
	return grid
}

export function datapackOverModBuiltIns(layered: LayeredConstraintsAndScores): ConstraintsAndScoresJson {
	const inForce = constraintsAndScoresInForce(layered)
	const overBuiltIns = (builtIns: Record<string, unknown>, entries: Record<string, unknown>) => ({
		...Object.fromEntries(Object.keys(builtIns).filter(id => !Object.hasOwn(entries, id)).map(id => [id, { enabled: false }])),
		...Object.fromEntries(Object.entries(entries).filter(([id, json]) => canonicalJson(json) !== canonicalJson(builtIns[id]))),
	})
	const { constraints, scores } = CONSTRAINTS_AND_SCORES_BASES.mod
	return { constraints: overBuiltIns(constraints, inForce.constraints), scores: overBuiltIns(scores, inForce.scores) }
}

export function exportDatapack(data: ConstraintsAndScoresJson): TextFile[] {
	const entries = (kind: string, entries: Record<string, unknown>) => Object.entries(entries).map(([id, json]) => {
		const [namespace, path] = id.includes(':') ? id.split(':', 2) : ['minecraft', id]
		return { path: `data/${namespace}/caravanseed/${kind}/${path}.json`, text: `${JSON.stringify(json, null, 2)}\n` }
	})
	const packMeta = { pack: { pack_format: DATA_PACK_FORMAT, description: 'CaravanSeed Constraints and Scores' } }
	return [
		{ path: 'pack.mcmeta', text: `${JSON.stringify(packMeta, null, 2)}\n` },
		...entries('constraint', data.constraints),
		...entries('score', data.scores),
	]
}

export function zipFiles(files: TextFile[]): Uint8Array {
	return zipSync(Object.fromEntries(files.map(({ path, text }) => [path, strToU8(text)])))
}

export type ImportedDatapacks = { packRoots: string[], constraintsAndScores: ConstraintsAndScoresJson }

export function importDatapacks(files: TextFile[]): ImportedDatapacks {
	const entries = files.flatMap(file => {
		const entry = datapackEntry(file.path)
		return entry === null ? [] : [{ ...entry, file }]
	})
	if (entries.length === 0) throw new Error('The folder holds no data/<namespace>/caravanseed/constraint or score JSON')
	const packRoots = [...new Set(entries.map(entry => entry.packRoot))].sort((a, b) => a < b ? -1 : a > b ? 1 : 0)
	const data: ConstraintsAndScoresJson = { constraints: {}, scores: {} }
	for (const { kind, id, file } of entries.sort((a, b) => packRoots.indexOf(a.packRoot) - packRoots.indexOf(b.packRoot))) {
		const kindEntries = kind === 'constraint' ? data.constraints : data.scores
		try {
			kindEntries[id] = JSON.parse(file.text)
		} catch (error) {
			throw new Error(`Couldn't parse ${file.path}: ${(error as Error).message}`)
		}
	}
	return { packRoots, constraintsAndScores: data }
}
