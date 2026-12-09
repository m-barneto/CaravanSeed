package io.github.mbarneto.caravanseed;

import java.util.ArrayList;
import java.util.List;
import net.minecraft.core.Holder;
import net.minecraft.core.QuartPos;
import net.minecraft.world.level.LevelHeightAccessor;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.chunk.ChunkGenerator;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.levelgen.RandomState;

/** Takes Samples from a level's generator and biome source without loading or generating chunks (ADR-0001). */
public final class Sampler {
    private final ChunkGenerator generator;
    private final RandomState randomState;
    private final LevelHeightAccessor heights;

    public Sampler(ChunkGenerator generator, RandomState randomState, LevelHeightAccessor heights) {
        this.generator = generator;
        this.randomState = randomState;
        this.heights = heights;
    }

    public Sample sample(int x, int z) {
        int ground = generator.getBaseHeight(x, z, Heightmap.Types.OCEAN_FLOOR_WG, heights, randomState);
        Holder<Biome> surface = biomeAt(x, ground, z);
        List<Sample.Beneath> beneath = new ArrayList<>();
        for (int y = ground - 16; y >= heights.getMinBuildHeight(); y -= 16) {
            Holder<Biome> biome = biomeAt(x, y, z);
            if (!biome.equals(surface) && beneath.stream().noneMatch(b -> b.biome().equals(biome))) {
                beneath.add(new Sample.Beneath(biome, y));
            }
        }
        return new Sample(ground, generator.getSeaLevel(), surface, List.copyOf(beneath));
    }

    private Holder<Biome> biomeAt(int x, int y, int z) {
        return generator.getBiomeSource().getNoiseBiome(
                QuartPos.fromBlock(x), QuartPos.fromBlock(y), QuartPos.fromBlock(z), randomState.sampler());
    }
}
