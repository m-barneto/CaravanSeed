package io.github.mbarneto.caravanseed;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonSyntaxException;
import java.util.function.Function;
import net.minecraft.util.GsonHelper;
import net.minecraft.util.Mth;

/** One weighted measure of how desirable a location is, judged from that location's Sample alone. */
public sealed interface Score {
    /** Any number: 0 has no effect, a negative weight is a penalty. */
    double weight();

    /** From 0 to 1. */
    double value(Sample sample);

    /** Whether this can judge a Surface Sample, which holds no biomes beneath; fixed by the kind. */
    boolean judgesSurface();

    record SurfaceBiome(BiomeSet biomes, double weight) implements Score {
        @Override
        public double value(Sample sample) {
            return biomes.contains(sample.surfaceBiome()) ? 1 : 0;
        }

        @Override
        public boolean judgesSurface() {
            return true;
        }
    }

    /**
     * 0 at {@code from} and 1 at {@code to}, heights relative to sea level, linear between and clamped
     * outside; {@code from} above {@code to} prefers lower ground.
     */
    record GroundHeight(int from, int to, double weight) implements Score {
        @Override
        public double value(Sample sample) {
            int height = sample.groundHeight() - sample.seaLevel();
            return Mth.clamp((height - from) / (double) (to - from), 0, 1);
        }

        @Override
        public boolean judgesSurface() {
            return true;
        }
    }

    static Score parse(JsonObject json, Function<JsonElement, BiomeSet> biomes) {
        String type = GsonHelper.getAsString(json, "type");
        double weight = GsonHelper.getAsDouble(json, "weight");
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
            default -> throw new JsonSyntaxException("Unknown Score type " + type);
        };
    }
}
