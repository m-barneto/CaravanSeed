import biomeRegistry from '../../fixtures/tectonic-default/biomes.json'
import biomeTable from '../../fixtures/tectonic-default/overworld_biome_table.json'
import type { BiomeRegistry } from './constraintsAndScores.js'
import type { BiomeTableEntry, DatapackFile } from './world.js'

export type WorldgenData = { datapacks: DatapackFile[], biomeTable: BiomeTableEntry[], biomeRegistry: BiomeRegistry }

const worldgenFiles = import.meta.glob<unknown>([
	'../../fixtures/vanilla-1.21.1/data/*/worldgen/{density_function,noise,noise_settings}/**/*.json',
	'../../fixtures/tectonic-3.0.28/data/*/worldgen/{density_function,noise,noise_settings}/**/*.json',
	'../../fixtures/tectonic-3.0.28/overlay.*/data/*/{worldgen/density_function,lithostitched/fast_noise_config}/**/*.json',
], { eager: true, import: 'default' })

export const worldgenData: WorldgenData = {
	datapacks: Object.entries(worldgenFiles)
		.sort(([a], [b]) => Number(a.includes('/tectonic-')) - Number(b.includes('/tectonic-')))
		.map(([file, json]) => ({ path: file.replace(/^\.\.\/\.\.\/fixtures\/[^/]+\//, ''), json })),
	biomeTable: (biomeTable as { entries: BiomeTableEntry[] }).entries,
	biomeRegistry,
}
