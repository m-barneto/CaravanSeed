# Bundle the Tectonic mod at an exact version

CaravanSeed ships Tectonic 3.0.28 and its undeclared dependency Lithostitched 1.8.1 inside its own jar (jar-in-jar), and `neoforge.mods.toml` requires both at those exact versions, so every install generates the same terrain and a separately installed copy of another version fails at load instead of silently winning. Our code never compiles against Tectonic: per ADR-0001 we only see it through the world's own generation.

## Considered Options

- **Required dependency, installed separately**: keeps our jar small, but leaves which Tectonic a world runs on to whoever assembles the modpack.
- **Copy Tectonic's datapack into our resources as an always-on built-in pack**: pure data with no extra mods, but the 1.21.1 datapack (3.0.25) lacks the mod's config, increased height and Lithostitched-based tweaks, which we want available.

## Consequences

- Tectonic's settings are left as they are: `config/tectonic.json` is global, not stored in the world, and players can still edit it, which changes terrain in newly generated chunks. Terralith also switches on Tectonic's Terratonic overlay automatically. We accept both rather than enforce them.
- Upgrading Tectonic means changing the pinned version in `gradle.properties` (the build fills in `neoforge.mods.toml` from it), and checking that worlds created before the upgrade still blend at the new chunks.
- Tectonic and Lithostitched are MIT; their notices are carried in `THIRD_PARTY_NOTICES.md` because their jars do not include them.
