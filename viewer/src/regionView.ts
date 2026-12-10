import type { RegionGrid } from './regionGrid.js'
import type { JudgedSighting, JudgedSurvey, RegionSearch } from './regionSearch.js'

export const MIN_REGION_PIXELS = 128

// Block coordinates; max is exclusive.
export type BlockBounds = { minX: number, minZ: number, maxX: number, maxZ: number }

export type RegionCoords = { x: number, z: number }

export function regionsVisibleAtZoom(grid: RegionGrid, zoom: number) {
	return grid.size * 2 ** zoom >= MIN_REGION_PIXELS
}

export function regionsOnScreen(grid: RegionGrid, bounds: BlockBounds, zoom: number): RegionCoords[] {
	if (!regionsVisibleAtZoom(grid, zoom)) return []
	const centreX = (bounds.minX + bounds.maxX) / 2
	const centreZ = (bounds.minZ + bounds.maxZ) / 2
	const distanceToCentre = ({ x, z }: RegionCoords) => Math.hypot((x + 0.5) * grid.size - centreX, (z + 0.5) * grid.size - centreZ)
	const regions: RegionCoords[] = []
	for (let x = Math.floor(bounds.minX / grid.size); x * grid.size < bounds.maxX; x++) {
		for (let z = Math.floor(bounds.minZ / grid.size); z * grid.size < bounds.maxZ; z++) {
			regions.push({ x, z })
		}
	}
	return regions.sort((a, b) => distanceToCentre(a) - distanceToCentre(b))
}

export type RecordsAtBlock = { sighting: JudgedSighting | undefined, survey: JudgedSurvey | undefined }

export function recordsAt(search: RegionSearch, x: number, z: number): RecordsAtBlock {
	const { coarseSpacing, fineSpacing } = search.region.grid
	const half = coarseSpacing / 2
	const within = (from: number, width: number, at: number) => at >= from && at < from + width
	return {
		sighting: search.sightings.find(({ sighting }) => within(sighting.x - half, coarseSpacing, x) && within(sighting.z - half, coarseSpacing, z)),
		survey: search.surveys.find(({ survey }) => within(survey.sighting.x, fineSpacing, x) && within(survey.sighting.z, fineSpacing, z)),
	}
}
