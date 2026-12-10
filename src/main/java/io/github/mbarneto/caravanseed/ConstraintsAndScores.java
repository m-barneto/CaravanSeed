package io.github.mbarneto.caravanseed;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import com.mojang.datafixers.util.Pair;
import java.io.IOException;
import java.io.Reader;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Function;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.FileToIdConverter;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.packs.resources.Resource;
import net.minecraft.server.packs.resources.ResourceManager;
import net.minecraft.server.packs.resources.SimplePreparableReloadListener;
import net.minecraft.util.GsonHelper;
import net.minecraft.util.profiling.ProfilerFiller;
import net.minecraft.world.level.biome.Biome;
import net.neoforged.neoforge.common.conditions.ICondition;

/** The Constraints and Scores loaded from datapack data; every one of them applies. */
public record ConstraintsAndScores(List<Constraint> constraints, List<Score> scores) {
    private static volatile ConstraintsAndScores inForce = new ConstraintsAndScores(List.of(), List.of());
    private static volatile ConstraintsAndScores loaded = inForce;

    /** The data from the last successful load. */
    public static ConstraintsAndScores inForce() {
        return inForce;
    }

    /** Called once the whole reload has succeeded, so a reload that fails after this data loaded keeps the old data. */
    static void putLoadedInForce() {
        inForce = loaded;
    }

    public boolean passes(Survey survey) {
        return ruledOutBy(survey).isEmpty();
    }

    /** The first Constraint, in order, that {@code survey} fails. */
    public Optional<Constraint> ruledOutBy(Survey survey) {
        return constraints.stream().filter(c -> !c.test(survey)).findFirst();
    }

    public double siteScore(Survey survey, Surroundings surroundings) {
        double siteScore = 0;
        for (Score score : scores) {
            siteScore += score.weight() * score.value(survey, surroundings);
        }
        return siteScore;
    }

    /** Whether {@code sighting} passes every Constraint that can judge a Sighting. */
    public boolean passes(Sighting sighting) {
        return ruledOutBy(sighting).isEmpty();
    }

    /** The first Constraint, in order, that can judge a Sighting and that {@code sighting} fails. */
    public Optional<Constraint> ruledOutBy(Sighting sighting) {
        return constraints.stream().filter(c -> c instanceof Constraint.JudgesSighting j && !j.test(sighting)).findFirst();
    }

    /** The weighted sum of every Score that can judge a Sighting; never a Candidate Site's Site Score. */
    public double estimate(Sighting sighting) {
        double estimate = 0;
        for (Score score : scores) {
            if (score instanceof Score.JudgesSighting judge) {
                estimate += judge.weight() * judge.value(sighting);
            }
        }
        return estimate;
    }

    /** Fails on any invalid entry; an entry with {@code "enabled": false} is left out. Entries keep the maps' order. */
    static ConstraintsAndScores parse(
            Map<ResourceLocation, JsonElement> constraints,
            Map<ResourceLocation, JsonElement> scores,
            Registry<Biome> biomes,
            Set<ResourceLocation> biomeTags) {
        Function<JsonElement, BiomeSet> biomeSets = json -> BiomeSet.parse(json, biomes, biomeTags);
        return new ConstraintsAndScores(
                parse("Constraint", constraints, json -> Constraint.parse(json, biomeSets)),
                parse("Score", scores, json -> Score.parse(json, biomeSets)));
    }

    private static <T> List<T> parse(String kind, Map<ResourceLocation, JsonElement> entries, Function<JsonObject, T> parser) {
        List<T> parsed = new ArrayList<>();
        entries.forEach((id, json) -> {
            try {
                JsonObject object = GsonHelper.convertToJsonObject(json, kind);
                if (GsonHelper.getAsBoolean(object, "enabled", true)) {
                    parsed.add(parser.apply(object));
                }
            } catch (RuntimeException e) {
                throw new IllegalArgumentException("Invalid " + kind + " " + id + ": " + e.getMessage(), e);
            }
        });
        return List.copyOf(parsed);
    }

    /**
     * Loads {@code data/<namespace>/caravanseed/constraint/*.json} and {@code .../score/*.json}. Any invalid
     * file fails the whole load, which keeps the server from starting or, on {@code /reload}, keeps the
     * previous data in force. Registry tags are not bound until the reload ends, so tags are checked against
     * the ones staged for it. Constraints and Scores are in order of ID.
     */
    static final class Loader extends SimplePreparableReloadListener<Pair<Map<ResourceLocation, JsonElement>, Map<ResourceLocation, JsonElement>>> {
        private final Registry<Biome> biomes;
        private final ICondition.IContext stagedTags;

        Loader(Registry<Biome> biomes, ICondition.IContext stagedTags) {
            this.biomes = biomes;
            this.stagedTags = stagedTags;
        }

        @Override
        protected Pair<Map<ResourceLocation, JsonElement>, Map<ResourceLocation, JsonElement>> prepare(ResourceManager resources, ProfilerFiller profiler) {
            return Pair.of(read(resources, "constraint"), read(resources, "score"));
        }

        @Override
        protected void apply(Pair<Map<ResourceLocation, JsonElement>, Map<ResourceLocation, JsonElement>> files, ResourceManager resources, ProfilerFiller profiler) {
            loaded = parse(files.getFirst(), files.getSecond(), biomes, stagedTags.getAllTags(Registries.BIOME).keySet());
        }

        private static Map<ResourceLocation, JsonElement> read(ResourceManager resources, String kind) {
            FileToIdConverter files = FileToIdConverter.json("caravanseed/" + kind);
            Map<ResourceLocation, JsonElement> read = new TreeMap<>();
            for (Map.Entry<ResourceLocation, Resource> file : files.listMatchingResources(resources).entrySet()) {
                try (Reader reader = file.getValue().openAsReader()) {
                    read.put(files.fileToId(file.getKey()), JsonParser.parseReader(reader));
                } catch (IOException | JsonParseException e) {
                    throw new IllegalArgumentException("Couldn't parse " + file.getKey() + " from " + file.getValue().sourcePackId(), e);
                }
            }
            return read;
        }
    }
}
