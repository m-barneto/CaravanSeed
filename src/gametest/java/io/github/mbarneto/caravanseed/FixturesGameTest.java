package io.github.mbarneto.caravanseed;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;
import net.minecraft.core.Holder;
import net.minecraft.core.QuartPos;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.Registries;
import net.minecraft.gametest.framework.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.tags.TagKey;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.Climate;
import net.minecraft.world.level.biome.MultiNoiseBiomeSourceParameterLists;
import net.neoforged.fml.loading.FMLPaths;
import net.neoforged.neoforge.gametest.GameTestHolder;
import net.neoforged.neoforge.gametest.PrefixGameTestTemplate;

/**
 * Writes the exact-match fixtures the Site Map Viewer must reproduce (ADR-0005) to the directory named by the
 * {@code caravanseed.fixtures} system property. The format is described in {@code fixtures/README.md}.
 */
@GameTestHolder("caravanseed")
@PrefixGameTestTemplate(false)
public final class FixturesGameTest {
    private static final Gson GSON = new Gson();
    private static final Gson PRETTY_GSON = new GsonBuilder().setPrettyPrinting().create();
    private static final List<Long> SEEDS = List.of(0L, 12345L, -4172144997902289642L);
    private static final List<RegionGrid> GRIDS = List.of(new RegionGrid(512, 32), new RegionGrid(256, 32));
    private static final int POINTS_ACROSS = 33;
    // Not a multiple of 4, so the points fall at every offset within a biome cell.
    private static final int POINT_SPACING = 67;
    // Chosen so that each one is the first to rule out some locations near the origin.
    private static final Map<String, String> CONSTRAINTS = new TreeMap<>(Map.of(
            "not_too_deep", "{\"type\": \"ground_height\", \"min\": -8}",
            "not_ocean", "{\"type\": \"surface_biome\", \"not_in\": \"#minecraft:is_ocean\"}",
            "no_shallow_lush_caves", "{\"type\": \"biome_beneath\", \"not_in\": \"minecraft:lush_caves\", \"max_depth\": 40}"));
    private static final Map<String, String> SCORES = new TreeMap<>(Map.of(
            "region_edge", "{\"type\": \"region_edge\", \"note\": \"Keeps Candidate Sites apart: away from the Region edge.\", \"max_distance\": 64, \"weight\": 1}",
            "low_ground", "{\"type\": \"ground_height\", \"note\": \"Lower ground near sea level.\", \"from\": 64, \"to\": 0, \"weight\": 0.5}",
            "forest", "{\"type\": \"surface_biome\", \"note\": \"Wood and food: the site itself is in a forest.\", \"biomes\": \"#minecraft:is_forest\", \"weight\": 0.25}",
            "near_ocean", "{\"type\": \"water_distance\", \"note\": \"Fishing: an ocean close by.\", \"biomes\": \"#minecraft:is_ocean\", \"max_distance\": 96, \"weight\": 0.5}",
            "flat_ground", "{\"type\": \"flat_ground\", \"note\": \"Room to build: level ground around the site.\", \"radius\": 8, \"tolerance\": 6, \"weight\": 0.5}"));

    // Its own template namespace lets the runs under other Tectonic settings run only this test.
    @GameTest(template = "empty")
    public static void writeWorldGenFixtures(GameTestHelper helper) throws IOException, ReflectiveOperationException {
        Path dir = fixturesDir();
        Files.copy(FMLPaths.CONFIGDIR.get().resolve("tectonic.json"), dir.resolve("tectonic.json"), StandardCopyOption.REPLACE_EXISTING);
        write(dir.resolve("overworld_biome_table.json"), biomeTable(helper));
        Registry<Biome> biomes = helper.getLevel().registryAccess().registryOrThrow(Registries.BIOME);
        Files.writeString(dir.resolve("biomes.json"), PRETTY_GSON.toJson(biomesAndTags(biomes)) + "\n");

        for (long seed : SEEDS) {
            bindFastNoiseConfigs(helper, seed);
            SurveyorGameTest.Overworld overworld = SurveyorGameTest.Overworld.of(helper, seed);
            JsonObject fixture = seedFixture(overworld, seed);

            Surveyor surveyor = overworld.surveyor(GRIDS.getFirst());
            Climate.Sampler sampler = overworld.randomState().sampler();
            JsonArray points = new JsonArray();
            int first = -(POINTS_ACROSS / 2) * POINT_SPACING;
            for (int i = 0; i < POINTS_ACROSS; i++) {
                for (int j = 0; j < POINTS_ACROSS; j++) {
                    Sighting sighting = surveyor.sight(first + i * POINT_SPACING, first + j * POINT_SPACING);
                    Climate.TargetPoint climate = sampler.sample(
                            QuartPos.fromBlock(sighting.x()), QuartPos.fromBlock(sighting.groundHeight()), QuartPos.fromBlock(sighting.z()));
                    JsonObject point = sighting(sighting, sighting.biomeTie());
                    point.add("climate", GSON.toJsonTree(new long[] {
                            climate.temperature(), climate.humidity(), climate.continentalness(),
                            climate.erosion(), climate.depth(), climate.weirdness()}));
                    points.add(point);
                }
            }
            fixture.add("points", points);
            write(dir.resolve("seed_" + seed + ".json"), fixture);
        }
        bindFastNoiseConfigs(helper, helper.getLevel().getSeed());
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void writeRegionSearchFixtures(GameTestHelper helper) throws IOException, ReflectiveOperationException {
        Path dir = fixturesDir();
        Registry<Biome> biomes = helper.getLevel().registryAccess().registryOrThrow(Registries.BIOME);
        Map<ResourceLocation, JsonElement> constraintFiles = fixtureFiles(CONSTRAINTS);
        Map<ResourceLocation, JsonElement> scoreFiles = fixtureFiles(SCORES);
        Set<ResourceLocation> biomeTags = biomes.getTagNames().map(TagKey::location).collect(Collectors.toSet());
        List<Constraint> constraints = new ArrayList<>();
        Map<Constraint, ResourceLocation> constraintIds = new IdentityHashMap<>();
        constraintFiles.forEach((id, json) -> {
            for (Constraint constraint : ConstraintsAndScores.parse(Map.of(id, json), Map.of(), biomes, biomeTags).constraints()) {
                constraints.add(constraint);
                constraintIds.put(constraint, id);
            }
        });
        ConstraintsAndScores data = new ConstraintsAndScores(
                List.copyOf(constraints), ConstraintsAndScores.parse(Map.of(), scoreFiles, biomes, biomeTags).scores());
        JsonObject constraintsAndScores = new JsonObject();
        constraintsAndScores.add("constraints", GSON.toJsonTree(constraintFiles));
        constraintsAndScores.add("scores", GSON.toJsonTree(scoreFiles));
        write(dir.resolve("constraints_and_scores.json"), constraintsAndScores);

        for (long seed : SEEDS) {
            bindFastNoiseConfigs(helper, seed);
            SurveyorGameTest.Overworld overworld = SurveyorGameTest.Overworld.of(helper, seed);
            JsonObject fixture = seedFixture(overworld, seed);
            JsonArray searches = new JsonArray();
            for (RegionGrid grid : GRIDS) {
                Surveyor gridSurveyor = overworld.surveyor(grid);
                for (int rx = -1; rx <= 0; rx++) {
                    for (int rz = -1; rz <= 0; rz++) {
                        searches.add(regionSearch(RegionSearch.of(new Region(grid, rx, rz), gridSurveyor, data, 0), constraintIds));
                    }
                }
            }
            fixture.add("region_searches", searches);
            write(dir.resolve("region_searches_seed_" + seed + ".json"), fixture);
        }
        bindFastNoiseConfigs(helper, helper.getLevel().getSeed());
        helper.succeed();
    }

    private static Path fixturesDir() throws IOException {
        return Files.createDirectories(Path.of(System.getProperty("caravanseed.fixtures")));
    }

    private static JsonObject seedFixture(SurveyorGameTest.Overworld overworld, long seed) {
        JsonObject fixture = new JsonObject();
        fixture.addProperty("seed", Long.toString(seed));
        fixture.addProperty("sea_level", overworld.generator().getSeaLevel());
        return fixture;
    }

    // Lithostitched seeds its fast noises once, from the server's seed, so each fixture seed must rebind them.
    private static void bindFastNoiseConfigs(GameTestHelper helper, long seed) throws ReflectiveOperationException {
        ResourceKey<Registry<Object>> fastNoiseConfigs = ResourceKey.createRegistryKey(ResourceLocation.fromNamespaceAndPath("lithostitched", "fast_noise_config"));
        for (Object config : helper.getLevel().registryAccess().registryOrThrow(fastNoiseConfigs)) {
            config.getClass().getMethod("bind", long.class).invoke(config, seed);
        }
    }

    private static JsonObject biomeTable(GameTestHelper helper) {
        JsonArray entries = new JsonArray();
        helper.getLevel().registryAccess()
                .registryOrThrow(Registries.MULTI_NOISE_BIOME_SOURCE_PARAMETER_LIST)
                .getOrThrow(MultiNoiseBiomeSourceParameterLists.OVERWORLD)
                .parameters()
                .values()
                .forEach(entry -> {
                    Climate.ParameterPoint p = entry.getFirst();
                    JsonObject json = new JsonObject();
                    json.addProperty("biome", entry.getSecond().getRegisteredName());
                    json.add("temperature", parameter(p.temperature()));
                    json.add("humidity", parameter(p.humidity()));
                    json.add("continentalness", parameter(p.continentalness()));
                    json.add("erosion", parameter(p.erosion()));
                    json.add("depth", parameter(p.depth()));
                    json.add("weirdness", parameter(p.weirdness()));
                    json.addProperty("offset", p.offset());
                    entries.add(json);
                });
        JsonObject table = new JsonObject();
        table.add("entries", entries);
        return table;
    }

    private static JsonElement parameter(Climate.Parameter parameter) {
        return GSON.toJsonTree(new long[] {parameter.min(), parameter.max()});
    }

    private static Map<ResourceLocation, JsonElement> fixtureFiles(Map<String, String> files) {
        Map<ResourceLocation, JsonElement> json = new TreeMap<>();
        files.forEach((name, text) -> json.put(ResourceLocation.fromNamespaceAndPath("fixture", name), JsonParser.parseString(text)));
        return json;
    }

    private static JsonObject regionSearch(RegionSearch search, Map<Constraint, ResourceLocation> constraintIds) {
        RegionGrid grid = search.region().grid();
        JsonObject json = new JsonObject();
        JsonObject gridJson = new JsonObject();
        gridJson.addProperty("size", grid.size());
        gridJson.addProperty("coarse_spacing", grid.coarseSpacing());
        json.add("grid", gridJson);
        json.add("region", GSON.toJsonTree(new int[] {search.region().x(), search.region().z()}));
        JsonArray sightings = new JsonArray();
        for (RegionSearch.JudgedSighting coarse : search.sightings()) {
            JsonObject sighting = sighting(coarse.sighting(), coarse.sighting().biomeTie());
            sighting.add("ruled_out_by", ruledOutBy(coarse.ruledOutBy(), constraintIds));
            sightings.add(sighting);
        }
        json.add("sightings", sightings);
        JsonArray surveys = new JsonArray();
        for (RegionSearch.JudgedSurvey fine : search.surveys()) {
            JsonObject survey = sighting(fine.survey().sighting(), fine.survey().biomeTie());
            JsonArray beneath = new JsonArray();
            for (Survey.Beneath b : fine.survey().beneath()) {
                JsonObject below = new JsonObject();
                below.addProperty("biome", b.biome().getRegisteredName());
                below.addProperty("highest_y", b.highestY());
                beneath.add(below);
            }
            survey.add("beneath", beneath);
            survey.add("ruled_out_by", ruledOutBy(fine.ruledOutBy(), constraintIds));
            survey.addProperty("site_score", fine.siteScore());
            surveys.add(survey);
        }
        json.add("surveys", surveys);
        json.add("candidate_site", search.candidateSite().<JsonElement>map(site -> {
            JsonObject candidate = new JsonObject();
            candidate.addProperty("x", site.pos().getX());
            candidate.addProperty("y", site.pos().getY());
            candidate.addProperty("z", site.pos().getZ());
            candidate.addProperty("site_score", site.siteScore());
            return candidate;
        }).orElse(JsonNull.INSTANCE));
        return json;
    }

    private static JsonObject sighting(Sighting sighting, boolean biomeTie) {
        JsonObject json = new JsonObject();
        json.addProperty("x", sighting.x());
        json.addProperty("z", sighting.z());
        json.addProperty("ground", sighting.groundHeight());
        json.addProperty("biome", sighting.surfaceBiome().getRegisteredName());
        json.addProperty("biome_tie", biomeTie);
        return json;
    }

    private static JsonObject biomesAndTags(Registry<Biome> biomes) {
        JsonObject json = new JsonObject();
        json.add("biomes", GSON.toJsonTree(biomes.keySet().stream().map(ResourceLocation::toString).sorted().toList()));
        Map<String, List<String>> tags = new TreeMap<>();
        biomes.getTags().forEach(tag -> tags.put(
                tag.getFirst().location().toString(),
                tag.getSecond().stream().map(Holder::getRegisteredName).sorted().toList()));
        json.add("tags", GSON.toJsonTree(tags));
        return json;
    }

    private static JsonElement ruledOutBy(Optional<Constraint> constraint, Map<Constraint, ResourceLocation> constraintIds) {
        return constraint.<JsonElement>map(c -> GSON.toJsonTree(Objects.requireNonNull(constraintIds.get(c)).toString())).orElse(JsonNull.INSTANCE);
    }

    private static void write(Path file, JsonObject json) throws IOException {
        Files.writeString(file, format(json, 0, "") + "\n");
    }

    // Arrays of objects, down to the Sightings and Surveys of a Region Search, take one entry per line.
    private static String format(JsonElement json, int arrays, String indent) {
        if (arrays < 2 && json instanceof JsonArray array && !array.isEmpty() && array.get(0).isJsonObject()) {
            String inner = indent + "  ";
            return array.asList().stream()
                    .map(e -> inner + format(e, arrays + 1, inner))
                    .collect(Collectors.joining(",\n", "[\n", "\n" + indent + "]"));
        }
        if (json instanceof JsonObject object) {
            return object.entrySet().stream()
                    .map(e -> GSON.toJson(e.getKey()) + ": " + format(e.getValue(), arrays, indent))
                    .collect(Collectors.joining(", ", "{", "}"));
        }
        return GSON.toJson(json);
    }
}
