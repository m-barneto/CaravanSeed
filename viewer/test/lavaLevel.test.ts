import { expect, test } from 'vitest'
import { BlockState, FixedBiomeSource, Identifier, NoiseChunkGenerator, NoiseGeneratorSettings, NoiseSettings, RandomState } from '../src/deepslate/index.js'

function lavaLevelFor(minY: number) {
	const settings = NoiseGeneratorSettings.create({ noise: NoiseSettings.create({ minY, height: 384 }), defaultFluid: BlockState.AIR, seaLevel: 63 })
	const generator = new NoiseChunkGenerator(new FixedBiomeSource(Identifier.create('plains')), settings)
	return generator.getBaseHeight(0, 0, 'WORLD_SURFACE_WG', new RandomState(settings, 0n))
}

test('the lava level is ten above min_y, like Tectonic', () => {
	expect(lavaLevelFor(-64)).toBe(-54)
	expect(lavaLevelFor(-128)).toBe(-118)
})
