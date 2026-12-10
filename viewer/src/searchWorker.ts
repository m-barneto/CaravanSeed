import type { ConstraintsAndScores, ConstraintVerdict, ScoreTerm } from './constraintsAndScores.js'
import { constraintVerdicts, parseConstraintsAndScores, scoreTerms } from './constraintsAndScores.js'
import { LruMap } from './lru.js'
import type { RegionGrid } from './regionGrid.js'
import type { RegionSearch } from './regionSearch.js'
import { searchRegion } from './regionSearch.js'
import type { ConstraintsAndScoresJson } from './settings.js'
import type { CellBlock, Survey } from './surveyor.js'
import { createSurveyor, takeCellBlock } from './surveyor.js'
import type { WorldRequest } from './worldgenWorker.js'
import { serveWorldRequests } from './worldgenWorker.js'

// key is the same for every request with the same Constraints and Scores.
export type SearchSettingsRequest = { key: string, regionGrid: RegionGrid, minimumSiteScore: number, constraintsAndScores: ConstraintsAndScoresJson }

// cells are the cell blocks taken so far around the Region searched or surveyed, so it need not read them again.
export type SearchWorkerRequest = { world: WorldRequest, search: SearchSettingsRequest }
	& ({ kind: 'cells', regionX: number, regionZ: number }
		| { kind: 'search', regionX: number, regionZ: number, cells: CellBlock[] }
		| { kind: 'survey', x: number, z: number, cells: CellBlock[] })
export type SearchWorkerResult = { cells: CellBlock } | { search: RegionSearch } | { survey: Survey, terms: ScoreTerm[], verdicts: ConstraintVerdict[] }

const parsed = new LruMap<string, ConstraintsAndScores>(3)

serveWorldRequests<SearchWorkerRequest>((request, world, worldgen) => {
	const { key, regionGrid, minimumSiteScore, constraintsAndScores } = request.search
	if (request.kind === 'cells') {
		const cells = takeCellBlock(createSurveyor(world, regionGrid), { grid: regionGrid, x: request.regionX, z: request.regionZ })
		return { response: { cells } satisfies SearchWorkerResult }
	}
	const surveyor = createSurveyor(world, regionGrid, request.cells)
	const data = parsed.getOrCreate(key, () => parseConstraintsAndScores(constraintsAndScores.constraints, constraintsAndScores.scores, worldgen.biomeRegistry))
	if (request.kind === 'search') {
		return { response: { search: searchRegion({ grid: regionGrid, x: request.regionX, z: request.regionZ }, surveyor, data, minimumSiteScore) } satisfies SearchWorkerResult }
	}
	const survey = surveyor.survey(request.x, request.z)
	return { response: { survey, terms: scoreTerms(data, survey, surveyor), verdicts: constraintVerdicts(data, survey, surveyor) } satisfies SearchWorkerResult }
})
