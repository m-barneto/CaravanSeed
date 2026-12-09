package io.github.mbarneto.caravanseed;

import net.minecraft.core.registries.Registries;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.AddReloadListenerEvent;
import net.neoforged.neoforge.event.TagsUpdatedEvent;

@Mod("caravanseed")
public final class CaravanSeed {
    public CaravanSeed() {
        NeoForge.EVENT_BUS.addListener((AddReloadListenerEvent event) -> event.addListener(new ConstraintsAndScores.Loader(
                event.getRegistryAccess().registryOrThrow(Registries.BIOME), event.getConditionContext())));
        NeoForge.EVENT_BUS.addListener((TagsUpdatedEvent event) -> {
            if (event.getUpdateCause() == TagsUpdatedEvent.UpdateCause.SERVER_DATA_LOAD) {
                ConstraintsAndScores.putLoadedInForce();
            }
        });
    }
}
