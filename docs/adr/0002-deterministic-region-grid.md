# Candidate Sites come from a deterministic Region grid

Each Region's Candidate Site is computed only from the world seed, the Region's coordinates and the Constraint and Score data, and creating a civilization claims an existing Candidate Site rather than searching freshly around the Active Civilizations. That keeps the map of possible sites the same whatever order civilizations appear in, keeps sites apart through the grid itself, and lets the world extend lazily as players explore past the area already computed. The rejected alternative was an order-dependent search: simpler, but the same seed would give different sites depending on who settled first.

## Consequences

- When the Constraint and Score data changes (e.g. on `/reload`), every unclaimed Candidate Site is discarded and recomputed from the new data, so the map never mixes sites found under old and new data. A Region holding a Claimed site is not recomputed: the Claimed site stays its only site, even if the new data would rank or reject it differently.
- Minecraft breaks an exact climate tie between biomes by whichever biome the same thread looked up last, so a tied location's biome depends on what was computed before. Rather than work around Minecraft's biome lookup, the search detects every Biome Tie and never lets a tied location become or lead to a Candidate Site. This keeps Candidate Sites deterministic and lets the Site Map Viewer reproduce them exactly (ADR-0005), at the cost of about 2% of Surveys.
