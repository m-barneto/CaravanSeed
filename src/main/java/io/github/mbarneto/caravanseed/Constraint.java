package io.github.mbarneto.caravanseed;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonSyntaxException;
import java.util.function.Function;
import net.minecraft.util.GsonHelper;

/** A rule that disqualifies a location outright, judged from that location's Survey and, for some kinds, its Surroundings. */
public sealed interface Constraint {
    /** {@code surroundings} is the world around the Survey's location. */
    boolean test(Survey survey, Surroundings surroundings);

    /** A Constraint that can judge a Sighting, which holds no biomes beneath; fixed by the kind. */
    sealed interface JudgesSighting extends Constraint {
        boolean test(Sighting sighting, Surroundings surroundings);

        @Override
        default boolean test(Survey survey, Surroundings surroundings) {
            return test(survey.sighting(), surroundings);
        }
    }

    record SurfaceBiome(BiomeSet biomes, boolean in) implements JudgesSighting {
        @Override
        public boolean test(Sighting sighting, Surroundings surroundings) {
            return biomes.contains(sighting.surfaceBiome()) == in;
        }
    }

    /**
     * Passes when some biome beneath, first met between {@code minDepth} and {@code maxDepth} blocks below
     * the ground, is in the set; with {@code in} false, passes when none is.
     */
    record BiomeBeneath(BiomeSet biomes, boolean in, int minDepth, int maxDepth) implements Constraint {
        @Override
        public boolean test(Survey survey, Surroundings surroundings) {
            return survey.beneath().stream().anyMatch(b -> {
                int depth = survey.sighting().groundHeight() - b.highestY();
                return depth >= minDepth && depth <= maxDepth && biomes.contains(b.biome());
            }) == in;
        }
    }

    /** Heights are relative to sea level; both bounds are inclusive. */
    record GroundHeight(int min, int max) implements JudgesSighting {
        @Override
        public boolean test(Sighting sighting, Surroundings surroundings) {
            int height = sighting.groundHeight() - sighting.seaLevel();
            return height >= min && height <= max;
        }
    }

    /**
     * Passes when the surface biome at the centre of the location's own coarse cell, or of one within
     * {@code maxCells} cells in a straight line, is in the set; with {@code in} false, passes when none is.
     * A cell centre with a Biome Tie never counts.
     */
    record NearBiome(BiomeSet biomes, boolean in, int maxCells) implements JudgesSighting {
        @Override
        public boolean test(Sighting sighting, Surroundings surroundings) {
            return surroundings.cellsToNearest(biomes, maxCells, sighting).isPresent() == in;
        }
    }

    static Constraint parse(JsonObject json, Function<JsonElement, BiomeSet> biomes) {
        String type = GsonHelper.getAsString(json, "type");
        return switch (type) {
            case "surface_biome" -> {
                boolean in = inOrNotIn(json);
                yield new SurfaceBiome(biomes.apply(json.get(in ? "in" : "not_in")), in);
            }
            case "biome_beneath" -> {
                boolean in = inOrNotIn(json);
                yield new BiomeBeneath(
                        biomes.apply(json.get(in ? "in" : "not_in")),
                        in,
                        GsonHelper.getAsInt(json, "min_depth", 0),
                        GsonHelper.getAsInt(json, "max_depth", Integer.MAX_VALUE));
            }
            case "ground_height" -> new GroundHeight(
                    GsonHelper.getAsInt(json, "min", Integer.MIN_VALUE),
                    GsonHelper.getAsInt(json, "max", Integer.MAX_VALUE));
            case "near_biome" -> {
                boolean in = inOrNotIn(json);
                int maxCells = GsonHelper.getAsInt(json, "max_cells");
                if (maxCells < 1) {
                    throw new JsonSyntaxException("max_cells must be at least 1");
                }
                yield new NearBiome(biomes.apply(json.get(in ? "in" : "not_in")), in, maxCells);
            }
            default -> throw new JsonSyntaxException("Unknown Constraint type " + type);
        };
    }

    /** True for {@code in}, false for {@code not_in}; exactly one must be given. */
    private static boolean inOrNotIn(JsonObject json) {
        boolean in = json.has("in");
        if (in == json.has("not_in")) {
            throw new JsonSyntaxException("Expected exactly one of in or not_in");
        }
        return in;
    }
}
