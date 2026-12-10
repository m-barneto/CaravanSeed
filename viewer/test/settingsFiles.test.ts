import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, test } from 'vitest'
import type { ConstraintsAndScoresJson, LayeredConstraintsAndScores, Settings } from '../src/settings.js'
import { constraintsAndScoresInForce, DEFAULT_SETTINGS } from '../src/settings.js'
import type { TextFile } from '../src/settingsFiles.js'
import { CONSTRAINTS_AND_SCORES_BASES } from '../src/builtInConstraintsAndScores.js'
import { builtInChanges, datapackOverModBuiltIns, datapackPath, exportDatapack, exportServerConfig, exportTectonicJson, importDatapacks, importServerConfig, importTectonicJson, zipFiles } from '../src/settingsFiles.js'
import { withTectonicSetting } from '../src/tectonicSettings.js'

const FIXTURES = join(import.meta.dirname, '../../fixtures')

const importDatapack = (files: TextFile[]) => importDatapacks(files).constraintsAndScores

describe('importDatapacks', () => {
	test('reads every Constraint and Score of a picked pack folder into ID maps', () => {
		const data = importDatapack([
			{ path: 'my_pack/pack.mcmeta', text: '{}' },
			{ path: 'my_pack/data/caravanseed/caravanseed/constraint/not_ocean.json', text: '{"type": "surface_biome", "not_in": "#minecraft:is_ocean"}' },
			{ path: 'my_pack/data/other/caravanseed/constraint/height/above_sea.json', text: '{"type": "ground_height", "min": 1}' },
			{ path: 'my_pack/data/other/caravanseed/score/centre.json', text: '{"type": "region_edge", "max_distance": 64, "weight": 1}' },
			{ path: 'my_pack/data/other/worldgen/noise/ridge.json', text: '{}' },
			{ path: 'my_pack/data/other/caravanseed/score/readme.txt', text: 'not JSON' },
		])
		expect(data).toEqual({
			constraints: {
				'caravanseed:not_ocean': { type: 'surface_biome', not_in: '#minecraft:is_ocean' },
				'other:height/above_sea': { type: 'ground_height', min: 1 },
			},
			scores: { 'other:centre': { type: 'region_edge', max_distance: 64, weight: 1 } },
		})
	})

	test('also reads a picked data folder and Windows paths', () => {
		expect(importDatapack([{ path: 'data\\x\\caravanseed\\score\\a.json', text: '{"type": "region_edge", "max_distance": 64, "weight": 2}' }]).scores)
			.toEqual({ 'x:a': { type: 'region_edge', max_distance: 64, weight: 2 } })
	})

	test('names a file that is not JSON', () => {
		expect(() => importDatapack([{ path: 'p/data/x/caravanseed/constraint/a.json', text: '{' }])).toThrow('Couldn\'t parse p/data/x/caravanseed/constraint/a.json')
	})

	test('layers the packs of a picked folder in order of their folders, a later pack replacing an earlier one\'s entry', () => {
		const imported = importDatapacks([
			{ path: 'datapacks/b_pack/data/caravanseed/caravanseed/score/region_edge.json', text: '{"type": "region_edge", "max_distance": 64, "weight": 3}' },
			{ path: 'datapacks/a_pack/data/caravanseed/caravanseed/score/region_edge.json', text: '{"type": "region_edge", "max_distance": 64, "weight": 2}' },
			{ path: 'datapacks/a_pack/data/caravanseed/caravanseed/constraint/not_river.json', text: '{"enabled": false}' },
			{ path: 'datapacks/c_pack/data/caravanseed/caravanseed/constraint/not_river.json', text: '{"type": "surface_biome", "not_in": "minecraft:river"}' },
		])
		expect(imported.packRoots).toEqual(['datapacks/a_pack', 'datapacks/b_pack', 'datapacks/c_pack'])
		expect(imported.constraintsAndScores).toEqual({
			constraints: { 'caravanseed:not_river': { type: 'surface_biome', not_in: 'minecraft:river' } },
			scores: { 'caravanseed:region_edge': { type: 'region_edge', max_distance: 64, weight: 3 } },
		})
	})

	test('rejects a folder without Constraints or Scores', () => {
		expect(() => importDatapack([{ path: 'p/pack.mcmeta', text: '{}' }])).toThrow('holds no data/<namespace>/caravanseed/constraint or score JSON')
	})
})

describe('export then import', () => {
	const settings: Settings = {
		tectonic: withTectonicSetting(withTectonicSetting(DEFAULT_SETTINGS.tectonic, 'global_terrain.min_y', -128), 'caves.carvers_enabled', false),
		regionGrid: { size: 1024, coarseSpacing: 16 },
		minimumSiteScore: 0.5,
		constraintsAndScores: {
			base: 'mod',
			packs: {
				constraints: { 'pack:a/b': { type: 'ground_height', min: 1 }, 'caravanseed:not_river': { enabled: false } },
				scores: { 'pack:centre': { type: 'region_edge', max_distance: 64, weight: 0.75, enabled: false } },
			},
		},
	}
	const exportThenImport = (data: ConstraintsAndScoresJson) => {
		const unzipped = Object.entries(unzipSync(zipFiles(exportDatapack(data)))).map(([path, bytes]) => ({ path, text: strFromU8(bytes) }))
		return importDatapack(unzipped)
	}
	const enabledInForce = (layered: LayeredConstraintsAndScores) => {
		const inForce = constraintsAndScoresInForce(layered)
		const enabled = (entries: Record<string, unknown>) => Object.fromEntries(Object.entries(entries).filter(([, json]) => (json as { enabled?: boolean }).enabled !== false))
		return { constraints: enabled(inForce.constraints), scores: enabled(inForce.scores) }
	}

	test('gives the same settings', () => {
		const imported: Settings = {
			tectonic: importTectonicJson(exportTectonicJson(settings.tectonic)),
			...importServerConfig(exportServerConfig(settings)),
			constraintsAndScores: { base: 'mod', packs: exportThenImport(datapackOverModBuiltIns(settings.constraintsAndScores)) },
		}
		expect(imported).toEqual(settings)
	})

	test('names an entry without a namespace in minecraft', () => {
		expect(exportThenImport({ constraints: { not_river: { type: 'surface_biome', not_in: '#minecraft:is_river' } }, scores: {} }).constraints)
			.toEqual({ 'minecraft:not_river': { type: 'surface_biome', not_in: '#minecraft:is_river' } })
	})

	test('holds only what differs from the mod\'s built-ins', () => {
		const { constraints, scores } = CONSTRAINTS_AND_SCORES_BASES.mod
		const [unchanged] = Object.keys(constraints)
		const [changed] = Object.keys(scores)
		const packs = { constraints: { [unchanged]: constraints[unchanged] }, scores: { [changed]: { ...scores[changed] as object, weight: 7 } } }
		expect(datapackOverModBuiltIns({ base: 'mod', packs })).toEqual({ constraints: {}, scores: packs.scores })
	})

	test('from the fixture set, puts the same Constraints and Scores in force over the mod\'s built-ins', () => {
		const fixtures: LayeredConstraintsAndScores = { base: 'fixtures', packs: { constraints: {}, scores: { 'fixture:forest': { enabled: false } } } }
		const pack = exportThenImport(datapackOverModBuiltIns(fixtures))
		expect(pack.constraints['caravanseed:not_ocean']).toEqual({ enabled: false })
		expect(enabledInForce({ base: 'mod', packs: pack })).toEqual(enabledInForce(fixtures))
	})

	test('saving to built-ins writes the entries that changed and deletes the ones taken out', () => {
		const { constraints, scores } = CONSTRAINTS_AND_SCORES_BASES.mod
		const [removed] = Object.keys(scores)
		const notOcean = { type: 'surface_biome', not_in: '#minecraft:is_ocean' }
		const { [removed]: _, ...kept } = scores
		const { files, deleted } = builtInChanges({ constraints: { ...constraints, 'test:not_ocean': notOcean }, scores: kept })
		expect(Object.fromEntries(files.map(f => [f.path, JSON.parse(f.text)]))).toEqual({ 'data/test/caravanseed/constraint/not_ocean.json': notOcean })
		expect(deleted).toEqual([datapackPath('scores', removed)])
	})

	test('writes the server config values and a 1.21.1 pack.mcmeta', () => {
		expect(exportServerConfig(settings)).toBe('region_size = 1024\ncoarse_spacing = 16\nminimum_site_score = 0.5\n')
		expect(exportServerConfig({ ...settings, minimumSiteScore: 2 })).toContain('minimum_site_score = 2.0\n')
		expect(JSON.parse(exportDatapack(settings.constraintsAndScores.packs)[0].text)).toEqual({ pack: { pack_format: 48, description: 'CaravanSeed Constraints and Scores' } })
	})
})

describe('importing files the game wrote', () => {
	test('reads tectonic.json with its comments', () => {
		const config = importTectonicJson(readFileSync(join(FIXTURES, 'tectonic-variant/tectonic.json'), 'utf8'))
		expect(config.biomes.temperature_scale).toBe(0.5)
		expect(config.continents.ocean_offset).toBe(-0.4)
	})

	test('fills in missing Tectonic settings and rejects unknown or mistyped ones', () => {
		expect(importTectonicJson('{"biomes": {"temperature_scale": 0.3}}')).toEqual(withTectonicSetting(DEFAULT_SETTINGS.tectonic, 'biomes.temperature_scale', 0.3))
		expect(() => importTectonicJson('{"biomes": {"heat": 1}}')).toThrow('Unknown Tectonic setting biomes.heat')
		expect(() => importTectonicJson('{"caves": {"cheese_enabled": 1}}')).toThrow('Tectonic setting caves.cheese_enabled must be a boolean, not 1')
	})

	test('reads caravanseed-server.toml as NeoForge writes it', () => {
		const toml = '#Width of a Region in blocks; a power of two.\nregion_size = 256\n\n#Width of the coarse cells.\ncoarse_spacing = 8\n'
		expect(importServerConfig(toml)).toEqual({ regionGrid: { size: 256, coarseSpacing: 8 }, minimumSiteScore: 0 })
		expect(importServerConfig('minimum_site_score = 1.5').minimumSiteScore).toBe(1.5)
		expect(() => importServerConfig('region_size = 25.6')).toThrow('region_size must be a whole number, not 25.6')
		expect(() => importServerConfig('region_size = "big"')).toThrow('can\'t read "region_size = "big""')
		expect(() => importServerConfig('spacing = 4')).toThrow('unknown value spacing')
	})
})
