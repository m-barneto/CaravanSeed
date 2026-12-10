import { biomeColour } from './palette.js'
import { createSurfaceBiomeLookup } from './surfaceBiome.js'
import type { Climate } from './world.js'
import type { WorldRequest } from './worldgenWorker.js'
import { serveWorldRequests } from './worldgenWorker.js'

export type TileRequest = { world: WorldRequest, originX: number, originZ: number, blocksPerPixel: number, size: number }
// shade scales each pixel's colour by shade / 128, lighting slopes that face north-west.
export type TileResponse = { pixels: Uint8ClampedArray<ArrayBuffer>, shade: Uint8ClampedArray<ArrayBuffer> } | { error: string }

const DEPTH = 4
// The depth climate parameter falls by 3 over the 384 blocks of the overworld, then quantized by 10000.
const BLOCKS_PER_DEPTH = 384 / 3 / 10000

let surfaceBiome: ((climate: Climate) => string) | undefined

serveWorldRequests<TileRequest>(({ originX, originZ, blocksPerPixel, size }, world, worldgen) => {
	surfaceBiome ??= createSurfaceBiomeLookup(worldgen.biomeTable)
	const pixels = new Uint8ClampedArray(size * size * 4)
	const shade = new Uint8ClampedArray(size * size)
	// One extra row and column so the slopes at the tile's far edges match the next tiles.
	const heights = new Float32Array((size + 1) * (size + 1))
	for (let row = 0; row <= size; row++) {
		for (let column = 0; column <= size; column++) {
			const climate = world.climate(originX + column * blocksPerPixel, world.seaLevel, originZ + row * blocksPerPixel)
			heights[row * (size + 1) + column] = climate[DEPTH] * BLOCKS_PER_DEPTH
			if (row === size || column === size) continue
			const [red, green, blue] = biomeColour(surfaceBiome(climate))
			const offset = (row * size + column) * 4
			pixels[offset] = red
			pixels[offset + 1] = green
			pixels[offset + 2] = blue
			pixels[offset + 3] = 255
		}
	}
	for (let row = 0; row < size; row++) {
		for (let column = 0; column < size; column++) {
			const here = heights[row * (size + 1) + column]
			const slope = (heights[row * (size + 1) + column + 1] - here + heights[(row + 1) * (size + 1) + column] - here) / blocksPerPixel
			shade[row * size + column] = 128 * Math.min(1.5, Math.max(0.5, 1 + slope))
		}
	}
	return { response: { pixels, shade } satisfies TileResponse, transfer: [pixels.buffer, shade.buffer] }
})
