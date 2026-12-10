package io.github.mbarneto.caravanseed;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonSyntaxException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.function.Function;
import net.minecraft.util.GsonHelper;
import net.minecraft.util.Mth;

/** One weighted measure of how desirable a location is, judged from that location's Survey and, for some kinds, its Surroundings. */
public sealed interface Score {
    /** Any number: 0 has no effect, a negative weight is a penalty. */
    double weight();

    /** From 0 to 1; {@code surroundings} is the world around the Survey's location. */
    double value(Survey survey, Surroundings surroundings);

    /** A Score that can judge a Sighting, which holds no biomes beneath; fixed by the kind. */
    sealed interface JudgesSighting extends Score {
        double value(Sighting sighting);

        @Override
        default double value(Survey survey, Surroundings surroundings) {
            return value(survey.sighting());
        }
    }

    record SurfaceBiome(BiomeSet biomes, double weight) implements JudgesSighting {
        @Override
        public double value(Sighting sighting) {
            return biomes.contains(sighting.surfaceBiome()) ? 1 : 0;
        }
    }

    /**
     * 0 at {@code from} and 1 at {@code to}, heights relative to sea level, linear between and clamped
     * outside; {@code from} above {@code to} prefers lower ground.
     */
    record GroundHeight(int from, int to, double weight) implements JudgesSighting {
        @Override
        public double value(Sighting sighting) {
            int height = sighting.groundHeight() - sighting.seaLevel();
            return Mth.clamp((height - from) / (double) (to - from), 0, 1);
        }
    }

    /**
     * 0 on the edge of the Sighting's Region, rising linearly with distance to its nearest edge to 1 at
     * {@code maxDistance}, and 1 beyond.
     */
    record RegionEdge(int maxDistance, double weight) implements JudgesSighting {
        @Override
        public double value(Sighting sighting) {
            Region region = sighting.region();
            int size = region.grid().size();
            int dx = sighting.x() - region.minBlockX();
            int dz = sighting.z() - region.minBlockZ();
            int distance = Math.min(Math.min(dx, size - dx), Math.min(dz, size - dz));
            return Math.min(distance / (double) maxDistance, 1);
        }
    }

    /**
     * 1 when a biome in the set is read at sea level at the location, falling linearly with straight-line
     * distance to the nearest such reading to 0 at {@code maxDistance}, and 0 beyond. Reads every
     * {@value #STEP} blocks on each axis; a reading with a Biome Tie never counts.
     */
    record WaterDistance(BiomeSet biomes, int maxDistance, double weight) implements Score {
        private static final int STEP = 16;

        @Override
        public double value(Survey survey, Surroundings surroundings) {
            Sighting sighting = survey.sighting();
            int steps = maxDistance / STEP;
            List<int[]> offsets = new ArrayList<>();
            for (int i = -steps; i <= steps; i++) {
                for (int j = -steps; j <= steps; j++) {
                    int dx = i * STEP;
                    int dz = j * STEP;
                    if (dx * dx + dz * dz <= maxDistance * maxDistance) {
                        offsets.add(new int[] {dx, dz, dx * dx + dz * dz});
                    }
                }
            }
            offsets.sort(Comparator.comparingInt(o -> o[2]));
            for (int[] o : offsets) {
                Surroundings.BiomeReading reading = surroundings.biomeAt(sighting.x() + o[0], sighting.seaLevel(), sighting.z() + o[1]);
                if (!reading.tie() && biomes.contains(reading.biome())) {
                    return 1 - Math.sqrt(o[2]) / maxDistance;
                }
            }
            return 0;
        }
    }

    /**
     * 1 when the ground at the location and at the 8 points {@code radius} blocks away along the axes and
     * diagonals is all one height, falling linearly with the difference between the highest and lowest to 0
     * at {@code tolerance}.
     */
    record FlatGround(int radius, int tolerance, double weight) implements Score {
        @Override
        public double value(Survey survey, Surroundings surroundings) {
            Sighting sighting = survey.sighting();
            int min = sighting.groundHeight();
            int max = min;
            for (int dx = -radius; dx <= radius; dx += radius) {
                for (int dz = -radius; dz <= radius; dz += radius) {
                    if (dx != 0 || dz != 0) {
                        int height = surroundings.groundHeight(sighting.x() + dx, sighting.z() + dz);
                        min = Math.min(min, height);
                        max = Math.max(max, height);
                    }
                }
            }
            return Mth.clamp(1 - (max - min) / (double) tolerance, 0, 1);
        }
    }

    /**
     * 1 when the surface biome at the centre of the location's own coarse cell is in the set, falling linearly
     * with straight-line distance, in cells, to the nearest such cell to 0 at {@code maxCells}, and 0 beyond.
     * A cell centre with a Biome Tie never counts.
     */
    record NearBiome(BiomeSet biomes, int maxCells, double weight) implements Score {
        @Override
        public double value(Survey survey, Surroundings surroundings) {
            return 1 - surroundings.cellsToNearest(biomes, maxCells, survey.sighting()).orElse(maxCells) / maxCells;
        }
    }

    static Score parse(JsonObject json, Function<JsonElement, BiomeSet> biomes) {
        String type = GsonHelper.getAsString(json, "type");
        double weight = GsonHelper.getAsDouble(json, "weight");
        GsonHelper.getAsString(json, "note", "");
        return switch (type) {
            case "surface_biome" -> new SurfaceBiome(biomes.apply(GsonHelper.getNonNull(json, "biomes")), weight);
            case "ground_height" -> {
                int from = GsonHelper.getAsInt(json, "from");
                int to = GsonHelper.getAsInt(json, "to");
                if (from == to) {
                    throw new JsonSyntaxException("from and to must differ");
                }
                yield new GroundHeight(from, to, weight);
            }
            case "region_edge" -> new RegionEdge(positive(json, "max_distance"), weight);
            case "water_distance" -> new WaterDistance(
                    biomes.apply(GsonHelper.getNonNull(json, "biomes")), positive(json, "max_distance"), weight);
            case "flat_ground" -> new FlatGround(positive(json, "radius"), positive(json, "tolerance"), weight);
            case "near_biome" -> new NearBiome(
                    biomes.apply(GsonHelper.getNonNull(json, "biomes")), positive(json, "max_cells"), weight);
            default -> throw new JsonSyntaxException("Unknown Score type " + type);
        };
    }

    private static int positive(JsonObject json, String key) {
        int value = GsonHelper.getAsInt(json, key);
        if (value < 1) {
            throw new JsonSyntaxException(key + " must be at least 1");
        }
        return value;
    }
}
