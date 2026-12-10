import { Climate } from './deepslate/index.js'
import type { BiomeTableEntry } from './world.js'
import type { Climate as ClimateValues } from './world.js'

// Climate depth is 0 at the surface; using 0 instead of the depth at the ground spares computing the ground per pixel.
export function createSurfaceBiomeLookup(table: BiomeTableEntry[]): (climate: ClimateValues) => string {
	const parameters = new Climate.Parameters(table.map(entry => [Climate.ParamPoint.fromJson(entry), () => entry.biome] as [Climate.ParamPoint, () => string]))
	return ([temperature, humidity, continentalness, erosion, , weirdness]) =>
		parameters.find(Climate.target(temperature, humidity, continentalness, erosion, 0, weirdness))
}
