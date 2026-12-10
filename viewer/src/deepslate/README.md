# Pinned deepslate

deepslate 0.22.4 (https://github.com/misode/deepslate, commit bbc6534, MIT), the line that reads 1.21.1 data (ADR-0005). Only `core`, `math`, `nbt`, `util` and `worldgen` are kept; `render`, the matrices, and NBT file and region reading are dropped, so `md5` is the only dependency.

Changes from upstream, to match 1.21.1:

- `base_3d_noise` (`BlendedNoise`) builds its octaves the legacy way, all 16/8 at amplitude 1, even with the Xoroshiro random source (`PerlinNoise`'s `legacyInitialization`).
- `CubicSpline` is evaluated in 32-bit floats, like Java.
- The `OCEAN_FLOOR_WG` and `WORLD_SURFACE_WG` checks in `NoiseChunkGenerator.getBaseHeight` are swapped back.
- `DataInput` casts its input for TypeScript 5.9's typed array types.
- `NoiseAquifer` is ported from 1.21.1's `NoiseBasedAquifer` and runs whenever `aquifers_enabled` is set, instead of never.
- `getSeed` wraps to 64 bits like Java, so `XoroshiroPositionalRandom.at` matches `RandomSource` positional randoms.
- `ChunkPos.asLong` packs negative coordinates like Java.
- `NoiseChunk.getPreliminarySurfaceLevel` takes block coordinates, and `NoiseChunkGenerator.iterateNoiseColumn` gives its `NoiseChunk` block coordinates.
- A `FlatCache` computes directly for a context marked `outsideNoiseChunk`, as Java does for points outside the `NoiseChunk`'s cache.
- The lava level is `noise.min_y + 10` instead of -54, as Tectonic's `NoiseBasedChunkGeneratorMixin.fixLavaLevel` sets it (Tectonic's `SetHeightLimitsModifier` writes its config `min_y` into the noise settings).

Changes from upstream for speed, each giving the same results:

- A `SharedNoiseCache` per `NoiseChunkGenerator` and `RandomState` keeps preliminary surface levels and aquifer statuses across `NoiseChunk`s. A preliminary surface level is keyed by whether its column is outside the `NoiseChunk`'s flat cache; an aquifer status is shared only when every point it reads is outside it.
- `FlatCache` keeps four quart columns instead of one, so the four corner columns of a cell don't evict each other. Outside a `NoiseChunk` it remembers the last block column when nothing in its argument reads y.
- `Interpolated` remembers the corners of the last cell it read.
