package io.github.mbarneto.caravanseed;

import net.minecraft.util.Mth;

/**
 * The grid of square Regions aligned to world (0, 0), with the spacing of the search's full Surveys, the
 * width of each Region Margin and the width of the coarse cells that take one Sighting each, all in blocks,
 * and how many coarse cells are refined (ADR-0002).
 */
public record RegionGrid(int size, int fineSpacing, int margin, int coarseSpacing, int refinedCells) {
    public RegionGrid {
        if (size < 1 || !Mth.isPowerOfTwo(size)) {
            throw new IllegalArgumentException("Region size must be a power of two, not " + size);
        }
        if (fineSpacing < 1 || !Mth.isPowerOfTwo(fineSpacing) || fineSpacing > size) {
            throw new IllegalArgumentException("Fine spacing must be a power of two no more than the Region size, not " + fineSpacing);
        }
        if (margin < 0 || margin >= size / 2) {
            throw new IllegalArgumentException("Region Margin must be at least 0 and less than half the Region size, not " + margin);
        }
        if (!Mth.isPowerOfTwo(coarseSpacing) || coarseSpacing < fineSpacing || coarseSpacing > size) {
            throw new IllegalArgumentException("Coarse spacing must be a power of two from fine spacing to the Region size, not " + coarseSpacing);
        }
        if (refinedCells < 1) {
            throw new IllegalArgumentException("Refined cells must be at least 1, not " + refinedCells);
        }
    }

    public Region regionAt(int x, int z) {
        return new Region(this, Math.floorDiv(x, size), Math.floorDiv(z, size));
    }
}
