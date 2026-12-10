import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { BiomeRegistry } from '../src/constraintsAndScores.js'
import { parseConstraintsAndScores } from '../src/constraintsAndScores.js'
import { createRegionGrid, regionAt } from '../src/regionGrid.js'
import type { RegionSearch } from '../src/regionSearch.js'
import { searchRegion } from '../src/regionSearch.js'
import type { Sighting, Survey, Surveyor } from '../src/surveyor.js'
import { parseTectonicConfig } from '../src/tectonicSettings.js'
import type { DatapackFile, World } from '../src/world.js'
import { createWorld } from '../src/world.js'

const FIXTURES = join(import.meta.dirname, '../../fixtures')

type RecordedSighting = { x: number, z: number, ground: number, biome: string, biome_tie: boolean }
type RecordedSurvey = RecordedSighting & { beneath: { biome: string, highest_y: number }[] }
type RecordedGrid = { size: number, fine_spacing: number, margin: number, coarse_spacing: number, refined_cells: number }
type RecordedRegionSearch = { grid: RecordedGrid, region: [number, number], sightings: RecordedSighting[], surveys: RecordedSurvey[], candidate_site: unknown }
type Fixture = { seed: string, sea_level: number, region_searches: RecordedRegionSearch[] }

function readJson(path: string) {
	return JSON.parse(readFileSync(path, 'utf8'))
}

function readDatapack(root: string): DatapackFile[] {
	return readdirSync(root, { recursive: true, encoding: 'utf8' })
		.filter(f => f.endsWith('.json'))
		.map(f => ({ path: relative(root, join(root, f)).replaceAll('\\', '/'), json: readJson(join(root, f)) }))
}

const datapacks = [
	...readDatapack(join(FIXTURES, 'vanilla-1.21.1')),
	...readDatapack(join(FIXTURES, 'tectonic-3.0.28')),
]

function worldOf(settings: string, fixture: Fixture): World {
	const dir = join(FIXTURES, settings)
	const config = parseTectonicConfig(readFileSync(join(dir, 'tectonic.json'), 'utf8'))
	return createWorld(datapacks, config, BigInt(fixture.seed), readJson(join(dir, 'overworld_biome_table.json')).entries)
}

function gridOf({ size, fine_spacing, margin, coarse_spacing, refined_cells }: RecordedGrid) {
	return createRegionGrid({ size, fineSpacing: fine_spacing, margin, coarseSpacing: coarse_spacing, refinedCells: refined_cells })
}

// Replays the recorded Sightings and Surveys; Scores read the surroundings from world.
function replayingSurveyor(recording: RecordedRegionSearch, seaLevel: number, world: World): Surveyor {
	const grid = gridOf(recording.grid)
	const find = <T extends RecordedSighting>(recorded: T[], x: number, z: number, kind: string) => {
		const found = recorded.find(r => r.x === x && r.z === z)
		if (!found) throw new Error(`No recorded ${kind} at (${x}, ${z})`)
		return found
	}
	const sightingOf = (r: RecordedSighting): Sighting =>
		({ region: regionAt(grid, r.x, r.z), x: r.x, z: r.z, groundHeight: r.ground, seaLevel, surfaceBiome: r.biome, biomeTie: r.biome_tie })
	return {
		sight: (x, z) => sightingOf(find(recording.sightings, x, z, 'Sighting')),
		survey: (x, z): Survey => {
			const r = find(recording.surveys, x, z, 'Survey')
			return { sighting: sightingOf(r), beneath: r.beneath.map(b => ({ biome: b.biome, highestY: b.highest_y })), biomeTie: r.biome_tie }
		},
		groundHeight: world.ground,
		biomeAt: world.biomeAt,
	}
}

function fixtureJson(search: RegionSearch, recordedGrid: RecordedGrid) {
	const sightingJson = (s: Sighting, biomeTie: boolean) => ({ x: s.x, z: s.z, ground: s.groundHeight, biome: s.surfaceBiome, biome_tie: biomeTie })
	const site = search.candidateSite
	return {
		grid: recordedGrid,
		region: [search.region.x, search.region.z],
		sightings: search.sightings.map(j => ({ ...sightingJson(j.sighting, j.sighting.biomeTie), ruled_out_by: j.ruledOutBy, estimate: j.estimate, refined: j.refined })),
		surveys: search.surveys.map(j => ({
			...sightingJson(j.survey.sighting, j.survey.biomeTie),
			beneath: j.survey.beneath.map(b => ({ biome: b.biome, highest_y: b.highestY })),
			ruled_out_by: j.ruledOutBy,
			site_score: j.siteScore,
		})),
		candidate_site: site && { x: site.x, y: site.y, z: site.z, site_score: site.siteScore },
	}
}

function reversed(entries: Record<string, unknown>) {
	return Object.fromEntries(Object.entries(entries).reverse())
}

describe.each(['tectonic-default', 'tectonic-variant'])('%s', settings => {
	const dir = join(FIXTURES, settings)
	const registry: BiomeRegistry = readJson(join(dir, 'biomes.json'))
	const { constraints, scores } = readJson(join(dir, 'constraints_and_scores.json'))
	const data = parseConstraintsAndScores(reversed(constraints), reversed(scores), registry)
	const fixtures: [string, Fixture][] = readdirSync(dir).filter(f => f.startsWith('seed_')).map(f => [f, readJson(join(dir, f))])

	test.each(fixtures)('Region Searches of %s', (_, fixture) => {
		const world = worldOf(settings, fixture)
		for (const recording of fixture.region_searches) {
			const region = { grid: gridOf(recording.grid), x: recording.region[0], z: recording.region[1] }
			const search = searchRegion(region, replayingSurveyor(recording, fixture.sea_level, world), data)
			expect(fixtureJson(search, recording.grid)).toEqual(recording)
		}
	}, 120_000)
})

describe('a corrupted recording', () => {
	const dir = join(FIXTURES, 'tectonic-default')
	const { constraints, scores } = readJson(join(dir, 'constraints_and_scores.json'))
	const data = parseConstraintsAndScores(constraints, scores, readJson(join(dir, 'biomes.json')))
	const fixture: Fixture = readJson(join(dir, 'seed_0.json'))
	const recording = fixture.region_searches.find(r => r.candidate_site !== null)!
	const region = { grid: gridOf(recording.grid), x: recording.region[0], z: recording.region[1] }
	const world = worldOf('tectonic-default', fixture)

	test('fails when a point is missing', () => {
		const corrupted = structuredClone(recording)
		corrupted.surveys.pop()
		expect(() => searchRegion(region, replayingSurveyor(corrupted, fixture.sea_level, world), data)).toThrow(/No recorded Survey/)
	})

	test('no longer matches when the Candidate Site is an ocean', () => {
		const corrupted = structuredClone(recording)
		const site = recording.candidate_site as { x: number, z: number }
		corrupted.surveys.find(s => s.x === site.x && s.z === site.z)!.biome = 'minecraft:ocean'
		const search = searchRegion(region, replayingSurveyor(corrupted, fixture.sea_level, world), data)
		expect(() => expect(fixtureJson(search, recording.grid)).toEqual(recording)).toThrow()
		expect(search.candidateSite).not.toEqual(expect.objectContaining({ x: site.x, z: site.z }))
	})
})
