package io.github.mbarneto.caravanseed;

import com.mojang.datafixers.util.Pair;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Holder;
import net.minecraft.core.QuartPos;
import net.minecraft.util.Mth;
import net.minecraft.world.level.LevelHeightAccessor;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.Climate;
import net.minecraft.world.level.biome.MultiNoiseBiomeSource;
import net.minecraft.world.level.biome.MultiNoiseBiomeSourceParameterList;
import net.minecraft.world.level.chunk.ChunkGenerator;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.levelgen.RandomState;

/**
 * Takes Sightings and Surveys from a level's generator and biome source without loading or generating chunks
 * (ADR-0001). Keeps every surface biome it reads, so searches of neighbouring Regions read the cells they share
 * once. Safe to use from many threads.
 */
public final class Surveyor implements Surroundings {
    private final ChunkGenerator generator;
    private final MultiNoiseBiomeSource biomeSource;
    private final List<Pair<Climate.ParameterPoint, Holder<Biome>>> biomeTable;
    private final RandomState randomState;
    private final LevelHeightAccessor heights;
    private final RegionGrid grid;
    private final Map<Long, BiomeReading> surfaceBiomes = new ConcurrentHashMap<>();

    public Surveyor(ChunkGenerator generator, Holder.Reference<MultiNoiseBiomeSourceParameterList> biomeTable,
            RandomState randomState, LevelHeightAccessor heights, RegionGrid grid) {
        if (!(generator.getBiomeSource() instanceof MultiNoiseBiomeSource source) || !source.stable(biomeTable.key())) {
            throw new IllegalArgumentException("The generator's biome source doesn't use " + biomeTable.key().location());
        }
        this.generator = generator;
        this.biomeSource = source;
        this.biomeTable = biomeTable.value().parameters().values();
        this.randomState = randomState;
        this.heights = heights;
        this.grid = grid;
    }

    public Sighting sight(int x, int z) {
        int ground = groundHeight(x, z);
        BiomeReading surface = biomeAt(x, ground, z);
        surfaceBiomes.put(BlockPos.asLong(x, 0, z), surface);
        return new Sighting(grid.regionAt(x, z), x, z, ground, generator.getSeaLevel(), surface.biome(), surface.tie());
    }

    public Survey survey(int x, int z) {
        Sighting sighting = sight(x, z);
        List<Survey.Beneath> beneath = new ArrayList<>();
        boolean biomeTieBeneath = false;
        for (int y = sighting.groundHeight() - 16; y >= heights.getMinBuildHeight(); y -= 16) {
            BiomeReading reading = biomeAt(x, y, z);
            biomeTieBeneath |= reading.tie();
            Holder<Biome> biome = reading.biome();
            if (!biome.equals(sighting.surfaceBiome()) && beneath.stream().noneMatch(b -> b.biome().equals(biome))) {
                beneath.add(new Survey.Beneath(biome, y));
            }
        }
        return new Survey(sighting, List.copyOf(beneath), biomeTieBeneath);
    }

    @Override
    public int groundHeight(int x, int z) {
        return generator.getBaseHeight(x, z, Heightmap.Types.OCEAN_FLOOR_WG, heights, randomState);
    }

    @Override
    public BiomeReading surfaceBiomeAt(int x, int z) {
        // Not computeIfAbsent, which would hold a lock while reading the world. Two threads may read the
        // same place; both get the same biome or a Biome Tie.
        long key = BlockPos.asLong(x, 0, z);
        BiomeReading reading = surfaceBiomes.get(key);
        if (reading == null) {
            reading = Surroundings.super.surfaceBiomeAt(x, z);
            surfaceBiomes.put(key, reading);
        }
        return reading;
    }

    @Override
    public BiomeReading biomeAt(int x, int y, int z) {
        Climate.TargetPoint climate = randomState.sampler().sample(QuartPos.fromBlock(x), QuartPos.fromBlock(y), QuartPos.fromBlock(z));
        return new BiomeReading(biomeSource.getNoiseBiome(climate), isBiomeTie(climate));
    }

    private boolean isBiomeTie(Climate.TargetPoint climate) {
        long least = Long.MAX_VALUE;
        Holder<Biome> nearest = null;
        boolean tie = false;
        for (Pair<Climate.ParameterPoint, Holder<Biome>> entry : biomeTable) {
            long distance = distance(entry.getFirst(), climate);
            if (distance < least) {
                least = distance;
                nearest = entry.getSecond();
                tie = false;
            } else if (distance == least && !entry.getSecond().equals(nearest)) {
                tie = true;
            }
        }
        return tie;
    }

    // Climate.ParameterPoint.fitness, which is not public.
    static long distance(Climate.ParameterPoint p, Climate.TargetPoint t) {
        return Mth.square(p.temperature().distance(t.temperature()))
                + Mth.square(p.humidity().distance(t.humidity()))
                + Mth.square(p.continentalness().distance(t.continentalness()))
                + Mth.square(p.erosion().distance(t.erosion()))
                + Mth.square(p.depth().distance(t.depth()))
                + Mth.square(p.weirdness().distance(t.weirdness()))
                + Mth.square(p.offset());
    }

}
