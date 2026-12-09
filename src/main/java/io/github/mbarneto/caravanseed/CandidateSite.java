package io.github.mbarneto.caravanseed;

import java.util.Optional;
import net.minecraft.core.BlockPos;
import net.minecraft.util.Mth;

/** The best location found in a Region; {@code pos} is at the ground height. */
public record CandidateSite(Region region, BlockPos pos, double siteScore) {
    /**
     * Takes a full Survey every fine-spacing step across {@code region}, outside its Region Margin, and keeps
     * the highest Site Score that passes every Constraint; exact ties go to the lowest x, then the lowest z.
     */
    public static Optional<CandidateSite> find(Region region, Surveyor surveyor, ConstraintsAndScores data) {
        RegionGrid grid = region.grid();
        int first = Mth.roundToward(grid.margin(), grid.fineSpacing());
        Optional<CandidateSite> best = Optional.empty();
        for (int dx = first; dx < grid.size() - grid.margin(); dx += grid.fineSpacing()) {
            for (int dz = first; dz < grid.size() - grid.margin(); dz += grid.fineSpacing()) {
                Survey survey = surveyor.survey(region.minBlockX() + dx, region.minBlockZ() + dz);
                if (!data.passes(survey)) {
                    continue;
                }
                double score = data.siteScore(survey);
                if (best.isEmpty() || score > best.get().siteScore()) {
                    best = Optional.of(new CandidateSite(region, new BlockPos(survey.x(), survey.groundHeight(), survey.z()), score));
                }
            }
        }
        return best;
    }
}
