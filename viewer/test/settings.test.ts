import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { Settings } from '../src/settings.js'
import { InvalidFields } from '../src/invalidFields.js'
import { constraintsAndScoresInForce, DEFAULT_SETTINGS, formatSettings, parseSettings, searchKey, validateSettings, withoutPackEntry, withPackEntry, worldKey } from '../src/settings.js'
import { parseTectonicConfig, withTectonicSetting } from '../src/tectonicSettings.js'

const FIXTURES = join(import.meta.dirname, '../../fixtures')
const readJson = (path: string) => JSON.parse(readFileSync(join(FIXTURES, path), 'utf8'))
const fixtureSet = readJson('tectonic-default/constraints_and_scores.json')
const registry = JSON.parse(readFileSync(join(FIXTURES, 'tectonic-default/biomes.json'), 'utf8'))
const variantTectonic = parseTectonicConfig(readFileSync(join(FIXTURES, 'tectonic-variant/tectonic.json'), 'utf8'))

const changed: Settings = {
	tectonic: withTectonicSetting(variantTectonic, 'caves.cheese_enabled', false),
	regionGrid: { size: 256, coarseSpacing: 64 },
	minimumSiteScore: 0.5,
	constraintsAndScores: {
		base: 'fixtures',
		packs: {
			constraints: { 'pack:dry/not_ocean': { type: 'surface_biome', not_in: '#minecraft:is_ocean' } },
			scores: { 'pack:centre': { type: 'region_edge', max_distance: 64, weight: 0.5 }, 'pack:forest': { type: 'surface_biome', biomes: ['minecraft:forest', 'minecraft:birch_forest'], weight: 0.25 } },
		},
	},
}

const RESOURCES = join(import.meta.dirname, '../../src/main/resources/data')

// The mod's built-ins as they are on disk, read here apart from the viewer's own loader.
function readModBuiltIns() {
	const builtIns: { constraints: Record<string, unknown>, scores: Record<string, unknown> } = { constraints: {}, scores: {} }
	for (const namespace of readdirSync(RESOURCES)) {
		for (const [folder, kind] of [['constraint', 'constraints'], ['score', 'scores']] as const) {
			const root = join(RESOURCES, namespace, 'caravanseed', folder)
			if (!existsSync(root)) continue
			for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.json'))) {
				builtIns[kind][`${namespace}:${file.replaceAll('\\', '/').slice(0, -'.json'.length)}`] = JSON.parse(readFileSync(join(root, file), 'utf8'))
			}
		}
	}
	return builtIns
}

const MOD_BUILT_INS = readModBuiltIns()

describe('Constraints and Scores in force', () => {
	test('start from the mod\'s built-ins, read from its resources', () => {
		expect(DEFAULT_SETTINGS.constraintsAndScores.base).toBe('mod')
		expect(constraintsAndScoresInForce(DEFAULT_SETTINGS.constraintsAndScores)).toEqual(MOD_BUILT_INS)
	})

	test('are exactly the fixture set on the fixture base without packs', () => {
		expect(constraintsAndScoresInForce({ ...DEFAULT_SETTINGS.constraintsAndScores, base: 'fixtures' })).toEqual(fixtureSet)
	})

	test('layer packs on the base: a pack adds entries and replaces or turns off the base\'s entries by ID', () => {
			const [turnedOff] = Object.keys(MOD_BUILT_INS.constraints)
		const [replaced] = Object.keys(MOD_BUILT_INS.scores)
		const packs = {
			constraints: { [turnedOff]: { enabled: false }, 'pack:dry': { type: 'ground_height', min: 4 } },
			scores: { [replaced]: { type: 'region_edge', max_distance: 64, weight: 0.5 } },
		}
		const inForce = constraintsAndScoresInForce({ base: 'mod', packs })
		expect(inForce).toEqual({
			constraints: { ...MOD_BUILT_INS.constraints, ...packs.constraints },
			scores: { ...MOD_BUILT_INS.scores, ...packs.scores },
		})
		const valid = validateSettings({ ...DEFAULT_SETTINGS, constraintsAndScores: { base: 'mod', packs } }, registry).constraintsAndScores
		expect(valid.constraints.map(c => c.id)).toContain('pack:dry')
		expect(valid.constraints.map(c => c.id)).not.toContain(turnedOff)
		expect(valid.scores.find(s => s.id === replaced)?.weight).toBe(0.5)
	})
})

describe('settings in the URL', () => {
	test('the defaults add only the base to the URL', () => {
		expect(formatSettings(DEFAULT_SETTINGS)).toBe('cs_base=mod')
		expect(parseSettings('?seed=1&x=2&z=3&zoom=-4&cs_base=mod')).toEqual(DEFAULT_SETTINGS)
		expect(parseSettings('')).toEqual(DEFAULT_SETTINGS)
	})

	test('changed settings survive a round trip with either base, keeping only what differs', () => {
		const search = formatSettings(changed)
		expect(search).toMatch(/^cs_base=fixtures&biomes\.temperature_scale=0\.5&caves\.cheese_enabled=false&continents\.ocean_offset=-0\.4&region_size=256&coarse_spacing=64&minimum_site_score=0\.5&cs_packs=[\w-]+$/)
		expect(parseSettings(`?seed=5&${search}`)).toEqual(changed)
		const onMod: Settings = { ...changed, constraintsAndScores: { ...changed.constraintsAndScores, base: 'mod' } }
		expect(parseSettings(`?seed=5&${formatSettings(onMod)}`)).toEqual(onMod)
	})

	test('reads a URL from before layering as the fixture set it showed', () => {
		expect(parseSettings('?seed=1&x=2&z=3&zoom=-4').constraintsAndScores).toEqual({ base: 'fixtures', packs: { constraints: {}, scores: {} } })
		const replacement = { constraints: { 'pack:a': { type: 'ground_height', min: 1 } }, scores: { 'fixture:forest': { type: 'surface_biome', biomes: '#minecraft:is_forest', weight: 0.5 } } }
		const oldCs = new URLSearchParams(formatSettings({ ...DEFAULT_SETTINGS, constraintsAndScores: { base: 'mod', packs: replacement } })).get('cs_packs')
		const layered = parseSettings(`?seed=1&cs=${oldCs}`).constraintsAndScores
		expect(layered.base).toBe('fixtures')
		const inForce = constraintsAndScoresInForce(layered)
		const enabledOnly = (entries: Record<string, unknown>) => Object.fromEntries(Object.entries(entries).filter(([, json]) => (json as { enabled?: boolean }).enabled !== false))
		expect({ constraints: enabledOnly(inForce.constraints), scores: enabledOnly(inForce.scores) }).toEqual(replacement)
	})

	test('rejects unknown and malformed parameters', () => {
		expect(() => parseSettings('?colour=red')).toThrow('Unknown URL parameter colour')
		expect(() => parseSettings('?region_size=big')).toThrow('region_size must be a whole number, not "big"')
		expect(() => parseSettings('?caves.cheese_enabled=yes')).toThrow('caves.cheese_enabled must be true or false')
		expect(() => parseSettings('?biomes.temperature_scale=0.5x')).toThrow('biomes.temperature_scale must be a number')
		expect(() => parseSettings('?seed=1&cs=notdeflate')).toThrow('The cs URL parameter is not compressed Constraints and Scores')
		expect(() => parseSettings('?cs_packs=notdeflate')).toThrow('The cs_packs URL parameter is not compressed Constraints and Scores')
		expect(() => parseSettings('?cs_base=server')).toThrow('cs_base must be one of mod, fixtures, not "server"')
		expect(() => parseSettings('?seed=1&cs_base=mod&cs=abc')).toThrow('Unknown URL parameter cs')
	})

	test('keeps invalid values for the settings panel to report', () => {
		expect(parseSettings('?coarse_spacing=48').regionGrid.coarseSpacing).toBe(48)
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
		const grid = key({ ...DEFAULT_SETTINGS, regionGrid: { ...DEFAULT_SETTINGS.regionGrid, coarseSpacing: 16 } })
		const data = key({ ...DEFAULT_SETTINGS, constraintsAndScores: changed.constraintsAndScores })
		const base = key({ ...DEFAULT_SETTINGS, constraintsAndScores: { ...DEFAULT_SETTINGS.constraintsAndScores, base: 'fixtures' } })
		expect([grid.world, data.world, base.world]).toEqual([defaults.world, defaults.world, defaults.world])
		expect(new Set([defaults.search, grid.search, data.search, base.search]).size).toBe(4)
	})

	test('are the same for the same settings written in another order', () => {
		const { constraints, scores } = changed.constraintsAndScores.packs
		const reordered = Object.fromEntries(Object.entries(scores).reverse())
		expect(key({ ...changed, constraintsAndScores: { base: 'fixtures', packs: { scores: reordered, constraints } } })).toEqual(key(changed))
	})
})

describe('validateSettings', () => {
	test('accepts the defaults and the changed settings', () => {
		expect(validateSettings(DEFAULT_SETTINGS, registry).regionGrid).toEqual(DEFAULT_SETTINGS.regionGrid)
		expect(validateSettings(changed, registry).constraintsAndScores.scores.map(s => s.id)).toEqual(['pack:centre', 'fixture:flat_ground', 'fixture:forest', 'pack:forest', 'fixture:low_ground', 'fixture:near_ocean', 'fixture:region_edge'])
	})

	test('reports every invalid part at once', () => {
		const invalid: Settings = {
			tectonic: withTectonicSetting(DEFAULT_SETTINGS.tectonic, 'global_terrain.min_y', -60),
			regionGrid: { ...DEFAULT_SETTINGS.regionGrid, coarseSpacing: 48 },
			minimumSiteScore: NaN,
			constraintsAndScores: { base: 'mod', packs: { constraints: { 'x:a': { type: 'ground_height', min: 1.5 } }, scores: {} } },
		}
		expect(() => validateSettings(invalid, registry)).toThrow([
			'Tectonic\'s min_y must be a multiple of 16 from -2032 to 0, not -60',
			'Coarse spacing must be a power of two no more than the Region size, not 48',
			'The minimum Site Score must be a number',
			'Invalid Constraint x:a: Expected min to be an int',
		].join('\n'))
		try {
			validateSettings(invalid, registry)
		} catch (error) {
			expect((error as InvalidFields).errors.map(e => e.field)).toEqual(['global_terrain.min_y', 'regionGrid.coarseSpacing', 'minimumSiteScore', 'constraints:x:a'])
		}
	})

	test.each([
		['global_terrain.max_y', 240, 'max_y must be a multiple of 16 from 256 to 2032, not 240'],
		['global_terrain.max_y', 2048, 'max_y must be a multiple of 16 from 256 to 2032, not 2048'],
		['global_terrain.min_y', 16, 'min_y must be a multiple of 16 from -2032 to 0, not 16'],
		['global_terrain.vertical_scale', NaN, 'global_terrain.vertical_scale must be a number, not null'],
	])('rejects Tectonic setting %s = %s', (setting, value, message) => {
		expect(() => validateSettings({ ...DEFAULT_SETTINGS, tectonic: withTectonicSetting(DEFAULT_SETTINGS.tectonic, setting, value) }, registry)).toThrow(message)
	})

	test('accepts islands.enabled = false where Tectonic keeps islands anyway', () => {
		const tectonic = withTectonicSetting(withTectonicSetting(DEFAULT_SETTINGS.tectonic, 'islands.enabled', false), 'continents.ocean_offset', -0.4)
		expect(() => validateSettings({ ...DEFAULT_SETTINGS, tectonic }, registry)).not.toThrow()
	})
})

describe('editing pack entries', () => {
	const layered = DEFAULT_SETTINGS.constraintsAndScores
	const notOcean = 'caravanseed:not_ocean'

	test('an edited base entry is a pack entry replacing it, and taking it out resets it', () => {
		const disabled = withPackEntry(layered, 'constraints', notOcean, { type: 'surface_biome', not_in: '#minecraft:is_ocean', enabled: false })
		expect(constraintsAndScoresInForce(disabled).constraints[notOcean]).toMatchObject({ enabled: false })
		expect(withoutPackEntry(disabled, 'constraints', notOcean)).toEqual(layered)
	})

	test('a new entry lives only in the packs', () => {
		const added = withPackEntry(layered, 'scores', 'custom:region_edge_1', { type: 'region_edge', max_distance: 64, weight: 1 })
		expect(Object.keys(added.packs.scores)).toEqual(['custom:region_edge_1'])
		expect(Object.keys(withoutPackEntry(added, 'scores', 'custom:region_edge_1').packs.scores)).toEqual([])
	})
})
