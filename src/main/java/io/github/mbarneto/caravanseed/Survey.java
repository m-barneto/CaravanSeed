package io.github.mbarneto.caravanseed;

import java.util.List;
import net.minecraft.core.Holder;
import net.minecraft.world.level.biome.Biome;

/**
 * What the world's own generation would produce at one location: its Sighting, and in {@code beneath} the
 * other biomes read every 16 blocks below the ground to the bottom of the world, topmost first.
 */
public record Survey(Sighting sighting, List<Beneath> beneath, boolean biomeTieBeneath) {
    public boolean biomeTie() {
        return sighting.biomeTie() || biomeTieBeneath;
    }

    public record Beneath(Holder<Biome> biome, int highestY) {
    }
}
