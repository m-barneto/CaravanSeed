package io.github.mbarneto.caravanseed;

import com.google.gson.JsonElement;
import com.google.gson.JsonSyntaxException;
import com.mojang.datafixers.util.Either;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import net.minecraft.core.Holder;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.tags.TagKey;
import net.minecraft.util.GsonHelper;
import net.minecraft.world.level.biome.Biome;

/** Biomes named with vanilla's biome-set syntax: a single id, a list of ids, or a {@code #tag}. */
public record BiomeSet(Either<TagKey<Biome>, List<ResourceKey<Biome>>> biomes) {
    public boolean contains(Holder<Biome> biome) {
        return biomes.map(biome::is, ids -> ids.stream().anyMatch(biome::is));
    }

    /** Fails on a biome missing from {@code registry} or a tag not in {@code tags}. */
    static BiomeSet parse(JsonElement json, Registry<Biome> registry, Set<ResourceLocation> tags) {
        if (json.isJsonPrimitive() && json.getAsString().startsWith("#")) {
            ResourceLocation tag = ResourceLocation.parse(json.getAsString().substring(1));
            if (!tags.contains(tag)) {
                throw new JsonSyntaxException("Unknown biome tag #" + tag);
            }
            return new BiomeSet(Either.left(TagKey.create(Registries.BIOME, tag)));
        }
        List<ResourceKey<Biome>> ids = new ArrayList<>();
        for (JsonElement element : json.isJsonArray() ? json.getAsJsonArray() : List.of(json)) {
            ResourceKey<Biome> id = ResourceKey.create(Registries.BIOME, ResourceLocation.parse(GsonHelper.convertToString(element, "biome")));
            if (!registry.containsKey(id)) {
                throw new JsonSyntaxException("Unknown biome " + id.location());
            }
            ids.add(id);
        }
        return new BiomeSet(Either.right(List.copyOf(ids)));
    }
}
