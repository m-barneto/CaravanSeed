import { strToU8, zipSync } from 'fflate'
import type { RegionGrid } from './regionGrid.js'
import type { ConstraintsAndScoresJson } from './settings.js'
import { DEFAULT_REGION_GRID, REGION_GRID_KEYS } from './settings.js'
import type { TectonicConfig } from './tectonicSettings.js'
import { completeTectonicConfig, parseTectonicConfig } from './tectonicSettings.js'

// A file of a datapack folder, at its path relative to the folder picked.
export type TextFile = { path: string, text: string }

// The data pack format of Minecraft 1.21.1, from its version.json.
const DATA_PACK_FORMAT = 48

const DATAPACK_ENTRY = /(?:^|\/)data\/([^/]+)\/caravanseed\/(constraint|score)\/(.+)\.json$/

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

// Like the mod's loader: every data/<namespace>/caravanseed/{constraint,score}/<path>.json, keyed <namespace>:<path>.
export function importDatapack(files: TextFile[]): ConstraintsAndScoresJson {
	const data: ConstraintsAndScoresJson = { constraints: {}, scores: {} }
	for (const { path, text } of files) {
		const match = path.replaceAll('\\', '/').match(DATAPACK_ENTRY)
		if (!match) continue
		const [, namespace, kind, entryPath] = match
		const id = `${namespace}:${entryPath}`
		const entries = kind === 'constraint' ? data.constraints : data.scores
		if (Object.hasOwn(entries, id)) throw new Error(`The datapack has two ${kind === 'constraint' ? 'Constraints' : 'Scores'} ${id}`)
		try {
			entries[id] = JSON.parse(text)
		} catch (error) {
			throw new Error(`Couldn't parse ${path}: ${(error as Error).message}`)
		}
	}
	if (Object.keys(data.constraints).length + Object.keys(data.scores).length === 0) {
		throw new Error('The folder holds no data/<namespace>/caravanseed/constraint or score JSON')
	}
	return data
}
