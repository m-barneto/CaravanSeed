package io.github.mbarneto.caravanseed;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.OptionalDouble;
import net.minecraft.core.Holder;
import net.minecraft.world.level.biome.Biome;

/** What the world's own generation would produce around a location, for Constraints and Scores that look beyond it. */
public interface Surroundings {
    /** The lowest Y above the solid ground. */
    int groundHeight(int x, int z);

    /** {@code tie} is whether {@code biome} is a Biome Tie, where it is whichever tied biome Minecraft picks. */
    BiomeReading biomeAt(int x, int y, int z);

    /** The biome just above the solid ground, as a Sighting there reads it. */
    default BiomeReading surfaceBiomeAt(int x, int z) {
        return biomeAt(x, groundHeight(x, z), z);
    }

    /**
     * The straight-line distance, in coarse cells, from {@code sighting}'s own coarse cell to the nearest one
     * whose centre's surface biome is in {@code biomes}, if one is within {@code maxCells}. A cell centre with
     * a Biome Tie never counts.
     */
    default OptionalDouble cellsToNearest(BiomeSet biomes, int maxCells, Sighting sighting) {
        int spacing = sighting.region().grid().coarseSpacing();
        int cellX = Math.floorDiv(sighting.x(), spacing);
        int cellZ = Math.floorDiv(sighting.z(), spacing);
        List<int[]> offsets = new ArrayList<>();
        for (int i = -maxCells; i <= maxCells; i++) {
            for (int j = -maxCells; j <= maxCells; j++) {
                if (i * i + j * j <= maxCells * maxCells) {
                    offsets.add(new int[] {i, j, i * i + j * j});
                }
            }
        }
        offsets.sort(Comparator.comparingInt(o -> o[2]));
        for (int[] o : offsets) {
            BiomeReading reading = surfaceBiomeAt((cellX + o[0]) * spacing + spacing / 2, (cellZ + o[1]) * spacing + spacing / 2);
            if (!reading.tie() && biomes.contains(reading.biome())) {
                return OptionalDouble.of(Math.sqrt(o[2]));
            }
        }
        return OptionalDouble.empty();
    }

    record BiomeReading(Holder<Biome> biome, boolean tie) {
    }
}
