# Site Map tiles read the surface biome at depth 0

The Site Map Viewer colours each pixel of a map tile by the biome looked up with the climate's depth set to 0, instead of finding the ground height and sampling the climate there. Finding the ground height costs about 0.53 ms per sample against about 0.015 ms for the climate alone, so this makes tiles about 35 times faster to draw. The mod reads the surface biome at the real ground height, so this is an approximation for display only: the inspector and the Region Search in the viewer must sample at the real ground height, as the mod does.

## Consequences

- Where depth at the real ground puts a cave biome at the surface, the map shows a different biome from the mod's, such as `lush_caves` on an ocean floor. This happened at 1 of the 6,534 fixture points (seed 12345 under Tectonic's defaults, at 402, -201).
- The map can't be checked against the fixtures exactly; its check must allow for these points.
- Tiles are drawn no closer than 1 pixel = 4 blocks (Leaflet zoom -2). The map zooms in two more steps, to 1 pixel = 1 block, by scaling those tiles up without smoothing, so no extra tile work is done. Overlays such as Region Searches, Candidate Sites and the inspector marker are drawn at every zoom, so they stay sharp past the closest tile zoom.
