import type { ConstraintsAndScores } from './constraintsAndScores.js'
import { estimate, ruledOutBy, ruledOutBySighting, siteScore } from './constraintsAndScores.js'
import type { Region, RegionGrid } from './regionGrid.js'
import { minBlockX, minBlockZ } from './regionGrid.js'
import type { Sighting, Survey, Surveyor } from './surveyor.js'

export type JudgedSighting = { sighting: Sighting, ruledOutBy: string | null, estimate: number, refined: boolean }

export type JudgedSurvey = { survey: Survey, ruledOutBy: string | null, siteScore: number }

// y is the ground height.
export type CandidateSite = { region: Region, x: number, y: number, z: number, siteScore: number }

export type RegionSearch = { region: Region, sightings: JudgedSighting[], surveys: JudgedSurvey[], candidateSite: CandidateSite | null }

export function searchRegion(region: Region, surveyor: Surveyor, data: ConstraintsAndScores): RegionSearch {
	const { grid } = region
	const half = grid.coarseSpacing / 2
	const judged: JudgedSighting[] = []
	for (let dx = half; dx < grid.size; dx += grid.coarseSpacing) {
		for (let dz = half; dz < grid.size; dz += grid.coarseSpacing) {
			if (outsideMargin(grid, dx) && outsideMargin(grid, dz)) {
				const sighting = surveyor.sight(minBlockX(region) + dx, minBlockZ(region) + dz)
				judged.push({ sighting, ruledOutBy: ruledOutBySighting(data, sighting), estimate: estimate(data, sighting), refined: false })
			}
		}
	}
	const refined = judged
		.filter(j => j.ruledOutBy === null && !j.sighting.biomeTie)
		.sort((a, b) => compareNumbers(b.estimate, a.estimate) || a.sighting.x - b.sighting.x || a.sighting.z - b.sighting.z)
		.slice(0, grid.refinedCells)

	const surveys: JudgedSurvey[] = []
	for (const top of refined) {
		top.refined = true
		const cellX = top.sighting.x - half - minBlockX(region)
		const cellZ = top.sighting.z - half - minBlockZ(region)
		for (let dx = cellX; dx < cellX + grid.coarseSpacing; dx += grid.fineSpacing) {
			for (let dz = cellZ; dz < cellZ + grid.coarseSpacing; dz += grid.fineSpacing) {
				if (outsideMargin(grid, dx) && outsideMargin(grid, dz)) {
					const survey = surveyor.survey(minBlockX(region) + dx, minBlockZ(region) + dz)
					surveys.push({ survey, ruledOutBy: ruledOutBy(data, survey), siteScore: siteScore(data, survey) })
				}
			}
		}
	}
	let candidateSite: CandidateSite | null = null
	for (const { survey, ruledOutBy, siteScore } of surveys) {
		if (ruledOutBy !== null || survey.biomeTie) continue
		const { x, z, groundHeight } = survey.sighting
		const site = { region, x, y: groundHeight, z, siteScore }
		if (candidateSite === null || compareCandidateSites(site, candidateSite) < 0) {
			candidateSite = site
		}
	}
	return { region, sightings: judged, surveys, candidateSite }
}

function compareCandidateSites(a: CandidateSite, b: CandidateSite) {
	return compareNumbers(b.siteScore, a.siteScore) || a.x - b.x || a.z - b.z
}

function compareNumbers(a: number, b: number) {
	return a < b ? -1 : a > b ? 1 : 0
}

function outsideMargin(grid: RegionGrid, offset: number) {
	return offset >= grid.margin && offset < grid.size - grid.margin
}
