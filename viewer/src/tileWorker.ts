import { biomeColour } from './palette.js'
import { createSurfaceBiomeLookup } from './surfaceBiome.js'
import type { Climate } from './world.js'
import type { WorldRequest } from './worldgenWorker.js'
import { serveWorldRequests } from './worldgenWorker.js'

export type TileRequest = { world: WorldRequest, originX: number, originZ: number, blocksPerPixel: number, size: number }
export type TileResponse = { pixels: Uint8ClampedArray<ArrayBuffer> } | { error: string }

let surfaceBiome: ((climate: Climate) => string) | undefined

serveWorldRequests<TileRequest>(({ originX, originZ, blocksPerPixel, size }, world, worldgen) => {
	surfaceBiome ??= createSurfaceBiomeLookup(worldgen.biomeTable)
	const pixels = new Uint8ClampedArray(size * size * 4)
	for (let row = 0; row < size; row++) {
		for (let column = 0; column < size; column++) {
			const climate = world.climate(originX + column * blocksPerPixel, world.seaLevel, originZ + row * blocksPerPixel)
			const [red, green, blue] = biomeColour(surfaceBiome(climate))
			const offset = (row * size + column) * 4
			pixels[offset] = red
			pixels[offset + 1] = green
			pixels[offset + 2] = blue
			pixels[offset + 3] = 255
		}
	}
	return { response: { pixels } satisfies TileResponse, transfer: [pixels.buffer] }
})
