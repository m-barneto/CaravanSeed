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
    private static final RegionGrid GRID = new RegionGrid(512, 4, 64, 32, 4);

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
                new int[] {500, 4, 64, 32, 4},
                new int[] {0, 4, 0, 32, 4},
                new int[] {1, 1, 0, 1, 4},
                new int[] {512, 3, 64, 32, 4},
                new int[] {512, 1024, 64, 1024, 4},
                new int[] {512, 4, 256, 32, 4},
                new int[] {512, 4, -1, 32, 4},
                new int[] {512, 4, 64, 24, 4},
                new int[] {512, 8, 64, 4, 4},
                new int[] {512, 4, 64, 1024, 4},
                new int[] {512, 4, 64, 32, 0});
        for (int[] settings : invalid) {
            try {
                new RegionGrid(settings[0], settings[1], settings[2], settings[3], settings[4]);
                helper.fail(Arrays.toString(settings) + " was accepted");
            } catch (IllegalArgumentException expected) {
            }
        }
        new RegionGrid(512, 512, 255, 512, 1);
        new RegionGrid(2, 1, 0, 1, 1);
        new RegionGrid(512, 4, 64, 4, 4);
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void exactTiesGoToTheLowestXThenZOutsideTheMargin(GameTestHelper helper) {
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(GRID);
        Region region = new Region(GRID, -1, -1);

        CandidateSite site = RegionSearch.of(region, surveyor, new ConstraintsAndScores(List.of(), List.of())).candidateSite().orElseThrow();

        int ground = surveyor.sight(-448, -448).groundHeight();
        helper.assertValueEqual(site, new CandidateSite(region, new BlockPos(-448, ground, -448), 0.0), "Candidate Site");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void regionCentreAlonePutsTheSiteAtTheCentreWhateverWasSearchedBefore(GameTestHelper helper) {
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(GRID);
        ConstraintsAndScores centre = new ConstraintsAndScores(List.of(), List.of(new Score.RegionCentre(1)));
        Region region = new Region(GRID, 3, -2);

        CandidateSite first = RegionSearch.of(region, surveyor, centre).candidateSite().orElseThrow();
        RegionSearch.of(new Region(GRID, 2, -2), surveyor, centre);
        CandidateSite again = RegionSearch.of(region, surveyor, centre).candidateSite().orElseThrow();

        int ground = surveyor.sight(1792, -768).groundHeight();
        helper.assertValueEqual(first, new CandidateSite(region, new BlockPos(1792, ground, -768), 1.0), "Candidate Site");
        helper.assertValueEqual(again, first, "the same site after searching another Region");
        helper.succeed();
    }

    // The four coarse cells around the centre tie on their Estimate, so the one at the lowest x, then z, is
    // refined alone and the centre itself, in the next cell, is never Surveyed.
    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void onlyTheTopCoarseCellsAreRefined(GameTestHelper helper) {
        RegionGrid grid = new RegionGrid(512, 4, 64, 32, 1);
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(grid);
        Region region = new Region(grid, 0, 0);

        CandidateSite site = RegionSearch.of(region, surveyor, new ConstraintsAndScores(List.of(), List.of(new Score.RegionCentre(1)))).candidateSite().orElseThrow();

        helper.assertValueEqual(site.pos().getX(), 252, "x");
        helper.assertValueEqual(site.pos().getZ(), 252, "z");
        helper.assertValueEqual(site.siteScore(), 1 - Math.hypot(4, 4) / 192, "Site Score");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void aRegionSearchRecordsEverySightingTheRefinedCellAndItsSurveys(GameTestHelper helper) {
        RegionGrid grid = new RegionGrid(512, 4, 64, 32, 1);
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(grid);

        RegionSearch search = RegionSearch.of(new Region(grid, 0, 0), surveyor, new ConstraintsAndScores(List.of(), List.of(new Score.RegionCentre(1))));

        helper.assertValueEqual(search.sightings().size(), 144, "Sightings, 12 by 12 outside the margin");
        List<RegionSearch.JudgedSighting> refined = search.sightings().stream().filter(RegionSearch.JudgedSighting::refined).toList();
        helper.assertValueEqual(refined.size(), 1, "refined cells");
        helper.assertValueEqual(refined.getFirst().sighting().x(), 240, "refined cell x");
        helper.assertValueEqual(refined.getFirst().sighting().z(), 240, "refined cell z");
        helper.assertValueEqual(refined.getFirst().estimate(), 1 - Math.hypot(16, 16) / 192, "Estimate");
        helper.assertValueEqual(search.surveys().size(), 64, "Surveys across the refined cell");
        helper.assertTrue(search.surveys().stream().allMatch(s -> s.ruledOutBy().isEmpty()), "no Constraint rules a Survey out");
        helper.assertValueEqual(search.surveys().getLast().siteScore(), 1 - Math.hypot(4, 4) / 192, "Site Score at 252, 252");
        helper.assertValueEqual(search.candidateSite().orElseThrow().pos().getX(), 252, "Candidate Site x");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void aRegionSearchNamesTheConstraintThatRuledEachSightingOut(GameTestHelper helper) {
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(GRID);
        Constraint anywhere = new Constraint.GroundHeight(-10_000, 10_000);
        Constraint nowhere = new Constraint.GroundHeight(10_000, 10_000);

        RegionSearch search = RegionSearch.of(new Region(GRID, 0, 0), surveyor, new ConstraintsAndScores(List.of(anywhere, nowhere, nowhere), List.of()));

        helper.assertTrue(search.sightings().stream().allMatch(c -> c.ruledOutBy().equals(Optional.of(nowhere)) && !c.refined()), "ruled out by nowhere");
        helper.assertValueEqual(search.surveys(), List.of(), "Surveys");
        helper.assertValueEqual(search.candidateSite(), Optional.empty(), "Candidate Site");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void refinementSkipsThePartOfACellInsideTheMargin(GameTestHelper helper) {
        RegionGrid grid = new RegionGrid(512, 4, 72, 32, 4);
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(grid);

        CandidateSite site = RegionSearch.of(new Region(grid, 0, 0), surveyor, new ConstraintsAndScores(List.of(), List.of())).candidateSite().orElseThrow();

        helper.assertValueEqual(site.pos().getX(), 72, "x");
        helper.assertValueEqual(site.pos().getZ(), 72, "z");
        helper.succeed();
    }
}
