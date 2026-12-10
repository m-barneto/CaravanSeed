# The Site Map Viewer runs on the web and reimplements worldgen with deepslate

The Site Map Viewer is a web app that recomputes the world's terrain, climate and Region searches in the browser. It uses deepslate (a TypeScript port of Minecraft's density functions and noise) loaded with the vanilla 1.21.1 worldgen data and Tectonic's built-in datapack. The mod stays the source of truth for Start Sites. This lets anyone look up any seed and change Tectonic's settings or our own settings with no Minecraft running and no datapack reload. Unlike cubiomes (ADR-0001), deepslate can model Tectonic, because Tectonic is almost entirely datapack JSON. A spike across 3 seeds and 7,203 points matched the mod's ground height at 7,201 points and its climate at all of them.

## Considered Options

- **An in-game screen, opened from Create World**: it matches the mod by construction, but it needs a Minecraft install with the modpack, and each change to Tectonic's settings needs a datapack reload.

## Consequences

- The Region search, Constraints and Scores exist twice, in Java and in TypeScript. A game test dumps heights, climate and Candidate Sites for fixed seeds and settings, and the viewer must reproduce them exactly. Upgrading Minecraft (ADR-0003) or Tectonic (ADR-0004) means running that check again.
- We carry our own pinned deepslate (0.22.x is the line that reads 1.21.1 data), with fixes to match 1.21.1:
  - `base_3d_noise` is built with legacy octaves, all at full strength.
  - Splines are evaluated in 32-bit floats.
  - The `OCEAN_FLOOR_WG` and `WORLD_SURFACE_WG` checks are swapped back.
- The viewer translates Tectonic's own density functions (`config_constant`, `config_clamp`, `config_noise`, `invert`) and copies its noise-seed fix (`tectonic:parameter/X` is seeded as `minecraft:X`). Changing Tectonic's settings mostly swaps numbers.
- It also copies what Tectonic's config switches on beyond numbers: the datapack overlays (`overlay.ultrasmooth`, `overlay.experimental.jungle_pillars`), Lithostitched's `fast_noise` (a port of FastNoiseLite's 3D cellular noise) that the jungle pillars overlay uses, and the `remove_islands` modifier, which wraps `tectonic:noise/raw_continents` in `max(·, -0.49)`.
- Most vanilla density functions and the overworld biome table are defined in code, not in the jar. They come from Minecraft's data generator and from the mod respectively.
- The spike missed the ground height at 2 of 7,203 points because deepslate's aquifer differs from 1.21.1's. The viewer now ports 1.21.1's `NoiseBasedAquifer` exactly, so the check allows for no aquifer differences.
