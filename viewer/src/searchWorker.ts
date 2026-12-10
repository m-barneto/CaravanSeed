import type { ConstraintsAndScores, ScoreTerm } from './constraintsAndScores.js'
import { parseConstraintsAndScores, scoreTerms } from './constraintsAndScores.js'
import { LruMap } from './lru.js'
import type { RegionGrid } from './regionGrid.js'
import type { RegionSearch } from './regionSearch.js'
import { searchRegion } from './regionSearch.js'
import type { ConstraintsAndScoresJson } from './settings.js'
import type { Survey } from './surveyor.js'
import { createSurveyor } from './surveyor.js'
import type { WorldRequest } from './worldgenWorker.js'
import { serveWorldRequests } from './worldgenWorker.js'

// key is the same for every request with the same Constraints and Scores.
export type SearchSettingsRequest = { key: string, regionGrid: RegionGrid, constraintsAndScores: ConstraintsAndScoresJson }

export type SearchWorkerRequest = { world: WorldRequest, search: SearchSettingsRequest }
	& ({ kind: 'search', regionX: number, regionZ: number } | { kind: 'survey', x: number, z: number })
export type SearchWorkerResult = { search: RegionSearch } | { survey: Survey, terms: ScoreTerm[] }

const parsed = new LruMap<string, ConstraintsAndScores>(3)

serveWorldRequests<SearchWorkerRequest>((request, world, worldgen) => {
	const { key, regionGrid, constraintsAndScores } = request.search
	const surveyor = createSurveyor(world, regionGrid)
	const data = parsed.getOrCreate(key, () => parseConstraintsAndScores(constraintsAndScores.constraints, constraintsAndScores.scores, worldgen.biomeRegistry))
	if (request.kind === 'search') {
		return { response: { search: searchRegion({ grid: regionGrid, x: request.regionX, z: request.regionZ }, surveyor, data) } satisfies SearchWorkerResult }
	}
	const survey = surveyor.survey(request.x, request.z)
	return { response: { survey, terms: scoreTerms(data, survey, surveyor) } satisfies SearchWorkerResult }
})
