package io.github.mbarneto.caravanseed;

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
    private static final RegionGrid GRID = new RegionGrid(512, 4, 64);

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
                new int[] {500, 4, 64},
                new int[] {0, 4, 0},
                new int[] {1, 1, 0},
                new int[] {512, 3, 64},
                new int[] {512, 1024, 64},
                new int[] {512, 4, 256},
                new int[] {512, 4, -1});
        for (int[] settings : invalid) {
            try {
                new RegionGrid(settings[0], settings[1], settings[2]);
                helper.fail(List.of(settings[0], settings[1], settings[2]) + " was accepted");
            } catch (IllegalArgumentException expected) {
            }
        }
        new RegionGrid(512, 512, 255);
        new RegionGrid(2, 1, 0);
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void exactTiesGoToTheLowestXThenZOutsideTheMargin(GameTestHelper helper) {
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(GRID);
        Region region = new Region(GRID, -1, -1);

        CandidateSite site = CandidateSite.find(region, surveyor, new ConstraintsAndScores(List.of(), List.of())).orElseThrow();

        int ground = surveyor.survey(-448, -448).groundHeight();
        helper.assertValueEqual(site, new CandidateSite(region, new BlockPos(-448, ground, -448), 0.0), "Candidate Site");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void regionCentreAlonePutsTheSiteAtTheCentreWhateverWasSearchedBefore(GameTestHelper helper) {
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(GRID);
        ConstraintsAndScores centre = new ConstraintsAndScores(List.of(), List.of(new Score.RegionCentre(1)));
        Region region = new Region(GRID, 3, -2);

        CandidateSite first = CandidateSite.find(region, surveyor, centre).orElseThrow();
        CandidateSite.find(new Region(GRID, 2, -2), surveyor, centre);
        CandidateSite again = CandidateSite.find(region, surveyor, centre).orElseThrow();

        int ground = surveyor.survey(1792, -768).groundHeight();
        helper.assertValueEqual(first, new CandidateSite(region, new BlockPos(1792, ground, -768), 1.0), "Candidate Site");
        helper.assertValueEqual(again, first, "the same site after searching another Region");
        helper.succeed();
    }

    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void aRegionWhereNothingPassesHasNoCandidateSite(GameTestHelper helper) {
        Surveyor surveyor = SurveyorGameTest.Overworld.of(helper).surveyor(GRID);
        ConstraintsAndScores impossible = new ConstraintsAndScores(List.of(new Constraint.GroundHeight(10_000, 10_000)), List.of());

        helper.assertValueEqual(CandidateSite.find(new Region(GRID, 0, 0), surveyor, impossible), Optional.empty(), "Candidate Site");
        helper.succeed();
    }
}
