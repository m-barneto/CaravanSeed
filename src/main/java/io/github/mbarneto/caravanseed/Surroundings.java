package io.github.mbarneto.caravanseed;

import net.minecraft.core.Holder;
import net.minecraft.world.level.biome.Biome;

/** What the world's own generation would produce around a location, for Scores that look beyond it. */
public interface Surroundings {
    /** The lowest Y above the solid ground. */
    int groundHeight(int x, int z);

    /** {@code tie} is whether {@code biome} is a Biome Tie, where it is whichever tied biome Minecraft picks. */
    BiomeReading biomeAt(int x, int y, int z);

    record BiomeReading(Holder<Biome> biome, boolean tie) {
    }
}
