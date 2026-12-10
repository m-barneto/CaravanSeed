# Exact-match fixtures

What the game decides for fixed seeds and settings, which the Site Map Viewer must reproduce exactly (ADR-0005), and the vanilla worldgen data the viewer loads. Everything here is generated; don't edit it by hand, except the `tectonic.json` of each `tectonic-<name>/` other than `tectonic-default/`, which is an input.

## Layout

- `tectonic-default/`: the game tests run under Tectonic's default settings. Only this directory holds the Region Search fixtures, since they test the search, not world gen.
- `tectonic-variant/`: the world-gen fixtures, under the non-default settings in its `tectonic.json` (`continents.ocean_offset` and `biomes.temperature_scale` changed).
- `tectonic-no-islands/`: `islands.enabled` off. With `ocean_offset` below -0.49, Tectonic's `remove_islands` worldgen modifier wraps `tectonic:noise/raw_continents` in `max(·, -0.49)`.
- `tectonic-ultrasmooth/`: `global_terrain.ultrasmooth` on, which loads the `overlay.ultrasmooth` datapack overlay.
- `tectonic-alternate-erosion-scaling/`: `experimental.alternate_erosion_scaling` on, which makes the `continents` and `erosion` `config_noise` add their shift before scaling.
- `tectonic-improved-jungle-pillars/`: `experimental.improved_jungle_pillars` on, which loads the `overlay.experimental.jungle_pillars` overlay and its Lithostitched cellular fast noises. The `biomes` temperature and vegetation are pushed towards jungles, and `continents.ocean_offset` and `flat_terrain_skew` raised, so that the pillars reach the sample points of seeds 12345 and -4172144997902289642 (not seed 0).
- `vanilla-1.21.1/data/minecraft/worldgen/`: the vanilla `density_function`, `noise` and `noise_settings` JSON, which the Minecraft jar doesn't ship because they are defined in code.
- `tectonic-<version>/data/`: the `density_function`, `noise` and `noise_settings` JSON of Tectonic's built-in datapack, copied from its jar.
- `tectonic-<version>/overlay.ultrasmooth/` and `tectonic-<version>/overlay.experimental.jungle_pillars/`: the datapack overlays that Tectonic's config switches on, with their density functions and Lithostitched `fast_noise_config`s.

Each `tectonic-<name>/` directory holds:

- `tectonic.json`: the Tectonic config the run used.
- `overworld_biome_table.json`: the overworld's climate parameters → biome table, which is defined in code. Each entry has `biome`, a `[min, max]` for each of `temperature`, `humidity`, `continentalness`, `erosion`, `depth` and `weirdness`, and `offset`, all as Minecraft quantizes them (`(long) (v * 10000)`).
- `biomes.json`: `biomes`, every biome registry ID, sorted; and `tags`, every biome tag ID (without `#`) mapped to the sorted IDs of its biomes. Constraints and Scores that name a biome or `#tag` are resolved and checked against it.
- `seed_<seed>.json`, one per seed:
  - `seed` (a string, since it can exceed JavaScript's safe integers) and `sea_level`.
  - `points`: a 33 × 33 grid, 67 blocks apart, centred on the origin. Each point has `x`, `z`, `ground` (the lowest Y above the solid ground: what `getBaseHeight` returns for `OCEAN_FLOOR_WG`, one above the top solid block), the surface `biome` read at that Y, `biome_tie` (whether that biome is a Biome Tie), and `climate`: temperature, humidity, continentalness, erosion, depth and weirdness, quantized, sampled at the quart position of `x`, `ground`, `z`.

`tectonic-default/` also holds:

- `constraints_and_scores.json`: the Constraints and Scores the Region Searches use, as datapack JSON keyed by ID. Constraints are checked in order of ID.
- `region_searches_seed_<seed>.json`, one per seed: `seed`, `sea_level` and
  - `region_searches`: the Region Search of each of Regions (-1, -1) to (0, 0) for each of two RegionGrids (`grid`). `sightings` lists every coarse Sighting with `biome_tie` (at the surface), the first Constraint that `ruled_out_by` it (or `null`). `surveys` lists every Survey in the order taken, with `biome_tie` (at the surface or at any Y read beneath, including Ys whose biome isn't listed in `beneath`), its biomes `beneath` (`highest_y` is the Y the biome was read at), `ruled_out_by` and `site_score`. A Sighting with a Biome Tie is never Surveyed, and a Survey with one is never the Candidate Site; neither sets `ruled_out_by`. `site_score` is summed in a plain loop over the Scores in order of ID. `candidate_site` is `null` when nothing passed.

A Biome Tie is where entries of `overworld_biome_table.json` with two or more different `biome`s lie at exactly the least distance from the quantized climate: the sum over the six parameters of the square of the climate's distance outside `[min, max]`, plus `offset` squared, in integers. Entries for the same biome at that distance are not a tie. Minecraft then picks whichever entry it found last on that thread, so a tied point's `biome` may differ from a fresh lookup. The viewer ports 1.21.1's `NoiseBasedAquifer` exactly, so aquifer barriers match too (ADR-0005).

## Regenerating

After a change to the Region Search, Constraints or Scores, `./gradlew runGameTestServer` alone regenerates what it affects. After upgrading Minecraft (ADR-0003) or Tectonic (ADR-0004), or changing world gen, rerun them all and commit the changes:

```
./gradlew runGameTestServer
./gradlew runTectonicVariantGameTestServer
./gradlew runTectonicNoIslandsGameTestServer
./gradlew runTectonicUltrasmoothGameTestServer
./gradlew runTectonicAlternateErosionScalingGameTestServer
./gradlew runTectonicImprovedJunglePillarsGameTestServer
./gradlew exportVanillaWorldgen
./gradlew exportTectonicDatapack
```

`runGameTestServer` writes `tectonic-default/` using `run/config/tectonic.json`, so delete that file first to get Tectonic's defaults. Each `runTectonic<Name>GameTestServer` runs in `run/tectonic-<name>/` with `tectonic-<name>/tectonic.json` copied in, and runs only the world-gen fixture test: it alone uses a template in the `caravanseed` namespace, which `neoforge.enabledGameTestNamespaces` selects. Lithostitched seeds its fast noises once from the server's seed, so the game test rebinds them to each fixture seed. `exportVanillaWorldgen` runs Minecraft's data generator (`net.minecraft.data.Main --server`) from the server jar that the build has fetched into the Gradle cache, so build once before running it.
