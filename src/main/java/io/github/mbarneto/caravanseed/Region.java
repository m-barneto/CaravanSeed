package io.github.mbarneto.caravanseed;

/** One cell of a RegionGrid; {@code x} and {@code z} count Regions, not blocks. */
public record Region(RegionGrid grid, int x, int z) {
    public int minBlockX() {
        return x * grid.size();
    }

    public int minBlockZ() {
        return z * grid.size();
    }
}
