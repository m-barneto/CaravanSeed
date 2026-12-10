import type { FieldError } from './invalidFields.js'
import { InvalidFields } from './invalidFields.js'
import { minBlockX, minBlockZ } from './regionGrid.js'
import type { Sighting, Surroundings, Survey } from './surveyor.js'

// The shape of biomes.json: tag IDs are without '#'.
export type BiomeRegistry = { biomes: string[], tags: Record<string, string[]> }

// maxCells: for near_biome, how many coarse cells away it reads.
export type Constraint = { id: string, maxCells?: number } & (
	| { judgesSighting: true, test(sighting: Sighting, surroundings: Surroundings): boolean }
	| { judgesSighting: false, test(survey: Survey, surroundings: Surroundings): boolean })

export type Score = { id: string, weight: number, note?: string, maxCells?: number } & (
	| { judgesSighting: true, value(sighting: Sighting): number }
	| { judgesSighting: false, value(survey: Survey, surroundings: Surroundings): number })

export type ConstraintVerdict = { id: string, passed: boolean }

export type ScoreTerm = { id: string, value: number, weight: number, note?: string }

export type ConstraintsAndScores = { constraints: Constraint[], scores: Score[] }

// The most coarse cells away any Constraint or Score reads.
export function cellsAround(data: ConstraintsAndScores): number {
	return Math.max(0, ...[...data.constraints, ...data.scores].map(entry => entry.maxCells ?? 0))
}

export function ruledOutBy(data: ConstraintsAndScores, survey: Survey, surroundings: Surroundings): string | null {
	return constraintVerdicts(data, survey, surroundings).find(v => !v.passed)?.id ?? null
}

export function ruledOutBySighting(data: ConstraintsAndScores, sighting: Sighting, surroundings: Surroundings): string | null {
	const failed = data.constraints.find(c => c.judgesSighting && !c.test(sighting, surroundings))
	return failed?.id ?? null
}

export function constraintVerdicts(data: ConstraintsAndScores, survey: Survey, surroundings: Surroundings): ConstraintVerdict[] {
	return data.constraints.map(c => ({ id: c.id, passed: c.judgesSighting ? c.test(survey.sighting, surroundings) : c.test(survey, surroundings) }))
}

export function scoreTerms(data: ConstraintsAndScores, survey: Survey, surroundings: Surroundings): ScoreTerm[] {
	return data.scores.map(score => ({ id: score.id, value: score.judgesSighting ? score.value(survey.sighting) : score.value(survey, surroundings), weight: score.weight, note: score.note }))
}

export function siteScore(data: ConstraintsAndScores, survey: Survey, surroundings: Surroundings): number {
	return sumOfTerms(scoreTerms(data, survey, surroundings))
}

export function sumOfTerms(terms: ScoreTerm[]): number {
	let sum = 0
	for (const term of terms) {
		sum += term.weight * term.value
	}
	return sum
}

const INT_MIN = -(2 ** 31)
const INT_MAX = 2 ** 31 - 1

export function parseConstraintsAndScores(constraints: Record<string, unknown>, scores: Record<string, unknown>, registry: BiomeRegistry): ConstraintsAndScores {
	const biomeSet = (json: unknown) => parseBiomeSet(json, registry)
	const errors: FieldError[] = []
	const attempt = <T>(parse: () => T[]) => {
		try {
			return parse()
		} catch (error) {
			errors.push(...(error as InvalidFields).errors)
			return []
		}
	}
	const parsed = {
		constraints: attempt(() => parseEntries('Constraint', 'constraints', constraints, (id, json) => parseConstraint(id, json, biomeSet))),
		scores: attempt(() => parseEntries('Score', 'scores', scores, (id, json) => parseScore(id, json, biomeSet))),
	}
	if (errors.length > 0) throw new InvalidFields(errors)
	return parsed
}

export type EntryKind = 'constraints' | 'scores'

// The fields an entry of each type has, as the editor shows them: biome_rule is one of in or not_in.
export type EntryField = 'biome_rule' | 'biomes' | 'min' | 'max' | 'min_depth' | 'max_depth' | 'from' | 'to' | 'max_distance' | 'max_cells' | 'radius' | 'tolerance' | 'weight'

export const ENTRY_TYPES: Record<EntryKind, Record<string, EntryField[]>> = {
	constraints: { surface_biome: ['biome_rule'], biome_beneath: ['biome_rule', 'min_depth', 'max_depth'], ground_height: ['min', 'max'], near_biome: ['biome_rule', 'max_cells'] },
	scores: { surface_biome: ['biomes', 'weight'], ground_height: ['from', 'to', 'weight'], region_edge: ['max_distance', 'weight'], water_distance: ['biomes', 'max_distance', 'weight'], flat_ground: ['radius', 'tolerance', 'weight'], near_biome: ['biomes', 'max_cells', 'weight'] },
}

// A valid entry of the type where the type needs one, keeping only the biome set, note and enabled of the previous entry.
export function entryOfType(kind: EntryKind, type: string, previous: JsonObject): JsonObject {
	const biomes = previous.in ?? previous.not_in ?? previous.biomes ?? []
	const entry: JsonObject = { type }
	for (const field of ENTRY_TYPES[kind][type]) {
		if (field === 'biome_rule') entry[Object.hasOwn(previous, 'in') ? 'in' : 'not_in'] = biomes
		else if (field === 'biomes') entry.biomes = biomes
		else if (field === 'from') entry.from = 0
		else if (field === 'to') entry.to = 64
		else if (field === 'max_distance') entry.max_distance = 128
		else if (field === 'max_cells') entry.max_cells = 2
		else if (field === 'radius') entry.radius = 16
		else if (field === 'tolerance') entry.tolerance = 8
		else if (field === 'weight') entry.weight = 1
	}
	if (kind === 'scores' && typeof previous.note === 'string') entry.note = previous.note
	if (previous.enabled === false) entry.enabled = false
	return entry
}

type JsonObject = Record<string, unknown>
type BiomeSet = (biome: string) => boolean

// Throws InvalidFields with an error for every invalid entry, each named entryKind:<the entry's key as written>.
function parseEntries<T>(kind: string, entryKind: EntryKind, entries: Record<string, unknown>, parse: (id: string, json: JsonObject) => T): T[] {
	const errors: FieldError[] = []
	const located = Object.entries(entries).flatMap(([key, json]) => {
		try {
			return [{ key, location: parseResourceLocation(key), json }]
		} catch (error) {
			errors.push({ field: `${entryKind}:${key}`, message: (error as Error).message })
			return []
		}
	})
	const sorted = located.sort((a, b) => compareResourceLocations(a.location, b.location))
	const parsed: T[] = []
	sorted.forEach(({ key, location, json }, i) => {
		const id = `${location.namespace}:${location.path}`
		const field = `${entryKind}:${key}`
		if (i > 0 && compareResourceLocations(sorted[i - 1].location, location) === 0) {
			errors.push({ field, message: `Duplicate ${kind} ${id}` })
			return
		}
		try {
			if (typeof json !== 'object' || json === null || Array.isArray(json)) {
				throw new Error(`Expected ${kind} to be an object`)
			}
			if (readBoolean(json as JsonObject, 'enabled', true)) {
				parsed.push(parse(id, json as JsonObject))
			}
		} catch (error) {
			errors.push({ field, message: `Invalid ${kind} ${id}: ${(error as Error).message}` })
		}
	})
	if (errors.length > 0) throw new InvalidFields(errors)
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
		case 'near_biome': {
			const isIn = inOrNotIn(json)
			const biomes = biomeSet(json[isIn ? 'in' : 'not_in'])
			const maxCells = readPositiveInt(json, 'max_cells')
			return { id, maxCells, judgesSighting: true, test: (sighting: Sighting, surroundings: Surroundings) => (cellsToNearest(biomes, maxCells, sighting, surroundings) !== null) === isIn }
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
	const note = Object.hasOwn(json, 'note') ? readString(json, 'note') : undefined
	return { ...parseScoreOfType(id, json, biomeSet), note }
}

function parseScoreOfType(id: string, json: JsonObject, biomeSet: (json: unknown) => BiomeSet): Score {
	const type = readString(json, 'type')
	const weight = readNumber(json, 'weight')
	switch (type) {
		case 'surface_biome': {
			const biomes = biomeSet(json.biomes)
			return { id, weight, judgesSighting: true, value: sighting => biomes(sighting.surfaceBiome) ? 1 : 0 }
		}
		case 'ground_height': {
			const from = readInt(json, 'from')
			const to = readInt(json, 'to')
			if (from === to) {
				throw new Error('from and to must differ')
			}
			return { id, weight, judgesSighting: true, value: sighting => clamp01((sighting.groundHeight - sighting.seaLevel - from) / (to - from)) }
		}
		case 'region_edge': {
			const maxDistance = readPositiveInt(json, 'max_distance')
			return {
				id,
				weight,
				judgesSighting: true,
				value: sighting => {
					const { region } = sighting
					const { size } = region.grid
					const dx = sighting.x - minBlockX(region)
					const dz = sighting.z - minBlockZ(region)
					return Math.min(Math.min(dx, size - dx, dz, size - dz) / maxDistance, 1)
				},
			}
		}
		case 'water_distance': {
			const biomes = biomeSet(json.biomes)
			const maxDistance = readPositiveInt(json, 'max_distance')
			return { id, weight, judgesSighting: false, value: (survey, surroundings) => waterDistance(biomes, maxDistance, survey.sighting, surroundings) }
		}
		case 'flat_ground': {
			const radius = readPositiveInt(json, 'radius')
			const tolerance = readPositiveInt(json, 'tolerance')
			return { id, weight, judgesSighting: false, value: (survey, surroundings) => flatGround(radius, tolerance, survey.sighting, surroundings) }
		}
		case 'near_biome': {
			const biomes = biomeSet(json.biomes)
			const maxCells = readPositiveInt(json, 'max_cells')
			return { id, weight, maxCells, judgesSighting: false, value: (survey, surroundings) => 1 - (cellsToNearest(biomes, maxCells, survey.sighting, surroundings) ?? maxCells) / maxCells }
		}
		default:
			throw new Error(`Unknown Score type ${type}`)
	}
}

const WATER_STEP = 16

// Like Score.WaterDistance.
function waterDistance(biomes: BiomeSet, maxDistance: number, sighting: Sighting, surroundings: Surroundings) {
	const steps = Math.trunc(maxDistance / WATER_STEP)
	const offsets: [number, number, number][] = []
	for (let i = -steps; i <= steps; i++) {
		for (let j = -steps; j <= steps; j++) {
			const dx = i * WATER_STEP
			const dz = j * WATER_STEP
			if (dx * dx + dz * dz <= maxDistance * maxDistance) offsets.push([dx, dz, dx * dx + dz * dz])
		}
	}
	offsets.sort((a, b) => a[2] - b[2])
	for (const [dx, dz, distanceSquared] of offsets) {
		const reading = surroundings.biomeAt(sighting.x + dx, sighting.seaLevel, sighting.z + dz)
		if (!reading.biomeTie && biomes(reading.biome)) {
			return 1 - Math.sqrt(distanceSquared) / maxDistance
		}
	}
	return 0
}

// The cell offsets within maxCells, nearest first, with their squared distances; by maxCells.
const cellOffsets = new Map<number, [number, number, number][]>()

// Like Surroundings.cellsToNearest: null when no cell within maxCells counts.
function cellsToNearest(biomes: BiomeSet, maxCells: number, sighting: Sighting, surroundings: Surroundings): number | null {
	const spacing = sighting.region.grid.coarseSpacing
	const cellX = Math.floor(sighting.x / spacing)
	const cellZ = Math.floor(sighting.z / spacing)
	let offsets = cellOffsets.get(maxCells)
	if (!offsets) {
		offsets = []
		for (let i = -maxCells; i <= maxCells; i++) {
			for (let j = -maxCells; j <= maxCells; j++) {
				if (i * i + j * j <= maxCells * maxCells) offsets.push([i, j, i * i + j * j])
			}
		}
		offsets.sort((a, b) => a[2] - b[2])
		cellOffsets.set(maxCells, offsets)
	}
	for (const [i, j, distanceSquared] of offsets) {
		const reading = surroundings.surfaceBiomeAt((cellX + i) * spacing + Math.trunc(spacing / 2), (cellZ + j) * spacing + Math.trunc(spacing / 2))
		if (!reading.biomeTie && biomes(reading.biome)) {
			return Math.sqrt(distanceSquared)
		}
	}
	return null
}

// Like Score.FlatGround.
function flatGround(radius: number, tolerance: number, sighting: Sighting, surroundings: Surroundings) {
	let min = sighting.groundHeight
	let max = min
	for (let dx = -radius; dx <= radius; dx += radius) {
		for (let dz = -radius; dz <= radius; dz += radius) {
			if (dx !== 0 || dz !== 0) {
				const height = surroundings.groundHeight(sighting.x + dx, sighting.z + dz)
				min = Math.min(min, height)
				max = Math.max(max, height)
			}
		}
	}
	return clamp01(1 - (max - min) / tolerance)
}

function clamp01(value: number) {
	return value < 0 ? 0 : Math.min(value, 1)
}

function parseBiomeSet(json: unknown, registry: BiomeRegistry): BiomeSet {
	const ids = (Array.isArray(json) ? json : [json]).flatMap(element => {
		if (typeof element !== 'string') {
			throw new Error(`Expected biome to be a string, not ${JSON.stringify(element)}`)
		}
		if (element.startsWith('#')) {
			const location = parseResourceLocation(element.substring(1))
			const tag = `${location.namespace}:${location.path}`
			if (!Object.hasOwn(registry.tags, tag)) {
				throw new Error(`Unknown biome tag #${tag}`)
			}
			return registry.tags[tag]
		}
		const location = parseResourceLocation(element)
		const id = `${location.namespace}:${location.path}`
		if (!registry.biomes.includes(id)) {
			throw new Error(`Unknown biome ${id}`)
		}
		return [id]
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

function readPositiveInt(json: JsonObject, key: string): number {
	const value = readInt(json, key)
	if (value < 1) {
		throw new Error(`${key} must be at least 1`)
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
