import { strFromU8, strToU8, deflateSync, inflateSync } from 'fflate'
import defaultConstraintsAndScores from '../../fixtures/tectonic-default/constraints_and_scores.json'
import type { BiomeRegistry, ConstraintsAndScores } from './constraintsAndScores.js'
import { parseConstraintsAndScores } from './constraintsAndScores.js'
import type { RegionGrid } from './regionGrid.js'
import { createRegionGrid } from './regionGrid.js'
import type { TectonicConfig } from './tectonicSettings.js'
import { DEFAULT_TECTONIC_CONFIG, TECTONIC_SETTINGS, tectonicSetting, validateTectonicConfig, withTectonicSetting } from './tectonicSettings.js'

// Datapack JSON keyed by ID, like data/<namespace>/caravanseed/{constraint,score}/<path>.json.
export type ConstraintsAndScoresJson = { constraints: Record<string, unknown>, scores: Record<string, unknown> }

export type Settings = { tectonic: TectonicConfig, regionGrid: RegionGrid, constraintsAndScores: ConstraintsAndScoresJson }

export const DEFAULT_REGION_GRID: RegionGrid = { size: 512, fineSpacing: 4, margin: 64, coarseSpacing: 32, refinedCells: 4 }

export const DEFAULT_SETTINGS: Settings = { tectonic: DEFAULT_TECTONIC_CONFIG, regionGrid: DEFAULT_REGION_GRID, constraintsAndScores: defaultConstraintsAndScores }

// The names caravanseed-server.toml gives the RegionGrid's values.
export const REGION_GRID_KEYS = { size: 'region_size', fineSpacing: 'fine_spacing', margin: 'region_margin', coarseSpacing: 'coarse_spacing', refinedCells: 'refined_cells' } as const

const VIEW_PARAMS = ['seed', 'x', 'z', 'zoom']
const CONSTRAINTS_AND_SCORES_PARAM = 'cs'

// JSON with object keys sorted, so equal settings give equal text.
export function canonicalJson(value: unknown): string {
	return JSON.stringify(value, (_, inner) => typeof inner === 'object' && inner !== null && !Array.isArray(inner)
		? Object.fromEntries(Object.keys(inner).sort().map(key => [key, inner[key]]))
		: inner)
}

export function worldKey(seed: bigint, tectonic: TectonicConfig) {
	return canonicalJson({ seed: seed.toString(), tectonic })
}

export function searchKey(seed: bigint, settings: Settings) {
	return canonicalJson({ seed: seed.toString(), settings })
}

export type ValidSettings = { regionGrid: RegionGrid, constraintsAndScores: ConstraintsAndScores }

// Throws listing every invalid part, so nothing renders from invalid settings.
export function validateSettings(settings: Settings, registry: BiomeRegistry): ValidSettings {
	const errors: string[] = []
	const attempt = <T>(check: () => T) => {
		try {
			return check()
		} catch (error) {
			errors.push((error as Error).message)
			return undefined
		}
	}
	attempt(() => validateTectonicConfig(settings.tectonic))
	const regionGrid = attempt(() => createRegionGrid(settings.regionGrid))
	const { constraints, scores } = settings.constraintsAndScores
	const constraintsAndScores = attempt(() => parseConstraintsAndScores(constraints, scores, registry))
	if (errors.length > 0) throw new Error(errors.join('\n'))
	return { regionGrid: regionGrid!, constraintsAndScores: constraintsAndScores! }
}

// Only the values that differ from the defaults.
export function formatSettings(settings: Settings): string {
	const params = new URLSearchParams()
	for (const setting of TECTONIC_SETTINGS) {
		const value = tectonicSetting(settings.tectonic, setting)
		if (value !== tectonicSetting(DEFAULT_TECTONIC_CONFIG, setting)) params.set(setting, String(value))
	}
	for (const [field, key] of Object.entries(REGION_GRID_KEYS) as [keyof RegionGrid, string][]) {
		if (settings.regionGrid[field] !== DEFAULT_REGION_GRID[field]) params.set(key, String(settings.regionGrid[field]))
	}
	if (canonicalJson(settings.constraintsAndScores) !== canonicalJson(DEFAULT_SETTINGS.constraintsAndScores)) {
		params.set(CONSTRAINTS_AND_SCORES_PARAM, compress(canonicalJson(settings.constraintsAndScores)))
	}
	return params.toString()
}

// Checks only that each parameter is well formed; validateSettings judges the values.
export function parseSettings(search: string): Settings {
	let tectonic = DEFAULT_TECTONIC_CONFIG
	const regionGrid = { ...DEFAULT_REGION_GRID }
	let constraintsAndScores = DEFAULT_SETTINGS.constraintsAndScores
	const gridFields = Object.entries(REGION_GRID_KEYS) as [keyof RegionGrid, string][]
	for (const [key, text] of new URLSearchParams(search)) {
		const gridField = gridFields.find(([, name]) => name === key)?.[0]
		if (VIEW_PARAMS.includes(key)) {
			continue
		} else if (gridField !== undefined) {
			if (!/^-?\d+$/.test(text)) throw new Error(`${key} must be a whole number, not "${text}"`)
			regionGrid[gridField] = Number(text)
		} else if (key === CONSTRAINTS_AND_SCORES_PARAM) {
			constraintsAndScores = parseConstraintsAndScoresJson(decompress(text))
		} else if (TECTONIC_SETTINGS.includes(key)) {
			tectonic = withTectonicSetting(tectonic, key, parseTectonicValue(key, text))
		} else {
			throw new Error(`Unknown URL parameter ${key}`)
		}
	}
	return { tectonic, regionGrid, constraintsAndScores }
}

function parseTectonicValue(setting: string, text: string) {
	if (typeof tectonicSetting(DEFAULT_TECTONIC_CONFIG, setting) === 'boolean') {
		if (text !== 'true' && text !== 'false') throw new Error(`Tectonic setting ${setting} must be true or false, not "${text}"`)
		return text === 'true'
	}
	if (!/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text)) throw new Error(`Tectonic setting ${setting} must be a number, not "${text}"`)
	return Number(text)
}

export function parseConstraintsAndScoresJson(text: string): ConstraintsAndScoresJson {
	let json: unknown
	try {
		json = JSON.parse(text)
	} catch (error) {
		throw new Error(`Constraints and Scores are not valid JSON: ${(error as Error).message}`)
	}
	const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
	if (!isObject(json) || !isObject(json.constraints) || !isObject(json.scores) || Object.keys(json).length !== 2) {
		throw new Error('Constraints and Scores must be an object with exactly "constraints" and "scores", each mapping IDs to JSON')
	}
	return { constraints: json.constraints, scores: json.scores }
}

function compress(text: string) {
	let binary = ''
	for (const byte of deflateSync(strToU8(text), { level: 9 })) binary += String.fromCharCode(byte)
	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function decompress(base64url: string) {
	try {
		const binary = atob(base64url.replaceAll('-', '+').replaceAll('_', '/'))
		return strFromU8(inflateSync(Uint8Array.from(binary, c => c.charCodeAt(0))))
	} catch (error) {
		throw new Error(`The cs URL parameter is not compressed Constraints and Scores: ${(error as Error).message}`)
	}
}
