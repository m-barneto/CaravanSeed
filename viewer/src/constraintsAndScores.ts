import { minBlockX, minBlockZ } from './regionGrid.js'
import type { Sighting, Survey } from './surveyor.js'

// The shape of biomes.json: tag IDs are without '#'.
export type BiomeRegistry = { biomes: string[], tags: Record<string, string[]> }

export type Constraint = { id: string } & (
	| { judgesSighting: true, test(sighting: Sighting): boolean }
	| { judgesSighting: false, test(survey: Survey): boolean })

export type Score = { id: string, weight: number, value(sighting: Sighting): number }

export type ConstraintVerdict = { id: string, passed: boolean }

export type ScoreTerm = { id: string, value: number, weight: number }

export type ConstraintsAndScores = { constraints: Constraint[], scores: Score[] }

export function ruledOutBy(data: ConstraintsAndScores, survey: Survey): string | null {
	const failed = data.constraints.find(c => c.judgesSighting ? !c.test(survey.sighting) : !c.test(survey))
	return failed?.id ?? null
}

export function ruledOutBySighting(data: ConstraintsAndScores, sighting: Sighting): string | null {
	const failed = data.constraints.find(c => c.judgesSighting && !c.test(sighting))
	return failed?.id ?? null
}

export function constraintVerdicts(data: ConstraintsAndScores, survey: Survey): ConstraintVerdict[] {
	return data.constraints.map(c => ({ id: c.id, passed: c.judgesSighting ? c.test(survey.sighting) : c.test(survey) }))
}

export function scoreTerms(data: ConstraintsAndScores, sighting: Sighting): ScoreTerm[] {
	return data.scores.map(score => ({ id: score.id, value: score.value(sighting), weight: score.weight }))
}

export function siteScore(data: ConstraintsAndScores, survey: Survey): number {
	let siteScore = 0
	for (const score of data.scores) {
		siteScore += score.weight * score.value(survey.sighting)
	}
	return siteScore
}

export function estimate(data: ConstraintsAndScores, sighting: Sighting): number {
	let estimate = 0
	for (const score of data.scores) {
		estimate += score.weight * score.value(sighting)
	}
	return estimate
}

const INT_MIN = -(2 ** 31)
const INT_MAX = 2 ** 31 - 1

export function parseConstraintsAndScores(constraints: Record<string, unknown>, scores: Record<string, unknown>, registry: BiomeRegistry): ConstraintsAndScores {
	const biomeSet = (json: unknown) => parseBiomeSet(json, registry)
	return {
		constraints: parseEntries('Constraint', constraints, (id, json) => parseConstraint(id, json, biomeSet)),
		scores: parseEntries('Score', scores, (id, json) => parseScore(id, json, biomeSet)),
	}
}

type JsonObject = Record<string, unknown>
type BiomeSet = (biome: string) => boolean

function parseEntries<T>(kind: string, entries: Record<string, unknown>, parse: (id: string, json: JsonObject) => T): T[] {
	const sorted = Object.entries(entries)
		.map(([id, json]) => ({ location: parseResourceLocation(id), json }))
		.sort((a, b) => compareResourceLocations(a.location, b.location))
	const parsed: T[] = []
	sorted.forEach(({ location, json }, i) => {
		const id = `${location.namespace}:${location.path}`
		if (i > 0 && compareResourceLocations(sorted[i - 1].location, location) === 0) {
			throw new Error(`Duplicate ${kind} ${id}`)
		}
		try {
			if (typeof json !== 'object' || json === null || Array.isArray(json)) {
				throw new Error(`Expected ${kind} to be an object`)
			}
			if (readBoolean(json as JsonObject, 'enabled', true)) {
				parsed.push(parse(id, json as JsonObject))
			}
		} catch (error) {
			throw new Error(`Invalid ${kind} ${id}: ${(error as Error).message}`)
		}
	})
	return parsed
}

function parseConstraint(id: string, json: JsonObject, biomeSet: (json: unknown) => BiomeSet): Constraint {
	const type = readString(json, 'type')
	switch (type) {
		case 'surface_biome': {
			const isIn = inOrNotIn(json)
			const biomes = biomeSet(json[isIn ? 'in' : 'not_in'])
			return { id, judgesSighting: true, test: (sighting: Sighting) => biomes(sighting.surfaceBiome) === isIn }
		}
		case 'biome_beneath': {
			const isIn = inOrNotIn(json)
			const biomes = biomeSet(json[isIn ? 'in' : 'not_in'])
			const minDepth = readInt(json, 'min_depth', 0)
			const maxDepth = readInt(json, 'max_depth', INT_MAX)
			return {
				id,
				judgesSighting: false,
				test: (survey: Survey) => survey.beneath.some(b => {
					const depth = survey.sighting.groundHeight - b.highestY
					return depth >= minDepth && depth <= maxDepth && biomes(b.biome)
				}) === isIn,
			}
		}
		case 'ground_height': {
			const min = readInt(json, 'min', INT_MIN)
			const max = readInt(json, 'max', INT_MAX)
			return {
				id,
				judgesSighting: true,
				test: (sighting: Sighting) => {
					const height = sighting.groundHeight - sighting.seaLevel
					return height >= min && height <= max
				},
			}
		}
		default:
			throw new Error(`Unknown Constraint type ${type}`)
	}
}

function inOrNotIn(json: JsonObject) {
	const isIn = Object.hasOwn(json, 'in')
	if (isIn === Object.hasOwn(json, 'not_in')) {
		throw new Error('Expected exactly one of in or not_in')
	}
	return isIn
}

function parseScore(id: string, json: JsonObject, biomeSet: (json: unknown) => BiomeSet): Score {
	const type = readString(json, 'type')
	const weight = readNumber(json, 'weight')
	switch (type) {
		case 'surface_biome': {
			const biomes = biomeSet(json.biomes)
			return { id, weight, value: sighting => biomes(sighting.surfaceBiome) ? 1 : 0 }
		}
		case 'ground_height': {
			const from = readInt(json, 'from')
			const to = readInt(json, 'to')
			if (from === to) {
				throw new Error('from and to must differ')
			}
			return { id, weight, value: sighting => clamp01((sighting.groundHeight - sighting.seaLevel - from) / (to - from)) }
		}
		case 'region_centre':
			return {
				id,
				weight,
				value: sighting => {
					const { region } = sighting
					const half = region.grid.size / 2
					const dx = sighting.x - (minBlockX(region) + half)
					const dz = sighting.z - (minBlockZ(region) + half)
					const distance = Math.sqrt(dx * dx + dz * dz)
					return clamp01(1 - distance / (half - region.grid.margin))
				},
			}
		default:
			throw new Error(`Unknown Score type ${type}`)
	}
}

function clamp01(value: number) {
	return value < 0 ? 0 : Math.min(value, 1)
}

function parseBiomeSet(json: unknown, registry: BiomeRegistry): BiomeSet {
	if (typeof json === 'string' && json.startsWith('#')) {
		const location = parseResourceLocation(json.substring(1))
		const tag = `${location.namespace}:${location.path}`
		if (!Object.hasOwn(registry.tags, tag)) {
			throw new Error(`Unknown biome tag #${tag}`)
		}
		const members = registry.tags[tag]
		return biome => members.includes(biome)
	}
	const ids = (Array.isArray(json) ? json : [json]).map(element => {
		if (typeof element !== 'string') {
			throw new Error(`Expected biome to be a string, not ${JSON.stringify(element)}`)
		}
		const location = parseResourceLocation(element)
		const id = `${location.namespace}:${location.path}`
		if (!registry.biomes.includes(id)) {
			throw new Error(`Unknown biome ${id}`)
		}
		return id
	})
	return biome => ids.includes(biome)
}

type ResourceLocation = { namespace: string, path: string }

const RESOURCE_LOCATION = /^(?:([a-z0-9_.-]+):)?([a-z0-9_.\-/]+)$/

function parseResourceLocation(text: string): ResourceLocation {
	const match = text.match(RESOURCE_LOCATION)
	if (!match) {
		throw new Error(`Invalid resource location ${text}`)
	}
	return { namespace: match[1] ?? 'minecraft', path: match[2] }
}

// Like ResourceLocation.compareTo: path first, then namespace, by UTF-16 code unit.
function compareResourceLocations(a: ResourceLocation, b: ResourceLocation) {
	return compareStrings(a.path, b.path) || compareStrings(a.namespace, b.namespace)
}

function compareStrings(a: string, b: string) {
	return a < b ? -1 : a > b ? 1 : 0
}

function readString(json: JsonObject, key: string): string {
	const value = json[key]
	if (typeof value !== 'string') {
		throw new Error(`Expected ${key} to be a string`)
	}
	return value
}

function readNumber(json: JsonObject, key: string): number {
	const value = json[key]
	if (typeof value !== 'number') {
		throw new Error(`Expected ${key} to be a number`)
	}
	return value
}

function readInt(json: JsonObject, key: string, fallback?: number): number {
	if (fallback !== undefined && !Object.hasOwn(json, key)) {
		return fallback
	}
	const value = json[key]
	if (typeof value !== 'number' || !Number.isInteger(value) || value < INT_MIN || value > INT_MAX) {
		throw new Error(`Expected ${key} to be an int`)
	}
	return value
}

function readBoolean(json: JsonObject, key: string, fallback: boolean): boolean {
	if (!Object.hasOwn(json, key)) {
		return fallback
	}
	const value = json[key]
	if (typeof value !== 'boolean') {
		throw new Error(`Expected ${key} to be a boolean`)
	}
	return value
}
