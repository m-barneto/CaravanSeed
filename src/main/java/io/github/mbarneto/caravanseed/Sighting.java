package io.github.mbarneto.caravanseed;

import net.minecraft.core.Holder;
import net.minecraft.world.level.biome.Biome;

/**
 * The lighter reading at the block at {@code x}, {@code z} in {@code region}: everything a Survey holds except
 * the biomes beneath. {@code groundHeight} is the lowest Y above the solid ground; {@code surfaceBiome} is read
 * there. {@code biomeTie} is whether the surface biome is a Biome Tie.
 */
public record Sighting(Region region, int x, int z, int groundHeight, int seaLevel, Holder<Biome> surfaceBiome, boolean biomeTie) {
}
