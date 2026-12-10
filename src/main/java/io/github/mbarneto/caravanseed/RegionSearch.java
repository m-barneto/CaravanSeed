package io.github.mbarneto.caravanseed;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import net.minecraft.core.BlockPos;

/**
 * How {@code region}'s Candidate Site was chosen: every Sighting, in order of x then z, and every Survey, in the
 * order they were taken.
 */
public record RegionSearch(Region region, List<JudgedSighting> sightings, List<JudgedSurvey> surveys, Optional<CandidateSite> candidateSite) {
    /** The Sighting at the centre of a coarse cell; {@code ruledOutBy} is the first Constraint, in order, it failed. */
    public record JudgedSighting(Sighting sighting, Optional<Constraint> ruledOutBy) {
    }

    /** A full Survey at a passing Sighting; {@code ruledOutBy} is the first Constraint, in order, it failed. */
    public record JudgedSurvey(Survey survey, Optional<Constraint> ruledOutBy, double siteScore) {
    }

    private static final Comparator<CandidateSite> BY_SITE_SCORE = Comparator.comparingDouble(CandidateSite::siteScore).reversed()
            .thenComparingInt(c -> c.pos().getX())
            .thenComparingInt(c -> c.pos().getZ());

    /**
     * Takes a Sighting at the centre of each coarse cell of {@code region} outside its Region Margin, then a
     * full Survey at each Sighting that passes every Constraint that can judge it and has no Biome Tie. Keeps
     * the highest Site Score that passes every Constraint and has no Biome Tie. Ties go to the lowest x, then
     * the lowest z.
     */
    public static RegionSearch of(Region region, Surveyor surveyor, ConstraintsAndScores data) {
        RegionGrid grid = region.grid();
        int half = grid.coarseSpacing() / 2;
        List<Sighting> sighted = new ArrayList<>();
        for (int dx = half; dx < grid.size(); dx += grid.coarseSpacing()) {
            for (int dz = half; dz < grid.size(); dz += grid.coarseSpacing()) {
                if (outsideMargin(grid, dx) && outsideMargin(grid, dz)) {
                    sighted.add(surveyor.sight(region.minBlockX() + dx, region.minBlockZ() + dz));
                }
            }
        }
        List<JudgedSurvey> surveys = sighted.stream()
                .filter(s -> data.passes(s) && !s.biomeTie())
                .map(s -> {
                    Survey survey = surveyor.survey(s.x(), s.z());
                    return new JudgedSurvey(survey, data.ruledOutBy(survey), data.siteScore(survey, surveyor));
                })
                .toList();
        Optional<CandidateSite> candidateSite = surveys.stream()
                .filter(f -> f.ruledOutBy().isEmpty() && !f.survey().biomeTie())
                .map(f -> {
                    Sighting sighting = f.survey().sighting();
                    return new CandidateSite(region, new BlockPos(sighting.x(), sighting.groundHeight(), sighting.z()), f.siteScore());
                })
                .min(BY_SITE_SCORE);
        List<JudgedSighting> sightings = sighted.stream()
                .map(s -> new JudgedSighting(s, data.ruledOutBy(s)))
                .toList();
        return new RegionSearch(region, sightings, surveys, candidateSite);
    }

    /** Whether a block {@code offset} from a Region's lowest edge lies outside the Region Margin on that axis. */
    private static boolean outsideMargin(RegionGrid grid, int offset) {
        return offset >= grid.margin() && offset < grid.size() - grid.margin();
    }
}
