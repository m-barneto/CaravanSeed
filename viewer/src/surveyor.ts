import type { Region, RegionGrid } from './regionGrid.js'
import { minBlockX, minBlockZ, regionAt } from './regionGrid.js'
import type { BiomeReading, World } from './world.js'

export type Sighting = { region: Region, x: number, z: number, groundHeight: number, seaLevel: number, surfaceBiome: string, biomeTie: boolean }

export type Beneath = { biome: string, highestY: number }

// biomeTie also covers reads beneath whose biome isn't listed in beneath.
export type Survey = { sighting: Sighting, beneath: Beneath[], biomeTie: boolean }

// What the world's own generation would produce around a location, for Scores that look beyond it.
export type Surroundings = {
	// The lowest Y above the solid ground.
	groundHeight(x: number, z: number): number
	biomeAt(x: number, y: number, z: number): BiomeReading
	// The biome just above the solid ground, as a Sighting there reads it.
	surfaceBiomeAt(x: number, z: number): BiomeReading
}

export type Surveyor = Surroundings & {
	sight(x: number, z: number): Sighting
	survey(x: number, z: number): Survey
}

// The Sightings at the centre of every coarse cell of the Region at regionX, regionZ, in order of x then z.
export type CellBlock = { regionX: number, regionZ: number, ground: number[], biome: string[], biomeTie: boolean[] }

// Keeps every Sighting it takes, so it reads each place once; starts out knowing the Sightings in cells.
export function createSurveyor(world: World, grid: RegionGrid, cells: CellBlock[] = []): Surveyor {
	const sightings = new Map<string, Sighting>()
	const across = grid.size / grid.coarseSpacing
	const half = grid.coarseSpacing / 2
	for (const block of cells) {
		block.ground.forEach((groundHeight, i) => {
			const x = block.regionX * grid.size + half + Math.floor(i / across) * grid.coarseSpacing
			const z = block.regionZ * grid.size + half + (i % across) * grid.coarseSpacing
			sightings.set(`${x},${z}`, { region: regionAt(grid, x, z), x, z, groundHeight, seaLevel: world.seaLevel, surfaceBiome: block.biome[i], biomeTie: block.biomeTie[i] })
		})
	}
	const sight = (x: number, z: number): Sighting => {
		const key = `${x},${z}`
		let sighting = sightings.get(key)
		if (!sighting) {
			const groundHeight = world.ground(x, z)
			const surface = world.biomeAt(x, groundHeight, z)
			sighting = { region: regionAt(grid, x, z), x, z, groundHeight, seaLevel: world.seaLevel, surfaceBiome: surface.biome, biomeTie: surface.biomeTie }
			sightings.set(key, sighting)
		}
		return sighting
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
	const surfaceBiomeAt = (x: number, z: number): BiomeReading => {
		const { surfaceBiome, biomeTie } = sight(x, z)
		return { biome: surfaceBiome, biomeTie }
	}
	return { sight, survey, groundHeight: world.ground, biomeAt: world.biomeAt, surfaceBiomeAt }
}

export function takeCellBlock(surveyor: Surveyor, region: Region): CellBlock {
	const { grid } = region
	const half = grid.coarseSpacing / 2
	const block: CellBlock = { regionX: region.x, regionZ: region.z, ground: [], biome: [], biomeTie: [] }
	for (let dx = half; dx < grid.size; dx += grid.coarseSpacing) {
		for (let dz = half; dz < grid.size; dz += grid.coarseSpacing) {
			const sighting = surveyor.sight(minBlockX(region) + dx, minBlockZ(region) + dz)
			block.ground.push(sighting.groundHeight)
			block.biome.push(sighting.surfaceBiome)
			block.biomeTie.push(sighting.biomeTie)
		}
	}
	return block
}
