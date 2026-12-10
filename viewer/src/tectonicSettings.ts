import defaultTectonicConfigText from '../../fixtures/tectonic-default/tectonic.json?raw'

// Tectonic's config file, as tectonic.json holds it (JSON with // comments).
export type TectonicConfig = {
	biomes: Record<string, number>
	caves: Record<string, number | boolean>
	continents: Record<string, number | boolean>
	experimental: Record<string, boolean>
	global_terrain: Record<string, number | boolean>
	islands: Record<string, number | boolean>
	oceans: Record<string, number | boolean>
}

type Leaf = number | boolean

export function parseTectonicConfig(text: string): TectonicConfig {
	return JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''))
}

export const DEFAULT_TECTONIC_CONFIG = parseTectonicConfig(defaultTectonicConfigText)

// The keys Tectonic reads into the terrain and climate the viewer computes, as section.key.
export const EDITABLE_TECTONIC_SETTINGS = [
	'global_terrain.vertical_scale', 'global_terrain.elevation_boost', 'global_terrain.min_y', 'global_terrain.max_y', 'global_terrain.lava_tunnels',
	'continents.ocean_offset', 'continents.continents_scale', 'continents.erosion_scale', 'continents.ridge_scale', 'continents.flat_terrain_skew',
	'continents.underground_rivers', 'continents.rolling_hills', 'continents.jungle_pillars',
	'oceans.ocean_depth', 'oceans.deep_ocean_depth',
	'caves.depth_cutoff_start', 'caves.depth_cutoff_size', 'caves.cheese_enabled', 'caves.cheese_additive', 'caves.noodle_enabled', 'caves.noodle_additive',
	'islands.noise_scale', 'islands.noise_multiplier', 'islands.noise_offset',
	'biomes.temperature_scale', 'biomes.temperature_multiplier', 'biomes.temperature_offset',
	'biomes.vegetation_scale', 'biomes.vegetation_multiplier', 'biomes.vegetation_offset',
]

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
			throw new Error(`Tectonic setting ${setting} must be a ${expected}, not ${JSON.stringify(value)}`)
		}
	}
	const { min_y: minY, max_y: maxY } = config.global_terrain as { min_y: number, max_y: number }
	if (!Number.isInteger(minY) || minY % 16 !== 0 || minY > 0 || minY < MIN_BUILD_Y) {
		throw new Error(`Tectonic's min_y must be a multiple of 16 from ${MIN_BUILD_Y} to 0, not ${minY}`)
	}
	if (!Number.isInteger(maxY) || maxY % 16 !== 0 || maxY < 256 || maxY > MAX_BUILD_Y) {
		throw new Error(`Tectonic's max_y must be a multiple of 16 from 256 to ${MAX_BUILD_Y}, not ${maxY}`)
	}
	const unsupported = [
		['general.mod_enabled', false],
		['global_terrain.ultrasmooth', true],
		['experimental.alternate_erosion_scaling', true],
		['experimental.improved_jungle_pillars', true],
	] as const
	for (const [setting, value] of unsupported) {
		if (tectonicSetting(config, setting) === value) throw new Error(`The viewer can't show Tectonic's terrain with ${setting} = ${value}`)
	}
	if (config.islands.enabled === false && (config.continents.ocean_offset as number) < -0.49) {
		throw new Error('The viewer can\'t show Tectonic\'s terrain with islands.enabled = false while continents.ocean_offset is below -0.49')
	}
}
