import type { ConstraintsAndScores } from './constraintsAndScores.js'
import type { ScoreTerm } from './constraintsAndScores.js'
import { ruledOutBy, ruledOutBySighting, scoreTerms, sumOfTerms } from './constraintsAndScores.js'
import type { Region } from './regionGrid.js'
import { minBlockX, minBlockZ } from './regionGrid.js'
import type { Sighting, Surroundings, Survey, Surveyor } from './surveyor.js'
import type { BiomeReading } from './world.js'

export type JudgedSighting = { sighting: Sighting, ruledOutBy: string | null }

export type JudgedSurvey = { survey: Survey, ruledOutBy: string | null, siteScore: number, terms: ScoreTerm[] }

// y is the ground height.
export type CandidateSite = { region: Region, x: number, y: number, z: number, siteScore: number, terms: ScoreTerm[] }

export type RegionSearch = { region: Region, sightings: JudgedSighting[], surveys: JudgedSurvey[], candidateSite: CandidateSite | null }

export function searchRegion(region: Region, surveyor: Surveyor, data: ConstraintsAndScores, minimumSiteScore: number): RegionSearch {
	const { grid } = region
	const half = grid.coarseSpacing / 2
	const sighted: Sighting[] = []
	for (let dx = half; dx < grid.size; dx += grid.coarseSpacing) {
		for (let dz = half; dz < grid.size; dz += grid.coarseSpacing) {
			sighted.push(surveyor.sight(minBlockX(region) + dx, minBlockZ(region) + dz))
		}
	}
	// Like RegionSearch.CoarseCellBiomes: the surface biome at each coarse cell centre read so far.
	const cellBiomes = new Map<string, BiomeReading>(sighted.map(sighting => [`${sighting.x},${sighting.z}`, { biome: sighting.surfaceBiome, biomeTie: sighting.biomeTie }]))
	const surroundings: Surroundings = {
		groundHeight: surveyor.groundHeight,
		biomeAt: surveyor.biomeAt,
		surfaceBiomeAt: (x, z) => {
			const key = `${x},${z}`
			let reading = cellBiomes.get(key)
			if (!reading) {
				reading = surveyor.surfaceBiomeAt(x, z)
				cellBiomes.set(key, reading)
			}
			return reading
		},
	}
	const judged: JudgedSighting[] = sighted.map(sighting => ({ sighting, ruledOutBy: ruledOutBySighting(data, sighting, surroundings) }))
	const surveys: JudgedSurvey[] = judged
		.filter(j => j.ruledOutBy === null && !j.sighting.biomeTie)
		.map(({ sighting }) => {
			const survey = surveyor.survey(sighting.x, sighting.z)
			const terms = scoreTerms(data, survey, surroundings)
			return { survey, ruledOutBy: ruledOutBy(data, survey, surroundings), siteScore: sumOfTerms(terms), terms }
		})
	let best: JudgedSurvey | null = null
	for (const judgedSurvey of surveys) {
		if (judgedSurvey.ruledOutBy !== null || judgedSurvey.survey.biomeTie) continue
		if (best === null || compareSurveys(judgedSurvey, best) < 0) {
			best = judgedSurvey
		}
	}
	const candidateSite = best && best.siteScore >= minimumSiteScore ? {
		region,
		x: best.survey.sighting.x,
		y: best.survey.sighting.groundHeight,
		z: best.survey.sighting.z,
		siteScore: best.siteScore,
		terms: best.terms,
	} : null
	return { region, sightings: judged, surveys, candidateSite }
}

function compareSurveys(a: JudgedSurvey, b: JudgedSurvey) {
	return compareNumbers(b.siteScore, a.siteScore) || a.survey.sighting.x - b.survey.sighting.x || a.survey.sighting.z - b.survey.sighting.z
}

function compareNumbers(a: number, b: number) {
	return a < b ? -1 : a > b ? 1 : 0
}
