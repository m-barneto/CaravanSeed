# Pin to Minecraft 1.21.1 (NeoForge 21.1)

We target 1.21.1 rather than "1.21.x". On 1.21.1 `/reload` re-reads biome tags and our own Constraint and Score data, so the Site Map Viewer's tuning loop (edit datapack, `/reload`, render) works without restarting the world. From 1.21.2 tags for worldgen registries are believed to load only with the world, and NeoForge 21.4 replaced `AddReloadListenerEvent`; Tectonic's maintained branches are also 1.21.1 and 26.x. Moving off 1.21.1 means re-checking the tuning loop, not just recompiling.
