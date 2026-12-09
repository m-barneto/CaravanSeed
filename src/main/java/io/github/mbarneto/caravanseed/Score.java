package io.github.mbarneto.caravanseed;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonSyntaxException;
import java.util.function.Function;
import net.minecraft.util.GsonHelper;
import net.minecraft.util.Mth;

/** One weighted measure of how desirable a location is, judged from that location's Survey alone. */
public sealed interface Score {
    /** Any number: 0 has no effect, a negative weight is a penalty. */
    double weight();

    /** From 0 to 1. */
    double value(Survey survey);

    /** Whether this can judge a Sighting, which holds no biomes beneath; fixed by the kind. */
    boolean judgesSighting();

    record SurfaceBiome(BiomeSet biomes, double weight) implements Score {
        @Override
        public double value(Survey survey) {
            return biomes.contains(survey.surfaceBiome()) ? 1 : 0;
        }

        @Override
        public boolean judgesSighting() {
            return true;
        }
    }

    /**
     * 0 at {@code from} and 1 at {@code to}, heights relative to sea level, linear between and clamped
     * outside; {@code from} above {@code to} prefers lower ground.
     */
    record GroundHeight(int from, int to, double weight) implements Score {
        @Override
        public double value(Survey survey) {
            int height = survey.groundHeight() - survey.seaLevel();
            return Mth.clamp((height - from) / (double) (to - from), 0, 1);
        }

        @Override
        public boolean judgesSighting() {
            return true;
        }
    }

    /**
     * 1 at the centre of the Survey's Region, falling linearly with straight-line distance to 0 at the inner
     * edge of the Region Margin, and 0 beyond.
     */
    record RegionCentre(double weight) implements Score {
        @Override
        public double value(Survey survey) {
            Region region = survey.region();
            int half = region.grid().size() / 2;
            double distance = Math.hypot(survey.x() - (region.minBlockX() + half), survey.z() - (region.minBlockZ() + half));
            return Mth.clamp(1 - distance / (half - region.grid().margin()), 0, 1);
        }

        @Override
        public boolean judgesSighting() {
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
            case "region_centre" -> new RegionCentre(weight);
            default -> throw new JsonSyntaxException("Unknown Score type " + type);
        };
    }
}
