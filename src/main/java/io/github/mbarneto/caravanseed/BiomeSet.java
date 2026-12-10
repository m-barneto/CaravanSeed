package io.github.mbarneto.caravanseed;

import com.google.gson.JsonElement;
import com.google.gson.JsonSyntaxException;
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

/** Biomes named by a single id or {@code #tag}, or a list mixing ids and {@code #tag}s. */
public record BiomeSet(List<TagKey<Biome>> tags, List<ResourceKey<Biome>> ids) {
    public boolean contains(Holder<Biome> biome) {
        return tags.stream().anyMatch(biome::is) || ids.stream().anyMatch(biome::is);
    }

    /** Fails on a biome missing from {@code registry} or a tag not in {@code tags}. */
    static BiomeSet parse(JsonElement json, Registry<Biome> registry, Set<ResourceLocation> tags) {
        List<TagKey<Biome>> tagKeys = new ArrayList<>();
        List<ResourceKey<Biome>> ids = new ArrayList<>();
        for (JsonElement element : json.isJsonArray() ? json.getAsJsonArray() : List.of(json)) {
            String name = GsonHelper.convertToString(element, "biome");
            if (name.startsWith("#")) {
                ResourceLocation tag = ResourceLocation.parse(name.substring(1));
                if (!tags.contains(tag)) {
                    throw new JsonSyntaxException("Unknown biome tag #" + tag);
                }
                tagKeys.add(TagKey.create(Registries.BIOME, tag));
            } else {
                ResourceKey<Biome> id = ResourceKey.create(Registries.BIOME, ResourceLocation.parse(name));
                if (!registry.containsKey(id)) {
                    throw new JsonSyntaxException("Unknown biome " + id.location());
                }
                ids.add(id);
            }
        }
        return new BiomeSet(List.copyOf(tagKeys), List.copyOf(ids));
    }
}
