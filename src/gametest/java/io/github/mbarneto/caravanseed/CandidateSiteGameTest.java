package io.github.mbarneto.caravanseed;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import net.minecraft.core.BlockPos;
import net.minecraft.gametest.framework.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.neoforged.neoforge.gametest.GameTestHolder;
import net.neoforged.neoforge.gametest.PrefixGameTestTemplate;

@GameTestHolder("caravanseed")
@PrefixGameTestTemplate(false)
public final class CandidateSiteGameTest {
    private static final RegionGrid GRID = new RegionGrid(512, 64, 32);

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void aBlocksRegionIsFoundByFloorDivision(GameTestHelper helper) {
        helper.assertValueEqual(GRID.regionAt(0, 0), new Region(GRID, 0, 0), "origin");
        helper.assertValueEqual(GRID.regionAt(511, 512), new Region(GRID, 0, 1), "edges");
        helper.assertValueEqual(GRID.regionAt(-1, -1), new Region(GRID, -1, -1), "just below the origin");
        helper.assertValueEqual(GRID.regionAt(-512, -513), new Region(GRID, -1, -2), "negative edges");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void regionGridRejectsInvalidSettings(GameTestHelper helper) {
        List<int[]> invalid = List.of(
                new int[] {500, 64, 32},
                new int[] {0, 0, 32},
                new int[] {512, 256, 32},
                new int[] {512, -1, 32},
                new int[] {512, 64, 24},
                new int[] {512, 64, 1024},
                new int[] {512, 64, 0});
        for (int[] settings : invalid) {
            try {
                new RegionGrid(settings[0], settings[1], settings[2]);
                helper.fail(Arrays.toString(settings) + " was accepted");
            } catch (IllegalArgumentException expected) {
            }
        }
        new RegionGrid(512, 255, 512);
        new RegionGrid(2, 0, 1);
        new RegionGrid(512, 64, 4);
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void exactTiesGoToTheLowestXThenZOutsideTheMargin(GameTestHelper helper) {
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(GRID);
        Region region = new Region(GRID, -1, -1);

        CandidateSite site = RegionSearch.of(region, surveyor, new ConstraintsAndScores(List.of(), List.of())).candidateSite().orElseThrow();

        int ground = surveyor.sight(-432, -432).groundHeight();
        helper.assertValueEqual(site, new CandidateSite(region, new BlockPos(-432, ground, -432), 0.0), "Candidate Site");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void regionCentreAlonePutsTheSiteNearTheCentreWhateverWasSearchedBefore(GameTestHelper helper) {
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(GRID);
        ConstraintsAndScores centre = new ConstraintsAndScores(List.of(), List.of(new Score.RegionCentre(1)));
        Region region = new Region(GRID, 3, -2);

        CandidateSite first = RegionSearch.of(region, surveyor, centre).candidateSite().orElseThrow();
        RegionSearch.of(new Region(GRID, 2, -2), surveyor, centre);
        CandidateSite again = RegionSearch.of(region, surveyor, centre).candidateSite().orElseThrow();

        int ground = surveyor.sight(1776, -784).groundHeight();
        helper.assertValueEqual(first, new CandidateSite(region, new BlockPos(1776, ground, -784), 1 - Math.sqrt(512) / 192), "Candidate Site");
        helper.assertValueEqual(again, first, "the same site after searching another Region");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void aRegionSearchRecordsEverySightingAndASurveyAtEachPassingOne(GameTestHelper helper) {
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(GRID);

        RegionSearch search = RegionSearch.of(new Region(GRID, 0, 0), surveyor, new ConstraintsAndScores(List.of(), List.of(new Score.RegionCentre(1))));

        helper.assertValueEqual(search.sightings().size(), 144, "Sightings, 12 by 12 outside the margin");
        helper.assertValueEqual(search.surveys().size(), (int) search.sightings().stream().filter(s -> !s.sighting().biomeTie()).count(), "a Survey at every Sighting without a Biome Tie");
        helper.assertValueEqual(search.surveys().getFirst().survey().sighting().x(), 80, "first Survey x");
        helper.assertValueEqual(search.surveys().getFirst().survey().sighting().z(), 80, "first Survey z");
        helper.assertTrue(search.surveys().stream().allMatch(s -> s.ruledOutBy().isEmpty()), "no Constraint rules a Survey out");
        // The four Sightings around the centre tie, so the one at the lowest x, then z, wins.
        CandidateSite site = search.candidateSite().orElseThrow();
        helper.assertValueEqual(site.pos().getX(), 240, "Candidate Site x");
        helper.assertValueEqual(site.pos().getZ(), 240, "Candidate Site z");
        helper.assertValueEqual(site.siteScore(), 1 - Math.sqrt(512) / 192, "Site Score");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void aRegionSearchNamesTheConstraintThatRuledEachSightingOut(GameTestHelper helper) {
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(GRID);
        Constraint anywhere = new Constraint.GroundHeight(-10_000, 10_000);
        Constraint nowhere = new Constraint.GroundHeight(10_000, 10_000);

        RegionSearch search = RegionSearch.of(new Region(GRID, 0, 0), surveyor, new ConstraintsAndScores(List.of(anywhere, nowhere, nowhere), List.of()));

        helper.assertTrue(search.sightings().stream().allMatch(c -> c.ruledOutBy().equals(Optional.of(nowhere))), "ruled out by nowhere");
        helper.assertValueEqual(search.surveys(), List.of(), "Surveys");
        helper.assertValueEqual(search.candidateSite(), Optional.empty(), "Candidate Site");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void aCellPartlyInsideTheMarginIsSightedWhenItsCentreIsOutside(GameTestHelper helper) {
        RegionGrid grid = new RegionGrid(512, 72, 32);
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(grid);

        CandidateSite site = RegionSearch.of(new Region(grid, 0, 0), surveyor, new ConstraintsAndScores(List.of(), List.of())).candidateSite().orElseThrow();

        helper.assertValueEqual(site.pos().getX(), 80, "x");
        helper.assertValueEqual(site.pos().getZ(), 80, "z");
        helper.succeed();
    }
}
