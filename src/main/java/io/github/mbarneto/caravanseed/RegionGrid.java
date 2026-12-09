package io.github.mbarneto.caravanseed;

import net.minecraft.util.Mth;

/**
 * The grid of square Regions aligned to world (0, 0), with the spacing of the search's full Surveys and
 * the width of each Region Margin, all in blocks (ADR-0002).
 */
public record RegionGrid(int size, int fineSpacing, int margin) {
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
    }

    public Region regionAt(int x, int z) {
        return new Region(this, Math.floorDiv(x, size), Math.floorDiv(z, size));
    }
}
