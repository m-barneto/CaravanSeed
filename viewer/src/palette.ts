export type Rgb = [number, number, number]

const VANILLA_BIOME_COLOURS: Record<string, Rgb> = {
	'minecraft:ocean': [0, 0, 112],
	'minecraft:deep_ocean': [0, 0, 48],
	'minecraft:warm_ocean': [0, 0, 172],
	'minecraft:lukewarm_ocean': [0, 0, 144],
	'minecraft:deep_lukewarm_ocean': [0, 0, 64],
	'minecraft:cold_ocean': [32, 32, 112],
	'minecraft:deep_cold_ocean': [32, 32, 56],
	'minecraft:frozen_ocean': [112, 112, 214],
	'minecraft:deep_frozen_ocean': [64, 64, 144],
	'minecraft:river': [0, 0, 255],
	'minecraft:frozen_river': [160, 160, 255],
	'minecraft:beach': [250, 222, 85],
	'minecraft:snowy_beach': [250, 240, 192],
	'minecraft:stony_shore': [162, 162, 132],
	'minecraft:mushroom_fields': [255, 0, 255],
	'minecraft:plains': [141, 179, 96],
	'minecraft:sunflower_plains': [181, 219, 136],
	'minecraft:snowy_plains': [255, 255, 255],
	'minecraft:ice_spikes': [180, 220, 220],
	'minecraft:desert': [250, 148, 24],
	'minecraft:swamp': [7, 249, 178],
	'minecraft:mangrove_swamp': [44, 204, 142],
	'minecraft:forest': [5, 102, 33],
	'minecraft:flower_forest': [45, 142, 73],
	'minecraft:birch_forest': [48, 116, 68],
	'minecraft:old_growth_birch_forest': [88, 156, 108],
	'minecraft:dark_forest': [64, 81, 26],
	'minecraft:cherry_grove': [255, 145, 200],
	'minecraft:taiga': [11, 102, 89],
	'minecraft:snowy_taiga': [49, 85, 74],
	'minecraft:old_growth_pine_taiga': [89, 102, 81],
	'minecraft:old_growth_spruce_taiga': [129, 142, 121],
	'minecraft:jungle': [83, 123, 9],
	'minecraft:sparse_jungle': [98, 139, 23],
	'minecraft:bamboo_jungle': [118, 142, 20],
	'minecraft:savanna': [189, 178, 95],
	'minecraft:savanna_plateau': [167, 157, 100],
	'minecraft:windswept_savanna': [229, 218, 135],
	'minecraft:badlands': [217, 69, 21],
	'minecraft:wooded_badlands': [176, 151, 101],
	'minecraft:eroded_badlands': [255, 109, 61],
	'minecraft:windswept_hills': [96, 96, 96],
	'minecraft:windswept_gravelly_hills': [136, 136, 136],
	'minecraft:windswept_forest': [80, 112, 80],
	'minecraft:meadow': [96, 164, 69],
	'minecraft:grove': [71, 114, 108],
	'minecraft:snowy_slopes': [196, 196, 196],
	'minecraft:jagged_peaks': [220, 220, 200],
	'minecraft:frozen_peaks': [176, 179, 206],
	'minecraft:stony_peaks': [123, 143, 116],
	'minecraft:dripstone_caves': [78, 48, 18],
	'minecraft:lush_caves': [40, 60, 0],
	'minecraft:deep_dark': [3, 31, 41],
}

export function biomeColour(biome: string): Rgb {
	return VANILLA_BIOME_COLOURS[biome] ?? hashedColour(biome)
}

function hashedColour(biome: string): Rgb {
	const hash = fnv1a(biome)
	const hue = hash % 360
	const lightness = 0.35 + ((hash >>> 16) % 30) / 100
	return hslToRgb(hue, 0.7, lightness)
}

function fnv1a(text: string): number {
	let hash = 0x811c9dc5
	for (let i = 0; i < text.length; i++) {
		hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
	}
	return hash >>> 0
}

function hslToRgb(hue: number, saturation: number, lightness: number): Rgb {
	const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
	const channel = (n: number) => {
		const k = (n + hue / 30) % 12
		return Math.round(255 * (lightness - chroma / 2 * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
	}
	return [channel(0), channel(8), channel(4)]
}
