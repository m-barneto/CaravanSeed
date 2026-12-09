package io.github.mbarneto.caravanseed;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import net.minecraft.core.BlockPos;

/** The best location found in a Region; {@code pos} is at the ground height. */
public record CandidateSite(Region region, BlockPos pos, double siteScore) {
    /** A coarse cell, {@code dx}, {@code dz} from its Region's lowest corner, whose Sighting passed. */
    private record Promising(int dx, int dz, Sighting sighting, double estimate) {
    }

    private static final Comparator<Promising> BY_ESTIMATE = Comparator.comparingDouble(Promising::estimate).reversed()
            .thenComparingInt(p -> p.sighting().x())
            .thenComparingInt(p -> p.sighting().z());
    private static final Comparator<CandidateSite> BY_SITE_SCORE = Comparator.comparingDouble(CandidateSite::siteScore).reversed()
            .thenComparingInt(c -> c.pos().getX())
            .thenComparingInt(c -> c.pos().getZ());

    /**
     * Takes a Sighting at the centre of each coarse cell of {@code region} outside its Region Margin, then a
     * full Survey every fine-spacing step, outside the Region Margin, across the cells whose Sightings pass
     * every Constraint that can judge them and have the highest Estimates. Keeps the highest Site Score that
     * passes every Constraint. Ties, of Estimates and of Site Scores, go to the lowest x, then the lowest z.
     */
    public static Optional<CandidateSite> find(Region region, Surveyor surveyor, ConstraintsAndScores data) {
        RegionGrid grid = region.grid();
        int half = grid.coarseSpacing() / 2;
        List<Promising> promising = new ArrayList<>();
        for (int dx = half; dx < grid.size(); dx += grid.coarseSpacing()) {
            for (int dz = half; dz < grid.size(); dz += grid.coarseSpacing()) {
                if (outsideMargin(grid, dx) && outsideMargin(grid, dz)) {
                    Sighting sighting = surveyor.sight(region.minBlockX() + dx, region.minBlockZ() + dz);
                    if (data.passes(sighting)) {
                        promising.add(new Promising(dx - half, dz - half, sighting, data.estimate(sighting)));
                    }
                }
            }
        }
        promising.sort(BY_ESTIMATE);

        List<CandidateSite> refined = new ArrayList<>();
        for (Promising top : promising.subList(0, Math.min(grid.refinedCells(), promising.size()))) {
            for (int dx = top.dx(); dx < top.dx() + grid.coarseSpacing(); dx += grid.fineSpacing()) {
                for (int dz = top.dz(); dz < top.dz() + grid.coarseSpacing(); dz += grid.fineSpacing()) {
                    if (!outsideMargin(grid, dx) || !outsideMargin(grid, dz)) {
                        continue;
                    }
                    Survey survey = surveyor.survey(region.minBlockX() + dx, region.minBlockZ() + dz);
                    if (data.passes(survey)) {
                        Sighting sighting = survey.sighting();
                        refined.add(new CandidateSite(region, new BlockPos(sighting.x(), sighting.groundHeight(), sighting.z()), data.siteScore(survey)));
                    }
                }
            }
        }
        return refined.stream().min(BY_SITE_SCORE);
    }

    /** Whether a block {@code offset} from a Region's lowest edge lies outside the Region Margin on that axis. */
    private static boolean outsideMargin(RegionGrid grid, int offset) {
        return offset >= grid.margin() && offset < grid.size() - grid.margin();
    }
}
