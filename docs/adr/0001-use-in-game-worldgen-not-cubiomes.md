# Use Minecraft's own world generation, not cubiomes

The Start Site Finder samples biomes and surface height through the running server's `BiomeSource` and `ChunkGenerator` (NeoForge, 1.21.x) instead of the cubiomes library. The target worlds generate with Tectonic, which the mod bundles (ADR-0004) and cubiomes cannot model, and calling cubiomes would mean either shipping JNI native binaries for every platform or keeping a Java port in step with each Minecraft release. We keep cubiomes' approach of sampling coarsely and then refining promising areas, but none of its code.

## Consequences

- Surveys and Sightings are computed from the generator's noise alone; the finder never loads or generates a chunk. It therefore sees terrain before features are placed: trees, lakes, structures and other placed blocks are invisible to Constraints and Scores.
- The Site Map Viewer does reimplement worldgen, with deepslate rather than cubiomes, and is checked against the mod (ADR-0005).
