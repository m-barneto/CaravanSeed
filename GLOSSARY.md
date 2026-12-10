# CaravanSeed

A Minecraft mod that places the locations where civilizations begin across a world.

## Language

**Start Site**:
A single world location where one civilization begins.
_Avoid_: Spawnpoint, spawn, seed point, civilization starting point

**Start Site Finder**:
The part of the mod that chooses Start Sites from the world's own generation.
_Avoid_: Spawnpoint generator, seed finder

**Region**:
A fixed square cell of the world grid; each Region holds at most one Candidate Site.

**Region Margin**:
The strip along a Region's edge, of configurable width, where no Candidate Site may lie, so Candidate Sites in neighbouring Regions are kept apart.

**Fine Spacing**:
The distance, in blocks, between the locations where a Region's search takes a full Survey; set per world.
_Avoid_: Step, resolution

**Coarse Spacing**:
The width, in blocks, of the square cells a Region's search first takes one Sighting in, at each cell's centre, before refining only the most promising cells at Fine Spacing; set per world.
_Avoid_: Coarse step, sample spacing

**Candidate Site**:
The location with the highest Site Score found in a Region, outside its Region Margin, that passes every Constraint and has no Biome Tie, determined by the world seed, the Region, and the Constraints and Scores in force. Areas the search judges unpromising are never refined, so a better location can exist in the Region and go unfound.
_Avoid_: Potential spawn, seed point

**Claimed**:
The state of a Candidate Site once a civilization has been given it as its Start Site; a Claimed site is never released, even if that civilization falls.

**Origin**:
The position a new Start Site is sought from, nearest first, together with what produced it: a player founding a civilization, or a Fallen Civilization sending a Caravan.
_Avoid_: Creation source, source

**Fallen Civilization**:
A civilization that has ended; its Start Site stays Claimed.
_Avoid_: Dead civ, disbanded civ

**Caravan**:
A group sent out from a Fallen Civilization to settle a new Start Site.

**Survey**:
What the world's own generation would produce at one location (the height of the solid ground, the sea level, the biome at the surface and the biomes beneath it), together with the location's position in its Region.
_Avoid_: Sample, probe, reading

**Sighting**:
The lighter reading taken to check quickly whether a location could be a Candidate Site, before a full Survey is needed: everything a Survey holds except the biomes beneath.
_Avoid_: Surface Sample, coarse sample, partial Survey

**Biome Tie**:
Where the climate at a point lies exactly as close to two or more biomes, so the world's own generation could give it any of them. A Sighting or Survey with a Biome Tie, at the surface or beneath, can never lead to a Candidate Site.
_Avoid_: Ambiguous biome, biome boundary

**Constraint**:
A rule that disqualifies a location from being a Start Site outright (e.g. "not in an ocean"), judged from that location's Survey alone.
_Avoid_: Filter

**Score**:
One weighted measure, from 0 to 1, of how desirable a location is as a Start Site, judged from that location's Survey and, for some kinds, its Surroundings.

**Surroundings**:
What the world's own generation would produce around a location (ground heights and biomes at other points), read by Scores that judge more than the location itself, such as nearness to water or flatness. Never read for a Sighting, so such Scores never count in the Estimate.
_Avoid_: Neighbourhood, area

**Site Score**:
The weighted sum of every Score at a location, used to rank locations that pass every Constraint.
_Avoid_: Total score, fitness

**Estimate**:
The part of the Site Score that a Sighting can judge, used only to choose where to Survey; never a Candidate Site's Site Score.
_Avoid_: Coarse score

**Built-in Constraints and Scores**:
The Constraints and Scores the mod ships with, in force in every world unless a Datapack replaces or turns them off.
_Avoid_: Defaults, base set

**Datapack**:
A set of Constraints and Scores a modpack admin layers over the Built-in ones: each entry adds a new one, replaces the Built-in one with the same ID, or turns one off.
_Avoid_: Pack, override

**Site Map**:
A pannable, zoomable top-down map of a seed's biomes with its Regions, Candidate Sites and Region Searches drawn over it, used to tune Constraints and Scores.
_Avoid_: Preview, world map

**Site Map Viewer**:
The tool, available to modpack admins, that shows the Site Map for any seed and lets them inspect any location's Survey, Constraint verdicts and Scores.

**Region Search**:
The record of how one Region's Candidate Site was chosen: every Sighting and Survey taken, which Constraint ruled each out, each Estimate and Site Score, and which coarse cells were refined.
_Avoid_: Trace, debug info, search log

**Active Civilization**:
A civilization that has claimed a Start Site and has not fallen.
_Avoid_: Civ, active civ list
