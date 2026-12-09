import { DensityFunction, Identifier, NormalNoise, RandomState, WorldgenRegistries } from './deepslate/index.js'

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

export function parseTectonicConfig(text: string): TectonicConfig {
	return JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''))
}

type NoiseState = { scale: number, multiplier: number, offset: number, smootherScaling: boolean }

const bit = (b: unknown) => b ? 1 : 0

// Mirrors Tectonic's ConfigState.getValue: an unknown key is 0.
export function getValue(config: TectonicConfig, key: string): number {
	const { global_terrain: g, continents: c, oceans: o, caves } = config
	switch (key) {
		case 'vertical_scale': return g.vertical_scale as number
		case 'elevation_boost': return g.elevation_boost as number
		case 'min_y': return g.min_y as number
		case 'max_y': return g.max_y as number
		case 'lava_tunnels': return bit(g.lava_tunnels)
		case 'ocean_offset': return c.ocean_offset as number
		case 'alternate_erosion_scale': return (c.erosion_scale as number) * 4
		case 'underground_rivers': return c.underground_rivers ? -1 : 0
		case 'flat_terrain_skew': return c.flat_terrain_skew as number
		case 'rolling_hills': return bit(c.rolling_hills)
		case 'jungle_pillars': return bit(c.jungle_pillars)
		case 'ocean_depth': return o.ocean_depth as number
		case 'deep_ocean_depth': return o.deep_ocean_depth as number
		case 'depth_cutoff_start': return caves.depth_cutoff_start as number
		case 'depth_cutoff_size': return caves.depth_cutoff_size as number
		case 'cheese_enabled': return bit(caves.cheese_enabled)
		case 'cheese_additive': return caves.cheese_additive as number
		case 'noodle_enabled': return bit(caves.noodle_enabled)
		case 'noodle_additive': return caves.noodle_additive as number
		default: return 0
	}
}

// Mirrors Tectonic's ConfigState.getNoiseState, including continents following the erosion flag.
export function getNoiseState(config: TectonicConfig, key: string): NoiseState {
	const { continents: c, islands: i, biomes: b, experimental: e } = config
	switch (key) {
		case 'continents': return { scale: c.continents_scale as number, multiplier: 1, offset: 0, smootherScaling: e.alternate_erosion_scaling }
		case 'island': return { scale: i.noise_scale as number, multiplier: i.noise_multiplier as number, offset: i.noise_offset as number, smootherScaling: false }
		case 'erosion': return { scale: c.erosion_scale as number, multiplier: 1, offset: 0, smootherScaling: e.alternate_erosion_scaling }
		case 'ridge': return { scale: c.ridge_scale as number, multiplier: 1, offset: 0, smootherScaling: false }
		case 'temperature': return { scale: b.temperature_scale, multiplier: b.temperature_multiplier, offset: b.temperature_offset, smootherScaling: false }
		case 'vegetation': return { scale: b.vegetation_scale, multiplier: b.vegetation_multiplier, offset: b.vegetation_offset, smootherScaling: false }
		default: throw new Error(`Unknown noise state option ${key}`)
	}
}

// Tectonic's invert density function.
class Invert extends DensityFunction {
	constructor(public readonly input: DensityFunction) {
		super()
	}
	public compute(context: DensityFunction.Context) {
		return 1 / this.input.compute(context)
	}
	public minValue() {
		return -Infinity
	}
	public maxValue() {
		return Infinity
	}
	public mapAll(visitor: DensityFunction.Visitor): DensityFunction {
		return visitor.map(new Invert(this.input.mapAll(visitor)))
	}
}

let invertCount = 0

// Rewrites Tectonic's density function JSON into vanilla types, with the config's values filled in.
export function translateDensityFunction(json: unknown, config: TectonicConfig): unknown {
	if (Array.isArray(json)) {
		return json.map(e => translateDensityFunction(e, config))
	}
	if (typeof json !== 'object' || json === null) {
		return json
	}
	const obj = Object.fromEntries(Object.entries(json).map(([k, v]) => [k, translateDensityFunction(v, config)])) as Record<string, any>
	switch (obj.type) {
		case 'tectonic:config_constant':
			return getValue(config, obj.key)
		case 'tectonic:config_clamp':
			return { type: 'minecraft:min', argument1: { type: 'minecraft:max', argument1: obj.input, argument2: obj.min }, argument2: obj.max }
		case 'tectonic:config_noise': {
			const state = getNoiseState(config, obj.key)
			if (state.smootherScaling) {
				throw new Error('Tectonic\'s alternate erosion scaling is not supported')
			}
			const noise = { type: 'minecraft:shifted_noise', noise: obj.noise, xz_scale: state.scale, y_scale: 0, shift_x: obj.shift_x, shift_y: 0, shift_z: obj.shift_z }
			return { type: 'minecraft:add', argument1: { type: 'minecraft:mul', argument1: noise, argument2: state.multiplier }, argument2: state.offset }
		}
		case 'tectonic:invert': {
			const id = Identifier.parse(`caravanseed:tectonic_invert/${invertCount++}`)
			WorldgenRegistries.DENSITY_FUNCTION.register(id, new Invert(DensityFunction.fromJson(obj.argument)))
			return id.toString()
		}
		default:
			return obj
	}
}

// Seeds the tectonic:parameter/X noises as minecraft:X, like Tectonic's NoisesMixin.
export class TectonicRandomState extends RandomState {
	public getOrCreateNoise(id: Identifier) {
		if (id.namespace === 'tectonic' && id.path.startsWith('parameter/')) {
			const seededAs = Identifier.create(id.path.substring('parameter/'.length))
			return new NormalNoise(this.random.fromHashOf(seededAs.toString()), WorldgenRegistries.NOISE.getOrThrow(id))
		}
		return super.getOrCreateNoise(id)
	}
}
