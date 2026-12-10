package io.github.mbarneto.caravanseed;

import com.google.gson.JsonElement;
import com.google.gson.JsonParser;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import net.minecraft.core.Holder;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.Registries;
import net.minecraft.gametest.framework.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.tags.TagKey;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.Biomes;
import net.neoforged.neoforge.gametest.GameTestHolder;
import net.neoforged.neoforge.gametest.PrefixGameTestTemplate;

@GameTestHolder("caravanseed")
@PrefixGameTestTemplate(false)
public final class ConstraintsAndScoresGameTest {
    private static final int SEA_LEVEL = 63;
    private static final RegionGrid GRID = new RegionGrid(512, 4, 64, 32, 4);

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void surfaceBiomeConstraintJudgesTheSurfaceBiome(GameTestHelper helper) {
        ConstraintsAndScores data = parse(helper, Map.of(
                "not_ocean", "{\"type\": \"surface_biome\", \"not_in\": \"#minecraft:is_ocean\"}",
                "plains_or_forest", "{\"type\": \"surface_biome\", \"in\": [\"minecraft:plains\", \"minecraft:forest\"]}"), Map.of());

        helper.assertTrue(data.passes(survey(helper, Biomes.PLAINS, 70)), "plains passes");
        helper.assertFalse(data.passes(survey(helper, Biomes.DEEP_OCEAN, 70)), "an ocean fails not_in");
        helper.assertFalse(data.passes(survey(helper, Biomes.DESERT, 70)), "a desert fails in");
        helper.assertTrue(data.constraints().stream().allMatch(c -> c instanceof Constraint.JudgesSighting), "surface_biome judges a Sighting");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void biomeBeneathConstraintJudgesBiomesWithinItsDepthRange(GameTestHelper helper) {
        ConstraintsAndScores noDeepDark = parse(helper, Map.of("no_deep_dark",
                "{\"type\": \"biome_beneath\", \"not_in\": \"minecraft:deep_dark\", \"max_depth\": 40}"), Map.of());
        ConstraintsAndScores lushCaves = parse(helper, Map.of("lush_caves",
                "{\"type\": \"biome_beneath\", \"in\": \"minecraft:lush_caves\", \"min_depth\": 20}"), Map.of());
        Survey.Beneath deepDark30Down = new Survey.Beneath(biome(helper, Biomes.DEEP_DARK), 40);
        Survey.Beneath deepDark50Down = new Survey.Beneath(biome(helper, Biomes.DEEP_DARK), 20);
        Survey.Beneath lushCaves10Down = new Survey.Beneath(biome(helper, Biomes.LUSH_CAVES), 60);

        helper.assertFalse(noDeepDark.passes(survey(helper, Biomes.PLAINS, 70, deepDark30Down)), "deep dark 30 down fails");
        helper.assertTrue(noDeepDark.passes(survey(helper, Biomes.PLAINS, 70, deepDark50Down)), "deep dark 50 down is out of range");
        helper.assertTrue(noDeepDark.passes(survey(helper, Biomes.PLAINS, 70)), "nothing beneath passes not_in");
        helper.assertFalse(lushCaves.passes(survey(helper, Biomes.PLAINS, 70, lushCaves10Down)), "lush caves 10 down is out of range");
        helper.assertFalse(lushCaves.passes(survey(helper, Biomes.PLAINS, 70, lushCaves10Down, deepDark50Down)),
                "only lush caves count for in");
        helper.assertTrue(lushCaves.passes(survey(helper, Biomes.PLAINS, 70, new Survey.Beneath(biome(helper, Biomes.LUSH_CAVES), 30))),
                "lush caves 40 down passes");
        helper.assertFalse(noDeepDark.constraints().getFirst() instanceof Constraint.JudgesSighting, "biome_beneath needs a full Survey");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void groundHeightConstraintKeepsGroundWithinMinAndMaxOfSeaLevel(GameTestHelper helper) {
        ConstraintsAndScores data = parse(helper, Map.of("lowland",
                "{\"type\": \"ground_height\", \"min\": 1, \"max\": 20}"), Map.of());

        helper.assertFalse(data.passes(survey(helper, Biomes.PLAINS, SEA_LEVEL)), "ground at sea level fails min 1");
        helper.assertTrue(data.passes(survey(helper, Biomes.PLAINS, SEA_LEVEL + 1)), "min is inclusive");
        helper.assertTrue(data.passes(survey(helper, Biomes.PLAINS, SEA_LEVEL + 20)), "max is inclusive");
        helper.assertFalse(data.passes(survey(helper, Biomes.PLAINS, SEA_LEVEL + 21)), "above max fails");
        helper.assertTrue(data.constraints().getFirst() instanceof Constraint.JudgesSighting, "ground_height judges a Sighting");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void siteScoreIsTheWeightedSumOfSurfaceBiomeScores(GameTestHelper helper) {
        ConstraintsAndScores data = parse(helper, Map.of(), Map.of(
                "likes_plains", "{\"type\": \"surface_biome\", \"biomes\": \"minecraft:plains\", \"weight\": 2.5}",
                "dislikes_forests", "{\"type\": \"surface_biome\", \"biomes\": \"#minecraft:is_forest\", \"weight\": -1}",
                "ignores_plains", "{\"type\": \"surface_biome\", \"biomes\": \"minecraft:plains\", \"weight\": 0}"));

        helper.assertValueEqual(data.siteScore(survey(helper, Biomes.PLAINS, 70)), 2.5, "plains");
        helper.assertValueEqual(data.siteScore(survey(helper, Biomes.FOREST, 70)), -1.0, "forest");
        helper.assertValueEqual(data.siteScore(survey(helper, Biomes.DESERT, 70)), 0.0, "desert");
        helper.assertTrue(data.scores().stream().allMatch(s -> s instanceof Score.JudgesSighting), "surface_biome judges a Sighting");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void groundHeightScoreRisesLinearlyFromFromToTo(GameTestHelper helper) {
        ConstraintsAndScores higher = parse(helper, Map.of(), Map.of("higher",
                "{\"type\": \"ground_height\", \"from\": 0, \"to\": 40, \"weight\": 1}"));
        ConstraintsAndScores lower = parse(helper, Map.of(), Map.of("lower",
                "{\"type\": \"ground_height\", \"from\": 40, \"to\": 0, \"weight\": 1}"));

        helper.assertValueEqual(higher.siteScore(survey(helper, Biomes.PLAINS, SEA_LEVEL - 5)), 0.0, "below from");
        helper.assertValueEqual(higher.siteScore(survey(helper, Biomes.PLAINS, SEA_LEVEL + 10)), 0.25, "a quarter of the way");
        helper.assertValueEqual(higher.siteScore(survey(helper, Biomes.PLAINS, SEA_LEVEL + 50)), 1.0, "above to");
        helper.assertValueEqual(lower.siteScore(survey(helper, Biomes.PLAINS, SEA_LEVEL + 10)), 0.75, "from above to prefers lower ground");
        helper.assertTrue(higher.scores().getFirst() instanceof Score.JudgesSighting, "ground_height judges a Sighting");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void regionCentreScoreFallsFromTheCentreToTheMarginsInnerEdge(GameTestHelper helper) {
        ConstraintsAndScores data = parse(helper, Map.of(), Map.of("centre", "{\"type\": \"region_centre\", \"weight\": 1}"));

        helper.assertValueEqual(data.siteScore(survey(helper, 256, 256)), 1.0, "centre");
        helper.assertValueEqual(data.siteScore(survey(helper, 256 + 96, 256)), 0.5, "halfway to the margin");
        helper.assertValueEqual(data.siteScore(survey(helper, 256 - 192, 256)), 0.0, "margin's inner edge");
        helper.assertValueEqual(data.siteScore(survey(helper, 64, 64)), 0.0, "corner beyond the inner edge");
        helper.assertValueEqual(data.siteScore(survey(helper, -256, -256 + 96)), 0.5, "halfway in a negative Region");
        helper.assertTrue(data.scores().getFirst() instanceof Score.JudgesSighting, "region_centre judges a Sighting");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void aSightingIsJudgedOnlyByTheRulesThatCanJudgeIt(GameTestHelper helper) {
        ConstraintsAndScores data = parse(helper,
                Map.of(
                        "not_ocean", "{\"type\": \"surface_biome\", \"not_in\": \"#minecraft:is_ocean\"}",
                        "lush_caves", "{\"type\": \"biome_beneath\", \"in\": \"minecraft:lush_caves\"}"),
                Map.of(
                        "likes_plains", "{\"type\": \"surface_biome\", \"biomes\": \"minecraft:plains\", \"weight\": 2.5}",
                        "higher", "{\"type\": \"ground_height\", \"from\": 0, \"to\": 40, \"weight\": 1}"));
        Sighting plains = survey(helper, Biomes.PLAINS, SEA_LEVEL + 10).sighting();

        helper.assertTrue(data.passes(plains), "plains passes, the biome_beneath Constraint waiting for a Survey");
        helper.assertFalse(data.passes(new Survey(plains, List.of(), false)), "the Survey of the same location fails biome_beneath");
        helper.assertFalse(data.passes(survey(helper, Biomes.DEEP_OCEAN, SEA_LEVEL + 10).sighting()), "an ocean fails");
        helper.assertValueEqual(data.estimate(plains), 2.75, "Estimate");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void disabledEntriesAreLeftOut(GameTestHelper helper) {
        ConstraintsAndScores data = parse(helper,
                Map.of("not_ocean", "{\"enabled\": false}"),
                Map.of("likes_plains", "{\"type\": \"surface_biome\", \"biomes\": \"minecraft:plains\", \"weight\": 1, \"enabled\": false}"));

        helper.assertValueEqual(data, new ConstraintsAndScores(List.of(), List.of()), "data");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void invalidEntriesFailNamingTheEntry(GameTestHelper helper) {
        Map<String, String> invalid = Map.of(
                "unknown_kind", "{\"type\": \"near_village\"}",
                "unknown_biome", "{\"type\": \"surface_biome\", \"in\": \"minecraft:candy_land\"}",
                "unknown_tag", "{\"type\": \"surface_biome\", \"in\": \"#minecraft:is_candy\"}",
                "both_in_and_not_in", "{\"type\": \"surface_biome\", \"in\": \"minecraft:plains\", \"not_in\": \"minecraft:forest\"}",
                "not_an_object", "[]");
        invalid.forEach((name, text) -> {
            try {
                parse(helper, Map.of(name, text), Map.of());
                helper.fail(name + " loaded");
            } catch (IllegalArgumentException e) {
                helper.assertTrue(e.getMessage().contains("test:" + name), name + " is named in: " + e.getMessage());
            }
        });
        try {
            parse(helper, Map.of(), Map.of("weightless", "{\"type\": \"surface_biome\", \"biomes\": \"minecraft:plains\"}"));
            helper.fail("a Score without a weight loaded");
        } catch (IllegalArgumentException e) {
            helper.assertTrue(e.getMessage().contains("test:weightless"), "weightless is named in: " + e.getMessage());
        }
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void builtInDefaultsAreInForce(GameTestHelper helper) {
        ConstraintsAndScores data = ConstraintsAndScores.inForce();

        helper.assertTrue(data.passes(survey(helper, Biomes.PLAINS, SEA_LEVEL + 1)), "plains above sea level passes");
        helper.assertFalse(data.passes(survey(helper, Biomes.WARM_OCEAN, SEA_LEVEL + 1)), "an ocean fails");
        helper.assertFalse(data.passes(survey(helper, Biomes.FROZEN_RIVER, SEA_LEVEL + 1)), "a river fails");
        helper.assertFalse(data.passes(survey(helper, Biomes.PLAINS, SEA_LEVEL)), "ground at sea level fails");
        helper.assertValueEqual(data.siteScore(survey(helper, 256, 256)), 1.0, "region_centre with weight 1 at the centre");
        helper.succeed();
    }

    private static ConstraintsAndScores parse(GameTestHelper helper, Map<String, String> constraints, Map<String, String> scores) {
        Registry<Biome> biomes = helper.getLevel().registryAccess().registryOrThrow(Registries.BIOME);
        return ConstraintsAndScores.parse(
                json(constraints), json(scores), biomes, biomes.getTagNames().map(TagKey::location).collect(Collectors.toSet()));
    }

    private static Map<ResourceLocation, JsonElement> json(Map<String, String> files) {
        Map<ResourceLocation, JsonElement> json = new HashMap<>();
        files.forEach((name, text) -> json.put(ResourceLocation.fromNamespaceAndPath("test", name), JsonParser.parseString(text)));
        return json;
    }

    private static Survey survey(GameTestHelper helper, ResourceKey<Biome> surface, int groundHeight, Survey.Beneath... beneath) {
        return new Survey(new Sighting(GRID.regionAt(0, 0), 0, 0, groundHeight, SEA_LEVEL, biome(helper, surface), false), List.of(beneath), false);
    }

    private static Survey survey(GameTestHelper helper, int x, int z) {
        return new Survey(new Sighting(GRID.regionAt(x, z), x, z, SEA_LEVEL + 1, SEA_LEVEL, biome(helper, Biomes.PLAINS), false), List.of(), false);
    }

    private static Holder<Biome> biome(GameTestHelper helper, ResourceKey<Biome> key) {
        return helper.getLevel().registryAccess().registryOrThrow(Registries.BIOME).getHolderOrThrow(key);
    }
}
