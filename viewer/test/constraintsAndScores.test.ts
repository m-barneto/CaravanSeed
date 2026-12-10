import { describe, expect, test } from 'vitest'
import { parseConstraintsAndScores, ruledOutBySighting } from '../src/constraintsAndScores.js'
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
	])('fails the whole parse on %s', (_, constraints, scores) => {
		expect(() => parseConstraintsAndScores({ 'x:valid': deep, ...constraints }, scores, registry)).toThrow(/Invalid (Constraint|Score) x:a/)
	})
})
