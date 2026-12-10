import { strFromU8, strToU8, deflateSync, inflateSync } from 'fflate'
import type { ConstraintsAndScoresBase } from './builtInConstraintsAndScores.js'
import { CONSTRAINTS_AND_SCORES_BASES } from './builtInConstraintsAndScores.js'
import type { BiomeRegistry, ConstraintsAndScores, EntryKind } from './constraintsAndScores.js'
import { parseConstraintsAndScores } from './constraintsAndScores.js'
import type { FieldError } from './invalidFields.js'
import { InvalidFields } from './invalidFields.js'
import type { RegionGrid } from './regionGrid.js'
import { createRegionGrid } from './regionGrid.js'
import type { TectonicConfig } from './tectonicSettings.js'
import { DEFAULT_TECTONIC_CONFIG, TECTONIC_SETTINGS, tectonicSetting, validateTectonicConfig, withTectonicSetting } from './tectonicSettings.js'

// Datapack JSON keyed by ID, like data/<namespace>/caravanseed/{constraint,score}/<path>.json.
export type ConstraintsAndScoresJson = { constraints: Record<string, unknown>, scores: Record<string, unknown> }

export type LayeredConstraintsAndScores = { base: ConstraintsAndScoresBase, packs: ConstraintsAndScoresJson }

export type Settings = { tectonic: TectonicConfig, regionGrid: RegionGrid, minimumSiteScore: number, constraintsAndScores: LayeredConstraintsAndScores }

export const DEFAULT_REGION_GRID: RegionGrid = { size: 512, coarseSpacing: 32 }

export const DEFAULT_SETTINGS: Settings = { tectonic: DEFAULT_TECTONIC_CONFIG, regionGrid: DEFAULT_REGION_GRID, minimumSiteScore: 0, constraintsAndScores: { base: 'mod', packs: { constraints: {}, scores: {} } } }

// The names caravanseed-server.toml gives the RegionGrid's values.
export const REGION_GRID_KEYS = { size: 'region_size', coarseSpacing: 'coarse_spacing' } as const
export const MINIMUM_SITE_SCORE_KEY = 'minimum_site_score'

const VIEW_PARAMS = ['seed', 'x', 'z', 'zoom']
const BASE_PARAM = 'cs_base'
const PACKS_PARAM = 'cs_packs'
const BEFORE_LAYERS_PARAM = 'cs'
export const NUMBER = /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i
const BASES = Object.keys(CONSTRAINTS_AND_SCORES_BASES) as ConstraintsAndScoresBase[]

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
	return canonicalJson({ seed: seed.toString(), settings: { ...settings, constraintsAndScores: constraintsAndScoresInForce(settings.constraintsAndScores) } })
}

// "enabled": false entries stay in, for the parser to leave out.
export function constraintsAndScoresInForce({ base, packs }: LayeredConstraintsAndScores): ConstraintsAndScoresJson {
	const baseJson = CONSTRAINTS_AND_SCORES_BASES[base]
	return { constraints: { ...baseJson.constraints, ...packs.constraints }, scores: { ...baseJson.scores, ...packs.scores } }
}

// Puts an entry in the packs, adding it or replacing the base's entry with the same ID.
export function withPackEntry(layered: LayeredConstraintsAndScores, kind: EntryKind, id: string, json: unknown): LayeredConstraintsAndScores {
	return { ...layered, packs: { ...layered.packs, [kind]: { ...layered.packs[kind], [id]: json } } }
}

// Takes an entry out of the packs, leaving the base's entry with the same ID in force, if there is one.
export function withoutPackEntry(layered: LayeredConstraintsAndScores, kind: EntryKind, id: string): LayeredConstraintsAndScores {
	const { [id]: _, ...rest } = layered.packs[kind]
	return { ...layered, packs: { ...layered.packs, [kind]: rest } }
}

export type ValidSettings = { regionGrid: RegionGrid, constraintsAndScores: ConstraintsAndScores }

// Throws InvalidFields listing every invalid part, so nothing renders from invalid settings.
export function validateSettings(settings: Settings, registry: BiomeRegistry): ValidSettings {
	const errors: FieldError[] = []
	const attempt = <T>(check: () => T) => {
		try {
			return check()
		} catch (error) {
			if (error instanceof InvalidFields) errors.push(...error.errors)
			else errors.push({ field: null, message: (error as Error).message })
			return undefined
		}
	}
	attempt(() => validateTectonicConfig(settings.tectonic))
	const regionGrid = attempt(() => createRegionGrid(settings.regionGrid))
	if (!Number.isFinite(settings.minimumSiteScore)) errors.push({ field: 'minimumSiteScore', message: 'The minimum Site Score must be a number' })
	const { constraints, scores } = constraintsAndScoresInForce(settings.constraintsAndScores)
	const constraintsAndScores = attempt(() => parseConstraintsAndScores(constraints, scores, registry))
	if (errors.length > 0) throw new InvalidFields(errors)
	return { regionGrid: regionGrid!, constraintsAndScores: constraintsAndScores! }
}

// Only the values that differ from the defaults, and always the base, since URLs without it predate it.
export function formatSettings(settings: Settings): string {
	const params = new URLSearchParams({ [BASE_PARAM]: settings.constraintsAndScores.base })
	for (const setting of TECTONIC_SETTINGS) {
		const value = tectonicSetting(settings.tectonic, setting)
		if (value !== tectonicSetting(DEFAULT_TECTONIC_CONFIG, setting)) params.set(setting, String(value))
	}
	for (const [field, key] of Object.entries(REGION_GRID_KEYS) as [keyof RegionGrid, string][]) {
		if (settings.regionGrid[field] !== DEFAULT_REGION_GRID[field]) params.set(key, String(settings.regionGrid[field]))
	}
	if (settings.minimumSiteScore !== DEFAULT_SETTINGS.minimumSiteScore) params.set(MINIMUM_SITE_SCORE_KEY, String(settings.minimumSiteScore))
	if (canonicalJson(settings.constraintsAndScores.packs) !== canonicalJson(DEFAULT_SETTINGS.constraintsAndScores.packs)) {
		params.set(PACKS_PARAM, compress(canonicalJson(settings.constraintsAndScores.packs)))
	}
	return params.toString()
}

// Checks only that each parameter is well formed; validateSettings judges the values.
// A URL with a seed but no base predates layering, when the fixture set was the whole default.
export function parseSettings(search: string): Settings {
	let tectonic = DEFAULT_TECTONIC_CONFIG
	const regionGrid = { ...DEFAULT_REGION_GRID }
	let minimumSiteScore = DEFAULT_SETTINGS.minimumSiteScore
	const params = new URLSearchParams(search)
	const predatesLayers = params.has('seed') && !params.has(BASE_PARAM)
	let constraintsAndScores: LayeredConstraintsAndScores = predatesLayers ? { ...DEFAULT_SETTINGS.constraintsAndScores, base: 'fixtures' } : DEFAULT_SETTINGS.constraintsAndScores
	const gridFields = Object.entries(REGION_GRID_KEYS) as [keyof RegionGrid, string][]
	for (const [key, text] of params) {
		const gridField = gridFields.find(([, name]) => name === key)?.[0]
		if (VIEW_PARAMS.includes(key)) {
			continue
		} else if (gridField !== undefined) {
			if (!/^-?\d+$/.test(text)) throw new Error(`${key} must be a whole number, not "${text}"`)
			regionGrid[gridField] = Number(text)
		} else if (key === MINIMUM_SITE_SCORE_KEY) {
			if (!NUMBER.test(text)) throw new Error(`${key} must be a number, not "${text}"`)
			minimumSiteScore = Number(text)
		} else if (key === BASE_PARAM) {
			if (!BASES.includes(text as ConstraintsAndScoresBase)) throw new Error(`${BASE_PARAM} must be one of ${BASES.join(', ')}, not "${text}"`)
			constraintsAndScores = { ...constraintsAndScores, base: text as ConstraintsAndScoresBase }
		} else if (key === PACKS_PARAM) {
			constraintsAndScores = { ...constraintsAndScores, packs: parseConstraintsAndScoresJson(decompress(key, text)) }
		} else if (key === BEFORE_LAYERS_PARAM && predatesLayers) {
			constraintsAndScores = { base: 'fixtures', packs: replacingFixtureSet(parseConstraintsAndScoresJson(decompress(key, text))) }
		} else if (TECTONIC_SETTINGS.includes(key)) {
			tectonic = withTectonicSetting(tectonic, key, parseTectonicValue(key, text))
		} else {
			throw new Error(`Unknown URL parameter ${key}`)
		}
	}
	return { tectonic, regionGrid, minimumSiteScore, constraintsAndScores }
}

// The old cs parameter replaced the whole fixture set, so turn off every fixture entry it leaves out.
function replacingFixtureSet(replacement: ConstraintsAndScoresJson): ConstraintsAndScoresJson {
	const turnOffMissing = (fixtureEntries: Record<string, unknown>, entries: Record<string, unknown>) => ({
		...Object.fromEntries(Object.keys(fixtureEntries).map(id => [id, { enabled: false }])),
		...entries,
	})
	const { constraints, scores } = CONSTRAINTS_AND_SCORES_BASES.fixtures
	return { constraints: turnOffMissing(constraints, replacement.constraints), scores: turnOffMissing(scores, replacement.scores) }
}

function parseTectonicValue(setting: string, text: string) {
	if (typeof tectonicSetting(DEFAULT_TECTONIC_CONFIG, setting) === 'boolean') {
		if (text !== 'true' && text !== 'false') throw new Error(`Tectonic setting ${setting} must be true or false, not "${text}"`)
		return text === 'true'
	}
	if (!NUMBER.test(text)) throw new Error(`Tectonic setting ${setting} must be a number, not "${text}"`)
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

function decompress(param: string, base64url: string) {
	try {
		const binary = atob(base64url.replaceAll('-', '+').replaceAll('_', '/'))
		return strFromU8(inflateSync(Uint8Array.from(binary, c => c.charCodeAt(0))))
	} catch (error) {
		throw new Error(`The ${param} URL parameter is not compressed Constraints and Scores: ${(error as Error).message}`)
	}
}
