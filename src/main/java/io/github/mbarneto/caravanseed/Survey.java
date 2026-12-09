package io.github.mbarneto.caravanseed;

import java.util.List;
import net.minecraft.core.Holder;
import net.minecraft.world.level.biome.Biome;

/**
 * What the world's own generation would produce at one location, the block at {@code x}, {@code z} in
 * {@code region}. {@code groundHeight} is the lowest Y above the solid ground; {@code surfaceBiome} is read
 * there. {@code beneath} holds the other biomes read every 16 blocks below it to the bottom of the world,
 * topmost first.
 */
public record Survey(Region region, int x, int z, int groundHeight, int seaLevel, Holder<Biome> surfaceBiome, List<Beneath> beneath) {
    public record Beneath(Holder<Biome> biome, int highestY) {
    }
}
