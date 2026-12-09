package io.github.mbarneto.caravanseed;

import net.minecraft.core.BlockPos;

/** The best location found in a Region by its RegionSearch; {@code pos} is at the ground height. */
public record CandidateSite(Region region, BlockPos pos, double siteScore) {
}
