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

**Candidate Site**:
The location with the highest Site Score found in a Region that passes every Constraint, determined by the world seed, the Region, and the Constraints and Scores in force. Areas the search judges unpromising are never refined, so a better location can exist in the Region and go unfound.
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

**Sample**:
What the world's own generation would produce at one location: the height of the solid ground, the sea level, the biome at the surface and the biomes beneath it.
_Avoid_: Probe, reading

**Surface Sample**:
The lighter reading taken where a full Sample is not yet needed: the height of the solid ground, the sea level and the biome at the surface, with no biomes beneath.
_Avoid_: Coarse sample, partial Sample

**Constraint**:
A rule that disqualifies a location from being a Start Site outright (e.g. "not in an ocean"), judged from that location's Sample alone.
_Avoid_: Filter

**Score**:
One weighted measure, from 0 to 1, of how desirable a location is as a Start Site, judged from that location's Sample alone.

**Site Score**:
The weighted sum of every Score at a location, used to rank locations that pass every Constraint.
_Avoid_: Total score, fitness

**Site Map**:
A top-down image of a seed's biomes with its Regions, Candidate Sites and Scores drawn over it, used to tune Constraints and Scores.
_Avoid_: Preview, world map

**Site Map Viewer**:
The tool, available to modpack admins, that renders Site Maps for any seed.

**Active Civilization**:
A civilization that has claimed a Start Site and has not fallen.
_Avoid_: Civ, active civ list
