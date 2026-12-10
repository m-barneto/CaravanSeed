# Start Site Scores: agreed shortlist

The Scores a Start Site should have so it meets a civilization's needs, ranked, with weights. This is a design to try, not yet built.

## Shortlist

| # | ID | Need | Score type | Settings | Reads, worst cost per Survey | Weight |
|---|---|---|---|---|---|---|
| 1 | `near_river` | fresh water | `water_distance` (exists) | `#minecraft:is_river`, `max_distance` 128 | Surroundings biomes at sea level, ~200 readings, ~3 ms | 1.5 |
| 2 | `flat_ground` | room to build | `flat_ground` (exists) | `radius` 16, `tolerance` 8 | Surroundings ground heights, 8 readings, ~4 ms | 1 |
| 3 | `near_forest` | wood, food | `biome_distance` (new) | `#minecraft:is_forest`, `max_distance` 128 | Surroundings biomes at depth 0, ~200 readings, ~3 ms | 1 |
| 4 | `near_coast` | fishing | `water_distance` (exists) | `#minecraft:is_ocean`, `max_distance` 192 | Surroundings biomes at sea level, ~450 readings, ~7 ms | 0.75 |
| 5 | `near_mountains` | stone, ore | `biome_distance` (new) | `#minecraft:is_mountain`, `max_distance` 256 | Surroundings biomes at depth 0, ~800 readings, ~12 ms | 0.75 |
| 6 | `plains` | farmland, herd animals | `surface_biome` (exists) | `#c:is_plains` | the Survey's Sighting, free | 0.5 |
| 7 | `cave_beneath` (optional) | lush caves good, deep dark bad | `biome_beneath` Score (new) | lush caves +0.25, deep dark −0.25 | the Survey's biomes beneath, free | ±0.25 |

Removed from the Built-in Scores: `forest` (the site itself in a forest; replaced by `near_forest`) and `region_centre`. The Built-in `region_edge` Score (0 at the Region edge, 1 from 64 blocks in) replaces the Region Margin in keeping Candidate Sites apart.

Costs use ADR-0006's figures: about 0.015 ms per biome reading and 0.53 ms per ground-height reading. Distance scans stop at the first match, so these are worst cases.

Every rule can be reproduced exactly by the Site Map Viewer.

## New Score types

- **`biome_distance`**: like `water_distance`, but reads the biome with the climate's depth set to 0 instead of at sea level. Reading at sea level under hills returns cave biomes, so forests and mountains above sea level would be missed. Finding the ground height at every point would cost about 400 ms per Survey. The depth-0 reading is the same lookup the map tiles use (ADR-0006), and the viewer can reproduce it exactly because the rule is defined at depth 0. `water_distance` could later become this type with a reading-height option.
- **`biome_beneath` Score**: 1 when a biome in the set lies beneath the site within a depth range, judged from the Survey, as the `biome_beneath` Constraint already is. It needs no Surroundings.

## Known risks

- **Only cell centres are judged.** Only `plains` (0.5 of 5.5 positive weight) can judge a Sighting, so ranking Sightings to choose where to Survey would rank them almost by plains alone. Decision: the search Surveys each coarse cell's centre when its Sighting passes, with no finer grid and no Estimate. That is at most 144 Surveys per Region with the defaults, and a better spot between centres can go unfound.
- **Several needs at once.** The Site Score is a sum, so a site with perfect water and no wood can still win. Start additive. If the Site Map shows lopsided sites, add an `all_of` composite Score (the minimum or product of its children).
- **Every Region has a site, however poor.** The Minimum Site Score (`minimum_site_score` in the server config, 0 by default) leaves a Region with no Candidate Site when its best passing Survey scores below it. It is a plain number, so it must be retuned whenever the weights change.
- **Water counted twice.** `near_coast` reads oceans only, so a riverside site is not credited twice. An "ocean or river" rule can list both tags: a BiomeSet takes a list mixing ids and tags.

## What can't be read (ADR-0001)

Ores, lakes and ponds, tree density, spawned animals and structures are placed after the noise the finder reads.
- "Resources in mountains" therefore means mountain biomes nearby: exposed stone, caves, emeralds. In vanilla, ore placement depends on height, not biome, except for extra gold in badlands.
- Which animals *can* spawn is biome data, so it can be expressed as a biome set.
- Structure placement could be computed the way `/locate` does it, but the viewer would have to reimplement it. It is left out.
