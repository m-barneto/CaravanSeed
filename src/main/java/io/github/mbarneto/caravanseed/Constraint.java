package io.github.mbarneto.caravanseed;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonSyntaxException;
import java.util.function.Function;
import net.minecraft.util.GsonHelper;

/** A rule that disqualifies a location outright, judged from that location's Sample alone. */
public sealed interface Constraint {
    boolean test(Sample sample);

    /** Whether this can judge a Surface Sample, which holds no biomes beneath; fixed by the kind. */
    boolean judgesSurface();

    record SurfaceBiome(BiomeSet biomes, boolean in) implements Constraint {
        @Override
        public boolean test(Sample sample) {
            return biomes.contains(sample.surfaceBiome()) == in;
        }

        @Override
        public boolean judgesSurface() {
            return true;
        }
    }

    /**
     * Passes when some biome beneath, first met between {@code minDepth} and {@code maxDepth} blocks below
     * the ground, is in the set; with {@code in} false, passes when none is.
     */
    record BiomeBeneath(BiomeSet biomes, boolean in, int minDepth, int maxDepth) implements Constraint {
        @Override
        public boolean test(Sample sample) {
            return sample.beneath().stream().anyMatch(b -> {
                int depth = sample.groundHeight() - b.highestY();
                return depth >= minDepth && depth <= maxDepth && biomes.contains(b.biome());
            }) == in;
        }

        @Override
        public boolean judgesSurface() {
            return false;
        }
    }

    /** Heights are relative to sea level; both bounds are inclusive. */
    record GroundHeight(int min, int max) implements Constraint {
        @Override
        public boolean test(Sample sample) {
            int height = sample.groundHeight() - sample.seaLevel();
            return height >= min && height <= max;
        }

        @Override
        public boolean judgesSurface() {
            return true;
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
