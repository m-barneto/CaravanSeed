import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { Settings } from '../src/settings.js'
import { DEFAULT_SETTINGS, formatSettings, parseSettings, searchKey, validateSettings, worldKey } from '../src/settings.js'
import { parseTectonicConfig, withTectonicSetting } from '../src/tectonicSettings.js'

const FIXTURES = join(import.meta.dirname, '../../fixtures')
const registry = JSON.parse(readFileSync(join(FIXTURES, 'tectonic-default/biomes.json'), 'utf8'))
const variantTectonic = parseTectonicConfig(readFileSync(join(FIXTURES, 'tectonic-variant/tectonic.json'), 'utf8'))

const changed: Settings = {
	tectonic: withTectonicSetting(variantTectonic, 'caves.cheese_enabled', false),
	regionGrid: { size: 256, fineSpacing: 8, margin: 16, coarseSpacing: 64, refinedCells: 2 },
	constraintsAndScores: {
		constraints: { 'pack:dry/not_ocean': { type: 'surface_biome', not_in: '#minecraft:is_ocean' } },
		scores: { 'pack:centre': { type: 'region_centre', weight: 0.5 }, 'pack:forest': { type: 'surface_biome', biomes: ['minecraft:forest', 'minecraft:birch_forest'], weight: 0.25 } },
	},
}

describe('settings in the URL', () => {
	test('the defaults add nothing to the URL', () => {
		expect(formatSettings(DEFAULT_SETTINGS)).toBe('')
		expect(parseSettings('?seed=1&x=2&z=3&zoom=-4')).toEqual(DEFAULT_SETTINGS)
	})

	test('changed settings survive a round trip, keeping only what differs', () => {
		const search = formatSettings(changed)
		expect(search).toMatch(/^biomes\.temperature_scale=0\.5&caves\.cheese_enabled=false&continents\.ocean_offset=-0\.4&region_size=256&fine_spacing=8&region_margin=16&coarse_spacing=64&refined_cells=2&cs=[\w-]+$/)
		expect(parseSettings(`?seed=5&${search}`)).toEqual(changed)
	})

	test('rejects unknown and malformed parameters', () => {
		expect(() => parseSettings('?colour=red')).toThrow('Unknown URL parameter colour')
		expect(() => parseSettings('?region_size=big')).toThrow('region_size must be a whole number, not "big"')
		expect(() => parseSettings('?caves.cheese_enabled=yes')).toThrow('caves.cheese_enabled must be true or false')
		expect(() => parseSettings('?biomes.temperature_scale=0.5x')).toThrow('biomes.temperature_scale must be a number')
		expect(() => parseSettings('?cs=notdeflate')).toThrow('The cs URL parameter is not compressed Constraints and Scores')
	})

	test('keeps invalid values for the settings panel to report', () => {
		expect(parseSettings('?region_margin=300').regionGrid.margin).toBe(300)
	})
})

describe('cache keys', () => {
	const key = (settings: Settings, seed = 12345n) => ({ world: worldKey(seed, settings.tectonic), search: searchKey(seed, settings) })
	const defaults = key(DEFAULT_SETTINGS)

	test('change with the seed and Tectonic settings', () => {
		expect(key(DEFAULT_SETTINGS, 1n).world).not.toBe(defaults.world)
		const tectonic = key({ ...DEFAULT_SETTINGS, tectonic: withTectonicSetting(DEFAULT_SETTINGS.tectonic, 'biomes.temperature_scale', 0.5) })
		expect(tectonic.world).not.toBe(defaults.world)
		expect(tectonic.search).not.toBe(defaults.search)
	})

	test('change the Region Search key, but not the world key, with the RegionGrid and the Constraints and Scores', () => {
		const grid = key({ ...DEFAULT_SETTINGS, regionGrid: { ...DEFAULT_SETTINGS.regionGrid, refinedCells: 5 } })
		const data = key({ ...DEFAULT_SETTINGS, constraintsAndScores: changed.constraintsAndScores })
		expect([grid.world, data.world]).toEqual([defaults.world, defaults.world])
		expect(new Set([defaults.search, grid.search, data.search]).size).toBe(3)
	})

	test('are the same for the same settings written in another order', () => {
		const { constraints, scores } = DEFAULT_SETTINGS.constraintsAndScores
		const reordered = Object.fromEntries(Object.entries(scores).reverse())
		expect(key({ ...DEFAULT_SETTINGS, constraintsAndScores: { scores: reordered, constraints } })).toEqual(defaults)
	})
})

describe('validateSettings', () => {
	test('accepts the defaults and the changed settings', () => {
		expect(validateSettings(DEFAULT_SETTINGS, registry).regionGrid).toEqual(DEFAULT_SETTINGS.regionGrid)
		expect(validateSettings(changed, registry).constraintsAndScores.scores.map(s => s.id)).toEqual(['pack:centre', 'pack:forest'])
	})

	test('reports every invalid part at once', () => {
		const invalid: Settings = {
			tectonic: withTectonicSetting(DEFAULT_SETTINGS.tectonic, 'global_terrain.min_y', -60),
			regionGrid: { ...DEFAULT_SETTINGS.regionGrid, margin: 300 },
			constraintsAndScores: { constraints: { 'x:a': { type: 'ground_height', min: 1.5 } }, scores: {} },
		}
		expect(() => validateSettings(invalid, registry)).toThrow([
			'Tectonic\'s min_y must be a multiple of 16 from -2032 to 0, not -60',
			'Region Margin must be at least 0 and less than half the Region size, not 300',
			'Invalid Constraint x:a: Expected min to be an int',
		].join('\n'))
	})

	test.each([
		['global_terrain.max_y', 240, 'max_y must be a multiple of 16 from 256 to 2032, not 240'],
		['global_terrain.max_y', 2048, 'max_y must be a multiple of 16 from 256 to 2032, not 2048'],
		['global_terrain.min_y', 16, 'min_y must be a multiple of 16 from -2032 to 0, not 16'],
		['global_terrain.vertical_scale', NaN, 'global_terrain.vertical_scale must be a number, not null'],
		['global_terrain.ultrasmooth', true, 'The viewer can\'t show Tectonic\'s terrain with global_terrain.ultrasmooth = true'],
		['experimental.improved_jungle_pillars', true, 'experimental.improved_jungle_pillars = true'],
		['islands.enabled', false, 'islands.enabled = false while continents.ocean_offset is below -0.49'],
	])('rejects Tectonic setting %s = %s', (setting, value, message) => {
		expect(() => validateSettings({ ...DEFAULT_SETTINGS, tectonic: withTectonicSetting(DEFAULT_SETTINGS.tectonic, setting, value) }, registry)).toThrow(message)
	})

	test('accepts islands.enabled = false where Tectonic keeps islands anyway', () => {
		const tectonic = withTectonicSetting(withTectonicSetting(DEFAULT_SETTINGS.tectonic, 'islands.enabled', false), 'continents.ocean_offset', -0.4)
		expect(() => validateSettings({ ...DEFAULT_SETTINGS, tectonic }, registry)).not.toThrow()
	})
})
