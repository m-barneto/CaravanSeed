import tectonicConfigText from '../../fixtures/tectonic-default/tectonic.json?raw'
import biomeTable from '../../fixtures/tectonic-default/overworld_biome_table.json'
import { biomeColour } from './palette.js'
import { createSurfaceBiomeLookup } from './surfaceBiome.js'
import { parseTectonicConfig } from './tectonic.js'
import type { BiomeTableEntry, DatapackFile, World } from './world.js'
import { createWorld } from './world.js'

export type TileRequest = { seed: string, originX: number, originZ: number, blocksPerPixel: number, size: number }
export type TileResponse = { pixels: Uint8ClampedArray<ArrayBuffer> } | { error: string }

const worldgenFiles = import.meta.glob<unknown>([
	'../../fixtures/vanilla-1.21.1/data/*/worldgen/{density_function,noise,noise_settings}/**/*.json',
	'../../fixtures/tectonic-3.0.28/data/*/worldgen/{density_function,noise,noise_settings}/**/*.json',
], { eager: true, import: 'default' })

const datapacks: DatapackFile[] = Object.entries(worldgenFiles)
	.sort(([a], [b]) => Number(a.includes('/tectonic-')) - Number(b.includes('/tectonic-')))
	.map(([file, json]) => ({ path: file.substring(file.indexOf('/data/') + 1), json }))
const tectonicConfig = parseTectonicConfig(tectonicConfigText)
const biomeTableEntries = (biomeTable as { entries: BiomeTableEntry[] }).entries
const surfaceBiome = createSurfaceBiomeLookup(biomeTableEntries)

let world: World | undefined
let worldSeed: string | undefined

self.onmessage = (event: MessageEvent<TileRequest>) => {
	try {
		const pixels = renderTile(event.data)
		self.postMessage({ pixels } satisfies TileResponse, { transfer: [pixels.buffer] })
	} catch (error) {
		self.postMessage({ error: String(error) } satisfies TileResponse)
	}
}

function renderTile({ seed, originX, originZ, blocksPerPixel, size }: TileRequest) {
	if (seed !== worldSeed) {
		world = createWorld(datapacks, tectonicConfig, BigInt(seed), biomeTableEntries)
		worldSeed = seed
	}
	const pixels = new Uint8ClampedArray(size * size * 4)
	for (let row = 0; row < size; row++) {
		for (let column = 0; column < size; column++) {
			const climate = world!.climate(originX + column * blocksPerPixel, world!.seaLevel, originZ + row * blocksPerPixel)
			const [red, green, blue] = biomeColour(surfaceBiome(climate))
			const offset = (row * size + column) * 4
			pixels[offset] = red
			pixels[offset + 1] = green
			pixels[offset + 2] = blue
			pixels[offset + 3] = 255
		}
	}
	return pixels
}
