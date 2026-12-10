import { DensityFunction, FixedBiomeSource, Identifier, NoiseChunkGenerator, NoiseGeneratorSettings, NoiseParameters, WorldgenRegistries } from './deepslate/index.js'
import { getValue, TectonicRandomState, translateDensityFunction } from './tectonic.js'
import type { TectonicConfig } from './tectonicSettings.js'

// A JSON file of a datapack, at its path in the pack, e.g. data/minecraft/worldgen/noise/ridge.json.
export type DatapackFile = { path: string, json: unknown }

// Temperature, humidity, continentalness, erosion, depth and weirdness, quantized like Minecraft.
export type Climate = [number, number, number, number, number, number]

export type BiomeTableEntry = {
	biome: string
	temperature: [number, number]
	humidity: [number, number]
	continentalness: [number, number]
	erosion: [number, number]
	depth: [number, number]
	weirdness: [number, number]
	offset: number
}

export type BiomeReading = { biome: string, biomeTie: boolean }

export type World = {
	seaLevel: number
	minY: number
	// The lowest Y above the solid ground, like getBaseHeight with OCEAN_FLOOR_WG.
	ground(x: number, z: number): number
	// The climate at the quart position of a block.
	climate(x: number, y: number, z: number): Climate
	// On a Biome Tie, biome is one of the tied biomes, not necessarily the one Minecraft picks.
	biomeAt(x: number, y: number, z: number): BiomeReading
}

const WORLDGEN_FILE = /^data\/([^/]+)\/worldgen\/(density_function|noise|noise_settings)\/(.+)\.json$/

// Loads the overworld from datapacks, later packs overriding earlier ones, under Tectonic's config.
export function createWorld(datapacks: DatapackFile[], config: TectonicConfig, seed: bigint, biomeTable: BiomeTableEntry[]): World {
	WorldgenRegistries.DENSITY_FUNCTION.clear()
	WorldgenRegistries.NOISE.clear()
	let overworld: unknown
	for (const { path, json } of datapacks) {
		const match = path.match(WORLDGEN_FILE)
		if (!match) continue
		const [, namespace, kind, name] = match
		const id = new Identifier(namespace, name)
		if (kind === 'density_function') {
			WorldgenRegistries.DENSITY_FUNCTION.register(id, DensityFunction.fromJson(translateDensityFunction(json, config)))
		} else if (kind === 'noise') {
			WorldgenRegistries.NOISE.register(id, NoiseParameters.fromJson(json))
		} else if (id.toString() === 'minecraft:overworld') {
			overworld = json
		}
	}
	const settings = NoiseGeneratorSettings.fromJson(withHeightLimits(overworld as NoiseSettingsJson, config))
	const randomState = new TectonicRandomState(settings, seed)
	const generator = new NoiseChunkGenerator(new FixedBiomeSource(Identifier.create('plains')), settings)
	const climate = (x: number, y: number, z: number) => {
		const t = randomState.sampler.sample(x >> 2, y >> 2, z >> 2)
		return [t.temperature, t.humidity, t.continentalness, t.erosion, t.depth, t.weirdness].map(quantize) as Climate
	}
	return {
		seaLevel: settings.seaLevel,
		minY: settings.noise.minY,
		ground: (x, z) => generator.getBaseHeight(x, z, 'OCEAN_FLOOR_WG', randomState),
		climate,
		biomeAt: (x, y, z) => {
			const biomes = nearestBiomes(biomeTable, climate(x, y, z))
			return { biome: biomes[0], biomeTie: biomes.length > 1 }
		},
	}
}

type NoiseSettingsJson = { noise: Record<string, unknown> }

// Like Tectonic's SetHeightLimitsModifier, which also moves the dimension's build limits to match.
function withHeightLimits(overworld: NoiseSettingsJson, config: TectonicConfig): NoiseSettingsJson {
	const minY = getValue(config, 'min_y')
	return { ...overworld, noise: { ...overworld.noise, min_y: minY, height: getValue(config, 'max_y') - minY } }
}

// Like Java's (long) ((float) v * 10000f).
function quantize(v: number) {
	return Math.trunc(Math.fround(Math.fround(v) * 10000))
}

const PARAMETERS = ['temperature', 'humidity', 'continentalness', 'erosion', 'depth', 'weirdness'] as const

// Every biome at the least distance from the climate. Minecraft picks one of them depending on what it looked up before.
export function nearestBiomes(table: BiomeTableEntry[], climate: Climate): string[] {
	let best = Infinity
	let biomes: string[] = []
	for (const entry of table) {
		let distance = entry.offset * entry.offset
		PARAMETERS.forEach((p, i) => {
			const [min, max] = entry[p]
			const d = Math.max(climate[i] - max, min - climate[i], 0)
			distance += d * d
		})
		if (distance < best) {
			best = distance
			biomes = [entry.biome]
		} else if (distance === best && !biomes.includes(entry.biome)) {
			biomes.push(entry.biome)
		}
	}
	return biomes
}
