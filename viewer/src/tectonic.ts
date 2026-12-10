import { DensityFunction, Identifier, NormalNoise, RandomState, WorldgenRegistries } from './deepslate/index.js'
import type { FastNoiseConfig } from './lithostitched.js'
import { registerFastNoise } from './lithostitched.js'
import type { TectonicConfig } from './tectonicSettings.js'
import type { DatapackFile } from './world.js'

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

// Mirrors Tectonic's ConfigState.test.
function testConfig(config: TectonicConfig, key: 'disable_islands' | 'ultrasmooth' | 'improved_jungle_pillars'): boolean {
	switch (key) {
		case 'disable_islands': return !config.islands.enabled && (config.continents.ocean_offset as number) < -0.49
		case 'ultrasmooth': return config.global_terrain.ultrasmooth as boolean
		case 'improved_jungle_pillars': return config.experimental.improved_jungle_pillars
	}
}

const OVERLAY_CONDITIONS: Record<string, Parameters<typeof testConfig>[1]> = {
	'overlay.ultrasmooth': 'ultrasmooth',
	'overlay.experimental.jungle_pillars': 'improved_jungle_pillars',
}

export function withTectonicOverlays(datapacks: DatapackFile[], config: TectonicConfig): DatapackFile[] {
	const overlays = datapacks.filter(f => !f.path.startsWith('data/')).flatMap(({ path, json }) => {
		const directory = path.substring(0, path.indexOf('/'))
		const condition = OVERLAY_CONDITIONS[directory]
		if (condition === undefined) throw new Error(`Unknown datapack overlay ${directory}`)
		return testConfig(config, condition) ? [{ path: path.substring(directory.length + 1), json }] : []
	})
	return [...datapacks.filter(f => f.path.startsWith('data/')), ...overlays]
}

// Like Tectonic's remove_islands worldgen modifier, which Lithostitched applies by wrapping the function.
export function withTectonicModifiers(id: string, json: unknown, config: TectonicConfig): unknown {
	return id === 'tectonic:noise/raw_continents' && testConfig(config, 'disable_islands')
		? { type: 'minecraft:max', argument1: json, argument2: -0.49 }
		: json
}

class SmootherScaledNoise extends DensityFunction {
	constructor(
		private readonly noise: DensityFunction.Noise,
		private readonly shiftX: DensityFunction,
		private readonly shiftZ: DensityFunction,
		private readonly state: NoiseState,
	) {
		super()
	}
	public compute(context: DensityFunction.Context) {
		const x = (context.x + this.shiftX.compute(context)) * this.state.scale
		const z = (context.z + this.shiftZ.compute(context)) * this.state.scale
		return (this.noise.noise?.sample(x, 0, z) ?? 0) * this.state.multiplier + this.state.offset
	}
	public minValue() {
		return -this.maxValue()
	}
	public maxValue() {
		return this.noise.maxValue()
	}
	public mapAll(visitor: DensityFunction.Visitor): DensityFunction {
		return visitor.map(new SmootherScaledNoise(this.noise.mapAll(visitor) as DensityFunction.Noise, this.shiftX.mapAll(visitor), this.shiftZ.mapAll(visitor), this.state))
	}
}

let smootherScaledNoiseCount = 0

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
export function translateDensityFunction(json: unknown, config: TectonicConfig, fastNoiseConfigs: Map<string, FastNoiseConfig>): unknown {
	if (Array.isArray(json)) {
		return json.map(e => translateDensityFunction(e, config, fastNoiseConfigs))
	}
	if (typeof json !== 'object' || json === null) {
		return json
	}
	const obj = Object.fromEntries(Object.entries(json).map(([k, v]) => [k, translateDensityFunction(v, config, fastNoiseConfigs)])) as Record<string, any>
	switch (obj.type) {
		case 'tectonic:config_constant':
			return getValue(config, obj.key)
		case 'tectonic:config_clamp':
			return { type: 'minecraft:min', argument1: { type: 'minecraft:max', argument1: obj.input, argument2: obj.min }, argument2: obj.max }
		case 'tectonic:config_noise': {
			const state = getNoiseState(config, obj.key)
			if (state.smootherScaling) {
				const noise = DensityFunction.fromJson({ type: 'minecraft:noise', noise: obj.noise, xz_scale: 1, y_scale: 0 }) as DensityFunction.Noise
				const id = Identifier.parse(`caravanseed:tectonic_smoother_scaled_noise/${smootherScaledNoiseCount++}`)
				WorldgenRegistries.DENSITY_FUNCTION.register(id, new SmootherScaledNoise(noise, DensityFunction.fromJson(obj.shift_x), DensityFunction.fromJson(obj.shift_z), state))
				return id.toString()
			}
			const noise = { type: 'minecraft:shifted_noise', noise: obj.noise, xz_scale: state.scale, y_scale: 0, shift_x: obj.shift_x, shift_y: 0, shift_z: obj.shift_z }
			return { type: 'minecraft:add', argument1: { type: 'minecraft:mul', argument1: noise, argument2: state.multiplier }, argument2: state.offset }
		}
		case 'tectonic:invert': {
			const id = Identifier.parse(`caravanseed:tectonic_invert/${invertCount++}`)
			WorldgenRegistries.DENSITY_FUNCTION.register(id, new Invert(DensityFunction.fromJson(obj.argument)))
			return id.toString()
		}
		case 'lithostitched:fast_noise':
			return registerFastNoise(obj, fastNoiseConfigs)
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
