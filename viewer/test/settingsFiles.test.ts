import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, test } from 'vitest'
import type { Settings } from '../src/settings.js'
import { DEFAULT_SETTINGS } from '../src/settings.js'
import { exportDatapack, exportServerConfig, exportTectonicJson, importDatapack, importServerConfig, importTectonicJson, zipFiles } from '../src/settingsFiles.js'
import { withTectonicSetting } from '../src/tectonicSettings.js'

const FIXTURES = join(import.meta.dirname, '../../fixtures')

describe('importDatapack', () => {
	test('reads every Constraint and Score of a picked pack folder into ID maps', () => {
		const data = importDatapack([
			{ path: 'my_pack/pack.mcmeta', text: '{}' },
			{ path: 'my_pack/data/caravanseed/caravanseed/constraint/not_ocean.json', text: '{"type": "surface_biome", "not_in": "#minecraft:is_ocean"}' },
			{ path: 'my_pack/data/other/caravanseed/constraint/height/above_sea.json', text: '{"type": "ground_height", "min": 1}' },
			{ path: 'my_pack/data/other/caravanseed/score/centre.json', text: '{"type": "region_centre", "weight": 1}' },
			{ path: 'my_pack/data/other/worldgen/noise/ridge.json', text: '{}' },
			{ path: 'my_pack/data/other/caravanseed/score/readme.txt', text: 'not JSON' },
		])
		expect(data).toEqual({
			constraints: {
				'caravanseed:not_ocean': { type: 'surface_biome', not_in: '#minecraft:is_ocean' },
				'other:height/above_sea': { type: 'ground_height', min: 1 },
			},
			scores: { 'other:centre': { type: 'region_centre', weight: 1 } },
		})
	})

	test('also reads a picked data folder and Windows paths', () => {
		expect(importDatapack([{ path: 'data\\x\\caravanseed\\score\\a.json', text: '{"type": "region_centre", "weight": 2}' }]).scores)
			.toEqual({ 'x:a': { type: 'region_centre', weight: 2 } })
	})

	test('names a file that is not JSON', () => {
		expect(() => importDatapack([{ path: 'p/data/x/caravanseed/constraint/a.json', text: '{' }])).toThrow('Couldn\'t parse p/data/x/caravanseed/constraint/a.json')
	})

	test('rejects a folder without Constraints or Scores', () => {
		expect(() => importDatapack([{ path: 'p/pack.mcmeta', text: '{}' }])).toThrow('holds no data/<namespace>/caravanseed/constraint or score JSON')
	})
})

describe('export then import', () => {
	const settings: Settings = {
		tectonic: withTectonicSetting(withTectonicSetting(DEFAULT_SETTINGS.tectonic, 'global_terrain.min_y', -128), 'caves.carvers_enabled', false),
		regionGrid: { size: 1024, fineSpacing: 2, margin: 100, coarseSpacing: 16, refinedCells: 7 },
		constraintsAndScores: {
			constraints: { 'pack:a/b': { type: 'ground_height', min: 1 }, 'not_river': { type: 'surface_biome', not_in: '#minecraft:is_river' } },
			scores: { 'pack:centre': { type: 'region_centre', weight: 0.75, enabled: false } },
		},
	}

	test('gives the same settings', () => {
		const files = exportDatapack(settings.constraintsAndScores)
		const unzipped = Object.entries(unzipSync(zipFiles(files))).map(([path, bytes]) => ({ path, text: strFromU8(bytes) }))
		const imported: Settings = {
			tectonic: importTectonicJson(exportTectonicJson(settings.tectonic)),
			regionGrid: importServerConfig(exportServerConfig(settings.regionGrid)),
			constraintsAndScores: importDatapack(unzipped),
		}
		expect(imported).toEqual({
			...settings,
			constraintsAndScores: { ...settings.constraintsAndScores, constraints: { 'pack:a/b': { type: 'ground_height', min: 1 }, 'minecraft:not_river': { type: 'surface_biome', not_in: '#minecraft:is_river' } } },
		})
	})

	test('writes the server config values and a 1.21.1 pack.mcmeta', () => {
		expect(exportServerConfig(settings.regionGrid)).toBe('region_size = 1024\nfine_spacing = 2\nregion_margin = 100\ncoarse_spacing = 16\nrefined_cells = 7\n')
		expect(JSON.parse(exportDatapack(settings.constraintsAndScores)[0].text)).toEqual({ pack: { pack_format: 48, description: 'CaravanSeed Constraints and Scores' } })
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
		const toml = '#Width of a Region in blocks; a power of two.\nregion_size = 256\n\n#Blocks between the full Surveys.\nfine_spacing = 8\n'
		expect(importServerConfig(toml)).toEqual({ ...DEFAULT_SETTINGS.regionGrid, size: 256, fineSpacing: 8 })
		expect(() => importServerConfig('region_size = "big"')).toThrow('can\'t read "region_size = "big""')
		expect(() => importServerConfig('spacing = 4')).toThrow('unknown value spacing')
	})
})
