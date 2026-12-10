import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { createRegionGrid } from '../src/regionGrid.js'
import type { Survey } from '../src/surveyor.js'
import { createSurveyor } from '../src/surveyor.js'
import { parseTectonicConfig } from '../src/tectonic.js'
import type { BiomeTableEntry, Climate, DatapackFile, World } from '../src/world.js'
import { createWorld, nearestBiomes } from '../src/world.js'

const FIXTURES = join(import.meta.dirname, '../../fixtures')

type Point = { x: number, z: number, ground: number, biome: string, biome_tie: boolean, climate: Climate }
type RecordedBeneath = { biome: string, highest_y: number }
type RecordedSurvey = Omit<Point, 'climate'> & { beneath: RecordedBeneath[] }
type RecordedRegionSearch = {
	grid: { size: number, fine_spacing: number, margin: number, coarse_spacing: number, refined_cells: number }
	sightings: Omit<Point, 'climate'>[]
	surveys: RecordedSurvey[]
}

// Points where the mod's aquifer barriers decide the ground, which the viewer doesn't reproduce yet (ADR-0005).
const AQUIFER_BARRIER_GAPS: string[] = ['tectonic-variant seed -4172144997902289642 (-240, -144)']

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

describe.each(['tectonic-default', 'tectonic-variant'])('%s', settings => {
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
			if (ground !== p.ground && !AQUIFER_BARRIER_GAPS.includes(at)) {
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

	test.each(seeds)('Sightings and Surveys of %s', file => {
		const fixture = readJson(join(dir, file))
		const world = createWorld(datapacks, config, BigInt(fixture.seed), table)
		const recordedGrounds = new Map<string, number>()
		const atOf = (x: number, z: number) => `${settings} seed ${fixture.seed} (${x}, ${z})`
		const searches: RecordedRegionSearch[] = fixture.region_searches
		for (const search of searches) {
			for (const recorded of [...search.sightings, ...search.surveys]) {
				recordedGrounds.set(atOf(recorded.x, recorded.z), recorded.ground)
			}
		}
		const worldWithGaps: World = {
			...world,
			ground: (x, z) => {
				const at = atOf(x, z)
				if (!AQUIFER_BARRIER_GAPS.includes(at)) return world.ground(x, z)
				const ground = world.ground(x, z)
				expect(ground, `${at} is listed in AQUIFER_BARRIER_GAPS but matches`).not.toBe(recordedGrounds.get(at))
				return recordedGrounds.get(at)!
			},
		}

		const mismatches: string[] = []
		for (const search of searches) {
			const { size, fine_spacing, margin, coarse_spacing, refined_cells } = search.grid
			const surveyor = createSurveyor(worldWithGaps, createRegionGrid({ size, fineSpacing: fine_spacing, margin, coarseSpacing: coarse_spacing, refinedCells: refined_cells }))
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

function surveyJson(survey: Survey): RecordedSurvey {
	const { sighting } = survey
	return {
		x: sighting.x, z: sighting.z, ground: sighting.groundHeight, biome: sighting.surfaceBiome, biome_tie: survey.biomeTie,
		beneath: survey.beneath.map(b => ({ biome: b.biome, highest_y: b.highestY })),
	}
}

// Minecraft picks among tied biomes by what it looked up before, so a tied surface biome need only be one of them.
function compare(at: string, computed: Omit<Point, 'climate'>, recorded: Omit<Point, 'climate'>, world: World, table: BiomeTableEntry[]): string[] {
	const tiedBiomes = recorded.biome_tie ? nearestBiomes(table, world.climate(recorded.x, recorded.ground, recorded.z)) : []
	const actual = computed.biome_tie && tiedBiomes.includes(computed.biome) && tiedBiomes.includes(recorded.biome) ? { ...computed, biome: recorded.biome } : computed
	const expected = Object.fromEntries(Object.keys(actual).map(key => [key, recorded[key as keyof typeof recorded]]))
	if (JSON.stringify(actual) === JSON.stringify(expected)) return []
	return [`${at}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`]
}
