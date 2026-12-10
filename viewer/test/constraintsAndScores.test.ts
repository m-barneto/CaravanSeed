import { describe, expect, test } from 'vitest'
import type { EntryKind } from '../src/constraintsAndScores.js'
import { constraintVerdicts, ENTRY_TYPES, entryOfType, estimate, parseConstraintsAndScores, ruledOutBySighting, scoreTerms, siteScore } from '../src/constraintsAndScores.js'
import { InvalidFields } from '../src/invalidFields.js'
import { createRegionGrid, regionAt } from '../src/regionGrid.js'
import type { Sighting, Surroundings } from '../src/surveyor.js'

const registry = { biomes: ['minecraft:ocean', 'minecraft:plains'], tags: { 'minecraft:is_ocean': ['minecraft:ocean'] } }
const deep = { type: 'ground_height', min: 0 }
const grid = createRegionGrid({ size: 512, fineSpacing: 4, margin: 64, coarseSpacing: 32, refinedCells: 4 })
const nowhere: Surroundings = {
	groundHeight: () => { throw new Error('Not read') },
	biomeAt: () => { throw new Error('Not read') },
}
const deepOcean: Sighting = { region: regionAt(grid, 0, 0), x: 0, z: 0, groundHeight: 40, seaLevel: 63, surfaceBiome: 'minecraft:ocean', biomeTie: false }

describe('parseConstraintsAndScores', () => {
	test('orders by path, then namespace', () => {
		const data = parseConstraintsAndScores({ 'a:b': deep, 'b:a': deep, '_x:a': deep, '0x:a': deep, 'a': deep }, {}, registry)
		expect(data.constraints.map(c => c.id)).toEqual(['0x:a', '_x:a', 'b:a', 'minecraft:a', 'a:b'])
	})

	test.each(['', ':a', 'x:'])('rejects the ID "%s"', id => {
		expect(() => parseConstraintsAndScores({ [id]: deep }, {}, registry)).toThrow(`Invalid resource location ${id}`)
	})

	test('leaves out disabled entries', () => {
		const data = parseConstraintsAndScores({ 'x:a': { ...deep, enabled: false }, 'x:b': { type: 'surface_biome', in: '#is_ocean' } }, {}, registry)
		expect(data.constraints.map(c => c.id)).toEqual(['x:b'])
		expect(ruledOutBySighting(data, deepOcean)).toBe(null)
	})

	test.each([
		['an unknown biome', { 'x:a': { type: 'surface_biome', in: ['minecraft:plains', 'minecraft:moon'] } }, {}],
		['an unknown tag', { 'x:a': { type: 'surface_biome', not_in: '#minecraft:is_moon' } }, {}],
		['both in and not_in', { 'x:a': { type: 'surface_biome', in: 'ocean', not_in: 'plains' } }, {}],
		['an unknown type', { 'x:a': { type: 'moon' } }, {}],
		['a Score without a weight', {}, { 'x:a': { type: 'region_centre' } }],
		['a Score with from equal to to', {}, { 'x:a': { type: 'ground_height', from: 1, to: 1, weight: 1 } }],
		['a max_distance of 0', {}, { 'x:a': { type: 'water_distance', biomes: 'ocean', max_distance: 0, weight: 1 } }],
		['a tolerance of 0', {}, { 'x:a': { type: 'flat_ground', radius: 16, tolerance: 0, weight: 1 } }],
		['a fractional int, which Gson would truncate', { 'x:a': { type: 'ground_height', min: 1.5 } }, {}],
		['a non-boolean enabled, which Gson would read with parseBoolean', { 'x:a': { ...deep, enabled: 'false' } }, {}],
		['a non-string type', { 'x:a': { type: 1 } }, {}],
	])('fails the whole parse on %s', (_, constraints, scores) => {
		expect(() => parseConstraintsAndScores({ 'x:valid': deep, ...constraints }, scores, registry)).toThrow(/Invalid (Constraint|Score) x:a/)
	})
})

describe('the per-Score breakdown and Constraint verdicts', () => {
	const data = parseConstraintsAndScores(
		{ 'x:not_ocean': { type: 'surface_biome', not_in: '#is_ocean' }, 'x:deep': deep, 'x:no_ocean_beneath': { type: 'biome_beneath', not_in: 'ocean' } },
		{ 'x:ocean': { type: 'surface_biome', biomes: 'ocean', weight: 0.25 }, 'x:centre': { type: 'region_centre', weight: 0.5 }, 'x:low': { type: 'ground_height', from: 0, to: -46, weight: 2 } },
		registry)
	const survey = { sighting: { ...deepOcean, x: 112, z: 256 }, beneath: [{ biome: 'minecraft:plains', highestY: 24 }], biomeTie: false }

	test('names each Score with its value and weight, summing to the Site Score', () => {
		const terms = scoreTerms(data, survey, nowhere)
		expect(terms).toEqual([{ id: 'x:centre', value: 0.25, weight: 0.5 }, { id: 'x:low', value: 0.5, weight: 2 }, { id: 'x:ocean', value: 1, weight: 0.25 }])
		expect(terms.reduce((sum, term) => sum + term.value * term.weight, 0)).toBe(siteScore(data, survey, nowhere))
	})

	test('judges every Constraint, not only the first that fails', () => {
		expect(constraintVerdicts(data, survey)).toEqual([{ id: 'x:deep', passed: false }, { id: 'x:no_ocean_beneath', passed: true }, { id: 'x:not_ocean', passed: false }])
	})
})

test('names every invalid entry by its kind and key as written', () => {
	const parse = () => parseConstraintsAndScores(
		{ 'Bad ID': deep, 'x:a': { type: 'moon' }, ocean: deep, 'minecraft:ocean': deep },
		{ 'x:b': { type: 'region_centre' } },
		registry)
	expect(parse).toThrow(InvalidFields)
	try {
		parse()
	} catch (error) {
		expect((error as InvalidFields).errors.map(e => e.field)).toEqual(['constraints:Bad ID', 'constraints:x:a', 'constraints:minecraft:ocean', 'scores:x:b'])
	}
})

describe('Scores that read the surroundings', () => {
	const survey = { sighting: { ...deepOcean, groundHeight: 70 }, beneath: [], biomeTie: false }
	const surroundings = (groundHeight: (x: number, z: number) => number, biomeAt: (x: number, y: number, z: number) => string = () => 'minecraft:plains', tieAt?: [number, number]): Surroundings =>
		({ groundHeight, biomeAt: (x, y, z) => ({ biome: biomeAt(x, y, z), biomeTie: x === tieAt?.[0] && z === tieAt?.[1] }) })

	test('water_distance falls with distance to the nearest biome in the set at sea level, never counting a Biome Tie', () => {
		const data = parseConstraintsAndScores({}, { 'x:a': { type: 'water_distance', biomes: '#is_ocean', max_distance: 128, weight: 1 } }, registry)
		const oceanAt = (ox: number, oz: number) => surroundings(() => 0, (x, y, z) => y === 63 && x === ox && z === oz ? 'minecraft:ocean' : 'minecraft:plains')
		expect(siteScore(data, survey, oceanAt(48, -64))).toBe(0.375)
		expect(siteScore(data, survey, oceanAt(0, 0))).toBe(1)
		expect(siteScore(data, survey, oceanAt(96, 96))).toBe(0)
		const tiedOceanAt0AndOceanAt64 = surroundings(() => 0, (x, y, z) => z === 0 && (x === 0 || x === 64) ? 'minecraft:ocean' : 'minecraft:plains', [0, 0])
		expect(siteScore(data, survey, tiedOceanAt0AndOceanAt64)).toBe(0.5)
	})

	test('flat_ground falls with the height range around the location', () => {
		const data = parseConstraintsAndScores({}, { 'x:a': { type: 'flat_ground', radius: 16, tolerance: 8, weight: 1 } }, registry)
		expect(siteScore(data, survey, surroundings(() => 70))).toBe(1)
		expect(siteScore(data, survey, surroundings((x, z) => x === 16 && z === -16 ? 72 : x === -16 && z === 0 ? 68 : 70))).toBe(0.5)
		expect(siteScore(data, survey, surroundings((x, z) => x === 0 && z === 16 ? 90 : 70))).toBe(0)
	})

	test('neither counts in the Estimate', () => {
		const data = parseConstraintsAndScores({}, {
			'x:a': { type: 'water_distance', biomes: '#is_ocean', max_distance: 128, weight: 1 },
			'x:b': { type: 'flat_ground', radius: 16, tolerance: 8, weight: 1 },
		}, registry)
		expect(estimate(data, survey.sighting)).toBe(0)
	})
})

describe('entryOfType', () => {
	test.each(Object.entries(ENTRY_TYPES).flatMap(([kind, types]) => Object.keys(types).map(type => [kind as EntryKind, type] as const)))('gives a valid %s entry of type %s', (kind, type) => {
		const entry = entryOfType(kind, type, { type: 'surface_biome', in: '#minecraft:is_ocean' })
		expect(() => parseConstraintsAndScores(kind === 'constraints' ? { 'x:a': entry } : {}, kind === 'scores' ? { 'x:a': entry } : {}, registry)).not.toThrow()
	})

	test('keeps the biome set, in or not_in, and enabled, and resets the rest', () => {
		expect(entryOfType('constraints', 'biome_beneath', { type: 'surface_biome', in: ['minecraft:plains'], enabled: false }))
			.toEqual({ type: 'biome_beneath', in: ['minecraft:plains'], enabled: false })
		expect(entryOfType('scores', 'surface_biome', { type: 'ground_height', from: 5, to: 9, weight: 0.3 }))
			.toEqual({ type: 'surface_biome', biomes: [], weight: 1 })
		expect(entryOfType('constraints', 'surface_biome', { type: 'surface_biome', biomes: '#minecraft:is_ocean' }))
			.toEqual({ type: 'surface_biome', not_in: '#minecraft:is_ocean' })
	})
})
