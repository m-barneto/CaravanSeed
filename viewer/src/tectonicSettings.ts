import { InvalidFields } from './invalidFields.js'
import type { SliderScale } from './controls.js'
import defaultTectonicConfigText from '../../fixtures/tectonic-default/tectonic.json?raw'

// Tectonic's config file, as tectonic.json holds it (JSON with // comments).
export type TectonicConfig = {
	biomes: Record<string, number>
	caves: Record<string, number | boolean>
	continents: Record<string, number | boolean>
	experimental: Record<string, boolean>
	general: Record<string, number | boolean>
	global_terrain: Record<string, number | boolean>
	islands: Record<string, number | boolean>
	minor_version: number
	oceans: Record<string, number | boolean>
}

type Leaf = number | boolean

export function parseTectonicConfig(text: string): TectonicConfig {
	return JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''))
}

export const DEFAULT_TECTONIC_CONFIG = parseTectonicConfig(defaultTectonicConfigText)

// The keys Tectonic reads into the terrain and climate the viewer computes, as section.key.
export const EDITABLE_TECTONIC_SETTINGS = [
	'global_terrain.vertical_scale', 'global_terrain.elevation_boost', 'global_terrain.min_y', 'global_terrain.max_y', 'global_terrain.lava_tunnels', 'global_terrain.ultrasmooth',
	'continents.ocean_offset', 'continents.continents_scale', 'continents.erosion_scale', 'continents.ridge_scale', 'continents.flat_terrain_skew',
	'continents.underground_rivers', 'continents.rolling_hills', 'continents.jungle_pillars',
	'oceans.ocean_depth', 'oceans.deep_ocean_depth',
	'caves.depth_cutoff_start', 'caves.depth_cutoff_size', 'caves.cheese_enabled', 'caves.cheese_additive', 'caves.noodle_enabled', 'caves.noodle_additive',
	'islands.enabled', 'islands.noise_scale', 'islands.noise_multiplier', 'islands.noise_offset',
	'biomes.temperature_scale', 'biomes.temperature_multiplier', 'biomes.temperature_offset',
	'biomes.vegetation_scale', 'biomes.vegetation_multiplier', 'biomes.vegetation_offset',
	'experimental.alternate_erosion_scaling', 'experimental.improved_jungle_pillars',
]

// The slider each editable number shows; its number box takes values beyond it.
export const TECTONIC_SLIDERS: Record<string, SliderScale> = {
	'global_terrain.vertical_scale': { min: 0.25, max: 4, step: 0.025 },
	'global_terrain.elevation_boost': { min: 0, max: 2, step: 0.05 },
	'global_terrain.min_y': { min: -2032, max: 0, step: 16 },
	'global_terrain.max_y': { min: 256, max: 2032, step: 16 },
	'continents.ocean_offset': { min: -1.5, max: 0.5, step: 0.01 },
	'continents.continents_scale': { min: 0.01, max: 1, step: 0.01 },
	'continents.erosion_scale': { min: 0.01, max: 1, step: 0.01 },
	'continents.ridge_scale': { min: 0.01, max: 1, step: 0.01 },
	'continents.flat_terrain_skew': { min: -1, max: 1, step: 0.01 },
	'oceans.ocean_depth': { min: -1, max: 0, step: 0.01 },
	'oceans.deep_ocean_depth': { min: -1, max: 0, step: 0.01 },
	'caves.depth_cutoff_start': { min: 0, max: 1, step: 0.01 },
	'caves.depth_cutoff_size': { min: 0, max: 1, step: 0.01 },
	'caves.cheese_additive': { min: -1, max: 1, step: 0.01 },
	'caves.noodle_additive': { min: -0.5, max: 0.5, step: 0.005 },
	'islands.noise_scale': { min: 0.01, max: 1, step: 0.01 },
	'islands.noise_multiplier': { min: 0, max: 4, step: 0.05 },
	'islands.noise_offset': { min: -1, max: 1, step: 0.01 },
	'biomes.temperature_scale': { min: 0.01, max: 1, step: 0.01 },
	'biomes.temperature_multiplier': { min: 0, max: 4, step: 0.05 },
	'biomes.temperature_offset': { min: -1, max: 1, step: 0.01 },
	'biomes.vegetation_scale': { min: 0.01, max: 1, step: 0.01 },
	'biomes.vegetation_multiplier': { min: 0, max: 4, step: 0.05 },
	'biomes.vegetation_offset': { min: -1, max: 1, step: 0.01 },
}

// The // comment above each key of tectonic.json, as section.key.
export function tectonicComments(text: string): Record<string, string> {
	const comments: Record<string, string> = {}
	let section = ''
	let comment = ''
	for (const line of text.split('\n')) {
		const trimmed = line.trim()
		const key = trimmed.match(/^"([^"]+)":\s*(\{)?/)
		if (trimmed.startsWith('//')) {
			comment = trimmed.substring(2).trim()
		} else if (key?.[2]) {
			section = key[1]
		} else if (key) {
			if (comment !== '') comments[`${section}.${key[1]}`] = comment
			comment = ''
		}
	}
	return comments
}

export const TECTONIC_COMMENTS = tectonicComments(defaultTectonicConfigText)

// Every key of the default config, as section.key, or key for a top-level one.
export const TECTONIC_SETTINGS: string[] = Object.entries(DEFAULT_TECTONIC_CONFIG).flatMap(([key, value]) =>
	typeof value === 'object' ? Object.keys(value).map(inner => `${key}.${inner}`) : [key])

export function tectonicSetting(config: TectonicConfig, setting: string): Leaf {
	const [section, key] = setting.split('.')
	const root = config as unknown as Record<string, Record<string, Leaf> | Leaf>
	return key === undefined ? root[section] as Leaf : (root[section] as Record<string, Leaf>)[key]
}

export function withTectonicSetting(config: TectonicConfig, setting: string, value: Leaf): TectonicConfig {
	const [section, key] = setting.split('.')
	const root = config as unknown as Record<string, Record<string, Leaf> | Leaf>
	const changed = key === undefined ? { ...root, [section]: value } : { ...root, [section]: { ...root[section] as Record<string, Leaf>, [key]: value } }
	return changed as unknown as TectonicConfig
}

// Fills in missing keys from the defaults, like Tectonic, and rejects keys it doesn't know or values of the wrong type.
export function completeTectonicConfig(json: unknown): TectonicConfig {
	if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('Expected tectonic.json to be an object')
	let config = DEFAULT_TECTONIC_CONFIG
	for (const [key, value] of Object.entries(json)) {
		const settings = typeof value === 'object' && value !== null && !Array.isArray(value)
			? Object.entries(value).map(([inner, innerValue]) => [`${key}.${inner}`, innerValue] as const)
			: [[key, value] as const]
		for (const [setting, settingValue] of settings) {
			if (!TECTONIC_SETTINGS.includes(setting)) throw new Error(`Unknown Tectonic setting ${setting}`)
			const expected = typeof tectonicSetting(DEFAULT_TECTONIC_CONFIG, setting)
			if (typeof settingValue !== expected) throw new Error(`Tectonic setting ${setting} must be a ${expected}, not ${JSON.stringify(settingValue)}`)
			config = withTectonicSetting(config, setting, settingValue as Leaf)
		}
	}
	return config
}

const MIN_BUILD_Y = -2032
const MAX_BUILD_Y = 2032

// Throws on the first value Tectonic or Minecraft would reject, or that the viewer can't reproduce.
export function validateTectonicConfig(config: TectonicConfig) {
	for (const setting of TECTONIC_SETTINGS) {
		const value = tectonicSetting(config, setting)
		const expected = typeof tectonicSetting(DEFAULT_TECTONIC_CONFIG, setting)
		if (typeof value !== expected || (typeof value === 'number' && !Number.isFinite(value))) {
			throw invalid(setting, `Tectonic setting ${setting} must be a ${expected}, not ${JSON.stringify(value)}`)
		}
	}
	const { min_y: minY, max_y: maxY } = config.global_terrain as { min_y: number, max_y: number }
	if (!Number.isInteger(minY) || minY % 16 !== 0 || minY > 0 || minY < MIN_BUILD_Y) {
		throw invalid('global_terrain.min_y', `Tectonic's min_y must be a multiple of 16 from ${MIN_BUILD_Y} to 0, not ${minY}`)
	}
	if (!Number.isInteger(maxY) || maxY % 16 !== 0 || maxY < 256 || maxY > MAX_BUILD_Y) {
		throw invalid('global_terrain.max_y', `Tectonic's max_y must be a multiple of 16 from 256 to ${MAX_BUILD_Y}, not ${maxY}`)
	}
	if (config.general.mod_enabled === false) throw invalid(null, 'The viewer can\'t show Tectonic\'s terrain with general.mod_enabled = false')
	if (config.global_terrain.ultrasmooth === true && config.minor_version < 1) {
		throw invalid('global_terrain.ultrasmooth', 'The viewer can\'t show Tectonic\'s terrain with global_terrain.ultrasmooth = true while minor_version is below 1')
	}
}

function invalid(setting: string | null, message: string) {
	return new InvalidFields([{ field: setting, message }])
}
