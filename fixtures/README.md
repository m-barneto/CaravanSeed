# Exact-match fixtures

What the game decides for fixed seeds and settings, which the Site Map Viewer must reproduce exactly (ADR-0005), and the vanilla worldgen data the viewer loads. Everything here is generated; don't edit it by hand, except each `tectonic-variant/tectonic.json`, which is an input.

## Layout

- `tectonic-default/`: the game tests run under Tectonic's default settings.
- `tectonic-variant/`: the same, under the non-default settings in its `tectonic.json` (`continents.ocean_offset` and `biomes.temperature_scale` changed).
- `vanilla-1.21.1/data/minecraft/worldgen/`: the vanilla `density_function`, `noise` and `noise_settings` JSON, which the Minecraft jar doesn't ship because they are defined in code.
- `tectonic-<version>/data/`: the `density_function`, `noise` and `noise_settings` JSON of Tectonic's built-in datapack, copied from its jar.

Each `tectonic-*` directory holds:

- `tectonic.json`: the Tectonic config the run used.
- `overworld_biome_table.json`: the overworld's climate parameters → biome table, which is defined in code. Each entry has `biome`, a `[min, max]` for each of `temperature`, `humidity`, `continentalness`, `erosion`, `depth` and `weirdness`, and `offset`, all as Minecraft quantizes them (`(long) (v * 10000)`).
- `constraints_and_scores.json`: the Constraints and Scores the Region Searches use, as datapack JSON keyed by ID. Constraints are checked in order of ID.
- `seed_<seed>.json`, one per seed:
  - `seed` (a string, since it can exceed JavaScript's safe integers) and `sea_level`.
  - `points`: a 33 × 33 grid, 67 blocks apart, centred on the origin. Each point has `x`, `z`, `ground` (the lowest Y above the solid ground: what `getBaseHeight` returns for `OCEAN_FLOOR_WG`, one above the top solid block), the surface `biome` read at that Y, and `climate`: temperature, humidity, continentalness, erosion, depth and weirdness, quantized, sampled at the quart position of `x`, `ground`, `z`.
  - `region_searches`: the Region Search of each of Regions (-1, -1) to (0, 0) for each of two RegionGrids (`grid`). `sightings` lists every coarse Sighting with the first Constraint that `ruled_out_by` it (or `null`), its `estimate` and whether its cell was `refined`. `surveys` lists every fine Survey in the order taken, with its biomes `beneath` (`highest_y` is the Y the biome was read at), `ruled_out_by` and `site_score`. `candidate_site` is `null` when nothing passed.

Where the climate sits exactly on a boundary between biomes, Minecraft picks whichever biome it found last on that thread, so a biome there may differ from a fresh lookup. Aquifer barriers are not reproduced by the viewer yet (ADR-0005).

## Regenerating

After upgrading Minecraft (ADR-0003) or Tectonic (ADR-0004), rerun all four and commit the changes:

```
./gradlew runGameTestServer
./gradlew runTectonicVariantGameTestServer
./gradlew exportVanillaWorldgen
./gradlew exportTectonicDatapack
```

`runGameTestServer` writes `tectonic-default/` using `run/config/tectonic.json`, so delete that file first to get Tectonic's defaults. `runTectonicVariantGameTestServer` runs in `run/tectonic-variant/` with `tectonic-variant/tectonic.json` copied in. `exportVanillaWorldgen` runs Minecraft's data generator (`net.minecraft.data.Main --server`) from the server jar that the build has fetched into the Gradle cache, so build once before running it.
