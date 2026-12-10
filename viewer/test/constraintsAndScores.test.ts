import { describe, expect, test } from 'vitest'
import type { EntryKind } from '../src/constraintsAndScores.js'
import { constraintVerdicts, ENTRY_TYPES, entryOfType, parseConstraintsAndScores, ruledOutBy, ruledOutBySighting, scoreTerms, siteScore } from '../src/constraintsAndScores.js'
import { InvalidFields } from '../src/invalidFields.js'
import { createRegionGrid, regionAt } from '../src/regionGrid.js'
import type { Sighting, Surroundings } from '../src/surveyor.js'

const registry = { biomes: ['minecraft:ocean', 'minecraft:plains'], tags: { 'minecraft:is_ocean': ['minecraft:ocean'] } }
const deep = { type: 'ground_height', min: 0 }
const grid = createRegionGrid({ size: 512, coarseSpacing: 32 })
const nowhere: Surroundings = {
	groundHeight: () => { throw new Error('Not read') },
	biomeAt: () => { throw new Error('Not read') },
	surfaceBiomeAt: () => { throw new Error('Not read') },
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
		expect(ruledOutBySighting(data, deepOcean, nowhere)).toBe(null)
	})

	test('a biome list may mix #tags and biomes', () => {
		const data = parseConstraintsAndScores({}, { 'x:a': { type: 'surface_biome', biomes: ['#is_ocean', 'plains'], weight: 1 } }, registry)
		const score = (surfaceBiome: string) => siteScore(data, { sighting: { ...deepOcean, surfaceBiome }, beneath: [], biomeTie: false }, nowhere)
		expect([score('minecraft:ocean'), score('minecraft:plains'), score('minecraft:desert')]).toEqual([1, 1, 0])
	})

	test.each([
		['an unknown biome', { 'x:a': { type: 'surface_biome', in: ['minecraft:plains', 'minecraft:moon'] } }, {}],
		['an unknown tag', { 'x:a': { type: 'surface_biome', not_in: '#minecraft:is_moon' } }, {}],
		['an unknown tag in a list', { 'x:a': { type: 'surface_biome', in: ['minecraft:plains', '#minecraft:is_moon'] } }, {}],
		['both in and not_in', { 'x:a': { type: 'surface_biome', in: 'ocean', not_in: 'plains' } }, {}],
		['an unknown type', { 'x:a': { type: 'moon' } }, {}],
		['a Score without a weight', {}, { 'x:a': { type: 'region_edge', max_distance: 64 } }],
		['a Score with from equal to to', {}, { 'x:a': { type: 'ground_height', from: 1, to: 1, weight: 1 } }],
		['a max_distance of 0', {}, { 'x:a': { type: 'water_distance', biomes: 'ocean', max_distance: 0, weight: 1 } }],
		['a region_edge max_distance of 0', {}, { 'x:a': { type: 'region_edge', max_distance: 0, weight: 1 } }],
		['a tolerance of 0', {}, { 'x:a': { type: 'flat_ground', radius: 16, tolerance: 0, weight: 1 } }],
		['a near_biome Constraint max_cells of 0', { 'x:a': { type: 'near_biome', in: 'ocean', max_cells: 0 } }, {}],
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
		{ 'x:ocean': { type: 'surface_biome', biomes: 'ocean', weight: 0.25 }, 'x:edge': { type: 'region_edge', max_distance: 448, weight: 0.5 }, 'x:low': { type: 'ground_height', from: 0, to: -46, weight: 2 } },
		registry)
	const survey = { sighting: { ...deepOcean, x: 112, z: 256 }, beneath: [{ biome: 'minecraft:plains', highestY: 24 }], biomeTie: false }

	test('names each Score with its value and weight, summing to the Site Score', () => {
		const terms = scoreTerms(data, survey, nowhere)
		expect(terms).toEqual([{ id: 'x:edge', value: 0.25, weight: 0.5 }, { id: 'x:low', value: 0.5, weight: 2 }, { id: 'x:ocean', value: 1, weight: 0.25 }])
		expect(terms.reduce((sum, term) => sum + term.value * term.weight, 0)).toBe(siteScore(data, survey, nowhere))
	})

	test('judges every Constraint, not only the first that fails', () => {
		expect(constraintVerdicts(data, survey, nowhere)).toEqual([{ id: 'x:deep', passed: false }, { id: 'x:no_ocean_beneath', passed: true }, { id: 'x:not_ocean', passed: false }])
	})
})

test('names every invalid entry by its kind and key as written', () => {
	const parse = () => parseConstraintsAndScores(
		{ 'Bad ID': deep, 'x:a': { type: 'moon' }, ocean: deep, 'minecraft:ocean': deep },
		{ 'x:b': { type: 'region_edge', max_distance: 64 } },
		registry)
	expect(parse).toThrow(InvalidFields)
	try {
		parse()
	} catch (error) {
		expect((error as InvalidFields).errors.map(e => e.field)).toEqual(['constraints:Bad ID', 'constraints:x:a', 'constraints:minecraft:ocean', 'scores:x:b'])
	}
})

test('a Score\'s note goes with its term, and must be a string', () => {
	const score = { type: 'region_edge', max_distance: 64, weight: 1 }
	const data = parseConstraintsAndScores({}, { 'x:a': { ...score, note: 'Keeps sites apart' } }, registry)
	expect(scoreTerms(data, { sighting: deepOcean, beneath: [], biomeTie: false }, nowhere)[0].note).toBe('Keeps sites apart')
	expect(() => parseConstraintsAndScores({}, { 'x:a': { ...score, note: 1 } }, registry)).toThrow(InvalidFields)
})

describe('Scores that read the surroundings', () => {
	const survey = { sighting: { ...deepOcean, groundHeight: 70 }, beneath: [], biomeTie: false }
	const surroundings = (groundHeight: (x: number, z: number) => number, biomeAt: (x: number, y: number, z: number) => string = () => 'minecraft:plains', tieAt?: [number, number]): Surroundings =>
		({ groundHeight, biomeAt: (x, y, z) => ({ biome: biomeAt(x, y, z), biomeTie: x === tieAt?.[0] && z === tieAt?.[1] }), surfaceBiomeAt: () => { throw new Error('Not read') } })

	test('water_distance falls with distance to the nearest biome in the set at sea level, never counting a Biome Tie', () => {
		const data = parseConstraintsAndScores({}, { 'x:a': { type: 'water_distance', biomes: '#is_ocean', max_distance: 128, weight: 1 } }, registry)
		const oceanAt = (ox: number, oz: number) => surroundings(() => 0, (x, y, z) => y === 63 && x === ox && z === oz ? 'minecraft:ocean' : 'minecraft:plains')
		expect(siteScore(data, survey, oceanAt(48, -64))).toBe(0.375)
		expect(siteScore(data, survey, oceanAt(0, 0))).toBe(1)
		expect(siteScore(data, survey, oceanAt(96, 96))).toBe(0)
		const tiedOceanAt0AndOceanAt64 = surroundings(() => 0, (x, y, z) => z === 0 && (x === 0 || x === 64) ? 'minecraft:ocean' : 'minecraft:plains', [0, 0])
		expect(siteScore(data, survey, tiedOceanAt0AndOceanAt64)).toBe(0.5)
	})

	test('near_biome falls with cell distance to the nearest coarse cell centre whose surface biome is in the set, never counting a Biome Tie', () => {
		const data = parseConstraintsAndScores({}, { 'x:a': { type: 'near_biome', biomes: '#is_ocean', max_cells: 4, weight: 1 } }, registry)
		const oceanAt = (cells: [number, number][], tieAt?: [number, number]): Surroundings => ({
			...nowhere,
			surfaceBiomeAt: (x, z) => ({
				biome: cells.some(([cx, cz]) => x === cx * 32 + 16 && z === cz * 32 + 16) ? 'minecraft:ocean' : 'minecraft:plains',
				biomeTie: tieAt !== undefined && x === tieAt[0] * 32 + 16 && z === tieAt[1] * 32 + 16,
			}),
		})
		expect(siteScore(data, survey, oceanAt([[0, 0]]))).toBe(1)
		expect(siteScore(data, survey, oceanAt([[2, 0]]))).toBe(0.5)
		expect(siteScore(data, survey, oceanAt([[-1, -1]]))).toBeCloseTo(1 - Math.SQRT2 / 4)
		expect(siteScore(data, survey, oceanAt([[4, 0]]))).toBe(0)
		expect(siteScore(data, survey, oceanAt([[0, 0], [0, -1]], [0, 0]))).toBe(0.75)
	})

	test('a near_biome Constraint judges a Sighting by whether a coarse cell centre within max_cells is in the set, never counting a Biome Tie', () => {
		const data = parseConstraintsAndScores({ 'x:near': { type: 'near_biome', in: '#is_ocean', max_cells: 2 }, 'x:away': { type: 'near_biome', not_in: '#is_ocean', max_cells: 2 } }, {}, registry)
		const oceanAt = (cell: [number, number], tie = false): Surroundings => ({
			...nowhere,
			surfaceBiomeAt: (x, z) => {
				const ocean = x === cell[0] * 32 + 16 && z === cell[1] * 32 + 16
				return { biome: ocean ? 'minecraft:ocean' : 'minecraft:plains', biomeTie: ocean && tie }
			},
		})
		expect(ruledOutBySighting(data, survey.sighting, oceanAt([2, 0]))).toBe('x:away')
		expect(ruledOutBySighting(data, survey.sighting, oceanAt([-1, -1]))).toBe('x:away')
		expect(ruledOutBySighting(data, survey.sighting, oceanAt([2, 2]))).toBe('x:near')
		expect(ruledOutBySighting(data, survey.sighting, oceanAt([0, 0], true))).toBe('x:near')
		expect(ruledOutBy(data, survey, oceanAt([3, 0]))).toBe('x:near')
	})

	test('flat_ground falls with the height range around the location', () => {
		const data = parseConstraintsAndScores({}, { 'x:a': { type: 'flat_ground', radius: 16, tolerance: 8, weight: 1 } }, registry)
		expect(siteScore(data, survey, surroundings(() => 70))).toBe(1)
		expect(siteScore(data, survey, surroundings((x, z) => x === 16 && z === -16 ? 72 : x === -16 && z === 0 ? 68 : 70))).toBe(0.5)
		expect(siteScore(data, survey, surroundings((x, z) => x === 0 && z === 16 ? 90 : 70))).toBe(0)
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
