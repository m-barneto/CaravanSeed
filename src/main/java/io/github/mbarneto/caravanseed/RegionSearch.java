package io.github.mbarneto.caravanseed;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.stream.IntStream;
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
     * Takes a Sighting at the centre of each coarse cell of {@code region}, then a
     * full Survey at each Sighting that passes every Constraint that can judge it and has no Biome Tie. Keeps
     * the highest Site Score that passes every Constraint and has no Biome Tie, if it is at least
     * {@code minimumSiteScore}. Ties go to the lowest x, then the lowest z.
     */
    public static RegionSearch of(Region region, Surveyor surveyor, ConstraintsAndScores data, double minimumSiteScore) {
        RegionGrid grid = region.grid();
        int half = grid.coarseSpacing() / 2;
        int across = grid.size() / grid.coarseSpacing();
        List<Sighting> sighted = IntStream.range(0, across * across).parallel()
                .mapToObj(i -> surveyor.sight(
                        region.minBlockX() + half + i / across * grid.coarseSpacing(),
                        region.minBlockZ() + half + i % across * grid.coarseSpacing()))
                .toList();
        List<JudgedSighting> sightings = sighted.parallelStream()
                .map(s -> new JudgedSighting(s, data.ruledOutBy(s, surveyor)))
                .toList();
        List<JudgedSurvey> surveys = sightings.parallelStream()
                .filter(j -> j.ruledOutBy().isEmpty() && !j.sighting().biomeTie())
                .map(j -> {
                    Survey survey = surveyor.survey(j.sighting().x(), j.sighting().z());
                    return new JudgedSurvey(survey, data.ruledOutBy(survey, surveyor), data.siteScore(survey, surveyor));
                })
                .toList();
        Optional<CandidateSite> candidateSite = surveys.stream()
                .filter(f -> f.ruledOutBy().isEmpty() && !f.survey().biomeTie())
                .map(f -> {
                    Sighting sighting = f.survey().sighting();
                    return new CandidateSite(region, new BlockPos(sighting.x(), sighting.groundHeight(), sighting.z()), f.siteScore());
                })
                .min(BY_SITE_SCORE)
                .filter(site -> site.siteScore() >= minimumSiteScore);
        return new RegionSearch(region, sightings, surveys, candidateSite);
    }
}
