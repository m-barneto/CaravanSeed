import type { ConstraintsAndScores } from './constraintsAndScores.js'
import type { ScoreTerm } from './constraintsAndScores.js'
import { ruledOutBy, ruledOutBySighting, scoreTerms, siteScore } from './constraintsAndScores.js'
import type { Region, RegionGrid } from './regionGrid.js'
import { minBlockX, minBlockZ } from './regionGrid.js'
import type { Sighting, Survey, Surveyor } from './surveyor.js'

export type JudgedSighting = { sighting: Sighting, ruledOutBy: string | null }

export type JudgedSurvey = { survey: Survey, ruledOutBy: string | null, siteScore: number }

// y is the ground height.
export type CandidateSite = { region: Region, x: number, y: number, z: number, siteScore: number, terms: ScoreTerm[] }

export type RegionSearch = { region: Region, sightings: JudgedSighting[], surveys: JudgedSurvey[], candidateSite: CandidateSite | null }

export function searchRegion(region: Region, surveyor: Surveyor, data: ConstraintsAndScores): RegionSearch {
	const { grid } = region
	const half = grid.coarseSpacing / 2
	const judged: JudgedSighting[] = []
	for (let dx = half; dx < grid.size; dx += grid.coarseSpacing) {
		for (let dz = half; dz < grid.size; dz += grid.coarseSpacing) {
			if (outsideMargin(grid, dx) && outsideMargin(grid, dz)) {
				const sighting = surveyor.sight(minBlockX(region) + dx, minBlockZ(region) + dz)
				judged.push({ sighting, ruledOutBy: ruledOutBySighting(data, sighting) })
			}
		}
	}
	const surveys: JudgedSurvey[] = judged
		.filter(j => j.ruledOutBy === null && !j.sighting.biomeTie)
		.map(({ sighting }) => {
			const survey = surveyor.survey(sighting.x, sighting.z)
			return { survey, ruledOutBy: ruledOutBy(data, survey), siteScore: siteScore(data, survey, surveyor) }
		})
	let best: JudgedSurvey | null = null
	for (const judgedSurvey of surveys) {
		if (judgedSurvey.ruledOutBy !== null || judgedSurvey.survey.biomeTie) continue
		if (best === null || compareSurveys(judgedSurvey, best) < 0) {
			best = judgedSurvey
		}
	}
	const candidateSite = best && {
		region,
		x: best.survey.sighting.x,
		y: best.survey.sighting.groundHeight,
		z: best.survey.sighting.z,
		siteScore: best.siteScore,
		terms: scoreTerms(data, best.survey, surveyor),
	}
	return { region, sightings: judged, surveys, candidateSite }
}

function compareSurveys(a: JudgedSurvey, b: JudgedSurvey) {
	return compareNumbers(b.siteScore, a.siteScore) || a.survey.sighting.x - b.survey.sighting.x || a.survey.sighting.z - b.survey.sighting.z
}

function compareNumbers(a: number, b: number) {
	return a < b ? -1 : a > b ? 1 : 0
}

function outsideMargin(grid: RegionGrid, offset: number) {
	return offset >= grid.margin && offset < grid.size - grid.margin
}
