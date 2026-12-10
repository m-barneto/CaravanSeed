import type { Region, RegionGrid } from './regionGrid.js'
import { regionAt } from './regionGrid.js'
import type { World } from './world.js'

export type Sighting = { region: Region, x: number, z: number, groundHeight: number, seaLevel: number, surfaceBiome: string, biomeTie: boolean }

export type Beneath = { biome: string, highestY: number }

// biomeTie also covers reads beneath whose biome isn't listed in beneath.
export type Survey = { sighting: Sighting, beneath: Beneath[], biomeTie: boolean }

export type Surveyor = {
	sight(x: number, z: number): Sighting
	survey(x: number, z: number): Survey
}

export function createSurveyor(world: World, grid: RegionGrid): Surveyor {
	const sight = (x: number, z: number): Sighting => {
		const groundHeight = world.ground(x, z)
		const surface = world.biomeAt(x, groundHeight, z)
		return { region: regionAt(grid, x, z), x, z, groundHeight, seaLevel: world.seaLevel, surfaceBiome: surface.biome, biomeTie: surface.biomeTie }
	}
	const survey = (x: number, z: number): Survey => {
		const sighting = sight(x, z)
		const beneath: Beneath[] = []
		let biomeTie = sighting.biomeTie
		for (let y = sighting.groundHeight - 16; y >= world.minY; y -= 16) {
			const reading = world.biomeAt(x, y, z)
			biomeTie ||= reading.biomeTie
			if (reading.biome !== sighting.surfaceBiome && !beneath.some(b => b.biome === reading.biome)) {
				beneath.push({ biome: reading.biome, highestY: y })
			}
		}
		return { sighting, beneath, biomeTie }
	}
	return { sight, survey }
}
