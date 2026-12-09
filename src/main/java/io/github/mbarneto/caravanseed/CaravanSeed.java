package io.github.mbarneto.caravanseed;

import net.minecraft.core.registries.Registries;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.config.ModConfig;
import net.neoforged.neoforge.common.ModConfigSpec;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.AddReloadListenerEvent;
import net.neoforged.neoforge.event.TagsUpdatedEvent;
import net.neoforged.neoforge.event.server.ServerAboutToStartEvent;

@Mod("caravanseed")
public final class CaravanSeed {
    private static final ModConfigSpec.Builder CONFIG = new ModConfigSpec.Builder();
    private static final ModConfigSpec.ConfigValue<Integer> REGION_SIZE = CONFIG
            .comment("Width of a Region in blocks; a power of two. Changing it on an existing world is unsupported.")
            .define("region_size", 512);
    private static final ModConfigSpec.ConfigValue<Integer> FINE_SPACING = CONFIG
            .comment("Blocks between the full Surveys of a Region search; a power of two, no more than region_size.")
            .define("fine_spacing", 4);
    private static final ModConfigSpec.ConfigValue<Integer> REGION_MARGIN = CONFIG
            .comment("Width in blocks of the strip along a Region's edge where no Candidate Site may lie; less than half of region_size.")
            .define("region_margin", 64);
    private static final ModConfigSpec.ConfigValue<Integer> COARSE_SPACING = CONFIG
            .comment("Width in blocks of the coarse cells a Region search takes one Sighting in each of; a power of two, from fine_spacing to region_size.")
            .define("coarse_spacing", 32);
    private static final ModConfigSpec.ConfigValue<Integer> REFINED_CELLS = CONFIG
            .comment("How many of a Region's most promising coarse cells get a full Survey every fine_spacing blocks; at least 1.")
            .define("refined_cells", 4);

    private static volatile RegionGrid regionGrid;

    public CaravanSeed(ModContainer container) {
        container.registerConfig(ModConfig.Type.SERVER, CONFIG.build());
        // The server config has just loaded; an invalid grid stops the server from starting.
        NeoForge.EVENT_BUS.addListener((ServerAboutToStartEvent event) ->
                regionGrid = new RegionGrid(REGION_SIZE.get(), FINE_SPACING.get(), REGION_MARGIN.get(), COARSE_SPACING.get(), REFINED_CELLS.get()));
        NeoForge.EVENT_BUS.addListener((AddReloadListenerEvent event) -> event.addListener(new ConstraintsAndScores.Loader(
                event.getRegistryAccess().registryOrThrow(Registries.BIOME), event.getConditionContext())));
        NeoForge.EVENT_BUS.addListener((TagsUpdatedEvent event) -> {
            if (event.getUpdateCause() == TagsUpdatedEvent.UpdateCause.SERVER_DATA_LOAD) {
                ConstraintsAndScores.putLoadedInForce();
            }
        });
    }

    /** The RegionGrid read from the per-world server config at world load; {@code /reload} leaves it alone. */
    public static RegionGrid regionGrid() {
        return regionGrid;
    }
}
