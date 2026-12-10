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

    /** A Score that can judge a Sighting, which holds no biomes beneath; fixed by the kind. */
    sealed interface JudgesSighting extends Score {
        double value(Sighting sighting);

        @Override
        default double value(Survey survey) {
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
     * 1 at the centre of the Sighting's Region, falling linearly with straight-line distance to 0 at the inner
     * edge of the Region Margin, and 0 beyond.
     */
    record RegionCentre(double weight) implements JudgesSighting {
        @Override
        public double value(Sighting sighting) {
            Region region = sighting.region();
            int half = region.grid().size() / 2;
            double dx = sighting.x() - (region.minBlockX() + half);
            double dz = sighting.z() - (region.minBlockZ() + half);
            double distance = Math.sqrt(dx * dx + dz * dz);
            return Mth.clamp(1 - distance / (half - region.grid().margin()), 0, 1);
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
