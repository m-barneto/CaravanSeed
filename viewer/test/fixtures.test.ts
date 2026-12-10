import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { nearestBiomes } from '../src/biomeSearch.js'
import { createRegionGrid } from '../src/regionGrid.js'
import type { Survey } from '../src/surveyor.js'
import { createSurveyor } from '../src/surveyor.js'
import { parseTectonicConfig } from '../src/tectonicSettings.js'
import type { BiomeTableEntry, Climate, DatapackFile, World } from '../src/world.js'
import { createWorld } from '../src/world.js'

const FIXTURES = join(import.meta.dirname, '../../fixtures')

type Point = { x: number, z: number, ground: number, biome: string, biome_tie: boolean, climate: Climate }
type RecordedBeneath = { biome: string, highest_y: number }
type RecordedSurvey = Omit<Point, 'climate'> & { beneath: RecordedBeneath[] }
type RecordedRegionSearch = {
	grid: { size: number, margin: number, coarse_spacing: number }
	sightings: Omit<Point, 'climate'>[]
	surveys: RecordedSurvey[]
}

function readDatapack(root: string): DatapackFile[] {
	return readdirSync(root, { recursive: true, encoding: 'utf8' })
		.filter(f => f.endsWith('.json'))
		.map(f => ({ path: relative(root, join(root, f)).replaceAll('\\', '/'), json: readJson(join(root, f)) }))
}

function readJson(path: string) {
	return JSON.parse(readFileSync(path, 'utf8'))
}

const datapacks = [
	...readDatapack(join(FIXTURES, 'vanilla-1.21.1')),
	...readDatapack(join(FIXTURES, 'tectonic-3.0.28')),
]

describe.each([
	'tectonic-default', 'tectonic-variant', 'tectonic-no-islands', 'tectonic-ultrasmooth', 'tectonic-alternate-erosion-scaling', 'tectonic-improved-jungle-pillars',
])('%s', settings => {
	const dir = join(FIXTURES, settings)
	const config = parseTectonicConfig(readFileSync(join(dir, 'tectonic.json'), 'utf8'))
	const table: BiomeTableEntry[] = readJson(join(dir, 'overworld_biome_table.json')).entries
	const seeds = readdirSync(dir).filter(f => f.startsWith('seed_'))

	test.each(seeds)('points of %s', file => {
		const fixture = readJson(join(dir, file))
		const world = createWorld(datapacks, config, BigInt(fixture.seed), table)
		expect(world.seaLevel).toBe(fixture.sea_level)

		const mismatches: string[] = []
		for (const p of fixture.points as Point[]) {
			const at = `${settings} seed ${fixture.seed} (${p.x}, ${p.z})`
			const ground = world.ground(p.x, p.z)
			if (ground !== p.ground) {
				mismatches.push(`${at}: ground ${ground}, expected ${p.ground}`)
			}
			const climate = world.climate(p.x, p.ground, p.z)
			if (climate.join() !== p.climate.join()) {
				mismatches.push(`${at}: climate ${climate}, expected ${p.climate}`)
			}
			const biomes = nearestBiomes(table, climate)
			if (!biomes.includes(p.biome) || (biomes.length > 1) !== p.biome_tie) {
				mismatches.push(`${at}: biomes ${biomes}, expected ${p.biome} with biome_tie ${p.biome_tie}`)
			}
		}
		expect(mismatches).toEqual([])
	}, 120_000)
})

describe('tectonic-default', () => {
	const dir = join(FIXTURES, 'tectonic-default')
	const config = parseTectonicConfig(readFileSync(join(dir, 'tectonic.json'), 'utf8'))
	const table: BiomeTableEntry[] = readJson(join(dir, 'overworld_biome_table.json')).entries

	test.each(readdirSync(dir).filter(f => f.startsWith('region_searches_seed_')))('Sightings and Surveys of %s', file => {
		const fixture = readJson(join(dir, file))
		const world = createWorld(datapacks, config, BigInt(fixture.seed), table)
		const atOf = (x: number, z: number) => `seed ${fixture.seed} (${x}, ${z})`
		const searches: RecordedRegionSearch[] = fixture.region_searches

		const mismatches: string[] = []
		for (const search of searches) {
			const { size, margin, coarse_spacing } = search.grid
			const surveyor = createSurveyor(world, createRegionGrid({ size, margin, coarseSpacing: coarse_spacing }))
			for (const recorded of search.sightings) {
				const sighting = surveyor.sight(recorded.x, recorded.z)
				const actual = { x: sighting.x, z: sighting.z, ground: sighting.groundHeight, biome: sighting.surfaceBiome, biome_tie: sighting.biomeTie }
				mismatches.push(...compare(atOf(recorded.x, recorded.z), actual, recorded, world, table))
			}
			for (const recorded of search.surveys) {
				const actual = surveyJson(surveyor.survey(recorded.x, recorded.z))
				mismatches.push(...compare(atOf(recorded.x, recorded.z), actual, recorded, world, table))
			}
		}
		expect(mismatches).toEqual([])
	}, 600_000)
})

test('a world keeps its own settings after a world with other settings is created', () => {
	const settingsOf = (name: string) => parseTectonicConfig(readFileSync(join(FIXTURES, name, 'tectonic.json'), 'utf8'))
	const table: BiomeTableEntry[] = readJson(join(FIXTURES, 'tectonic-default/overworld_biome_table.json')).entries
	const fixture = readJson(join(FIXTURES, 'tectonic-default/seed_12345.json'))
	const world = createWorld(datapacks, settingsOf('tectonic-default'), BigInt(fixture.seed), table)
	createWorld(datapacks, settingsOf('tectonic-variant'), BigInt(fixture.seed), table)
	const points: Point[] = fixture.points.slice(0, 100)
	expect(points.map(p => [world.ground(p.x, p.z), ...world.climate(p.x, p.ground, p.z)])).toEqual(points.map(p => [p.ground, ...p.climate]))
}, 120_000)

test('Tectonic\'s min_y and max_y set the noise settings\' build limits', () => {
	const table: BiomeTableEntry[] = readJson(join(FIXTURES, 'tectonic-default/overworld_biome_table.json')).entries
	const config = parseTectonicConfig(readFileSync(join(FIXTURES, 'tectonic-default/tectonic.json'), 'utf8'))
	const world = createWorld(datapacks, { ...config, global_terrain: { ...config.global_terrain, min_y: -128, max_y: 384 } }, 12345n, table)
	expect(world.minY).toBe(-128)
})

function surveyJson(survey: Survey): RecordedSurvey {
	const { sighting } = survey
	return {
		x: sighting.x, z: sighting.z, ground: sighting.groundHeight, biome: sighting.surfaceBiome, biome_tie: survey.biomeTie,
		beneath: survey.beneath.map(b => ({ biome: b.biome, highest_y: b.highestY })),
	}
}

// Minecraft picks among tied biomes by what it looked up before, so a tied biome, at the surface or beneath, need only be one of them.
function compare(at: string, computed: Omit<Point, 'climate'>, recorded: Omit<Point, 'climate'>, world: World, table: BiomeTableEntry[]): string[] {
	const tiedBiomes = recorded.biome_tie ? nearestBiomes(table, world.climate(recorded.x, recorded.ground, recorded.z)) : []
	let actual = computed.biome_tie && tiedBiomes.includes(computed.biome) && tiedBiomes.includes(recorded.biome) ? { ...computed, biome: recorded.biome } : computed
	if ('beneath' in recorded && computed.biome_tie && recorded.biome_tie && beneathCouldBe(recorded as RecordedSurvey, world, table)) {
		actual = { ...actual, beneath: (recorded as RecordedSurvey).beneath } as typeof actual
	}
	const expected = Object.fromEntries(Object.keys(actual).map(key => [key, recorded[key as keyof typeof recorded]]))
	if (JSON.stringify(actual) === JSON.stringify(expected)) return []
	return [`${at}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`]
}

// Whether some pick among the biomes nearest each Y read beneath gives exactly the recorded beneath list.
function beneathCouldBe(recorded: RecordedSurvey, world: World, table: BiomeTableEntry[]): boolean {
	const listed = new Set([recorded.biome])
	let next = 0
	for (let y = recorded.ground - 16; y >= world.minY; y -= 16) {
		const biomes = nearestBiomes(table, world.climate(recorded.x, y, recorded.z))
		const entry = recorded.beneath[next]
		if (entry?.highest_y === y) {
			if (!biomes.includes(entry.biome)) return false
			listed.add(entry.biome)
			next++
		} else if (!biomes.some(b => listed.has(b))) {
			return false
		}
	}
	return next === recorded.beneath.length
}
