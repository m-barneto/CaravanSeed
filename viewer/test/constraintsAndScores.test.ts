import { describe, expect, test } from 'vitest'
import type { EntryKind } from '../src/constraintsAndScores.js'
import { constraintVerdicts, ENTRY_TYPES, entryOfType, parseConstraintsAndScores, ruledOutBySighting, scoreTerms, siteScore } from '../src/constraintsAndScores.js'
import { InvalidFields } from '../src/invalidFields.js'
import { createRegionGrid, regionAt } from '../src/regionGrid.js'
import type { Sighting } from '../src/surveyor.js'

const registry = { biomes: ['minecraft:ocean', 'minecraft:plains'], tags: { 'minecraft:is_ocean': ['minecraft:ocean'] } }
const deep = { type: 'ground_height', min: 0 }
const grid = createRegionGrid({ size: 512, fineSpacing: 4, margin: 64, coarseSpacing: 32, refinedCells: 4 })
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
		const terms = scoreTerms(data, survey.sighting)
		expect(terms).toEqual([{ id: 'x:centre', value: 0.25, weight: 0.5 }, { id: 'x:low', value: 0.5, weight: 2 }, { id: 'x:ocean', value: 1, weight: 0.25 }])
		expect(terms.reduce((sum, term) => sum + term.value * term.weight, 0)).toBe(siteScore(data, survey))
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
