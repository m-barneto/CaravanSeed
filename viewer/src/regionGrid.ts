import { InvalidFields } from './invalidFields.js'

export type RegionGrid = { size: number, fineSpacing: number, margin: number, coarseSpacing: number, refinedCells: number }

// x and z count Regions, not blocks.
export type Region = { grid: RegionGrid, x: number, z: number }

export function createRegionGrid(grid: RegionGrid): RegionGrid {
	const { size, fineSpacing, margin, coarseSpacing, refinedCells } = grid
	if (!isPowerOfTwo(size)) {
		throw invalid('size', `Region size must be a power of two, not ${size}`)
	}
	if (!isPowerOfTwo(fineSpacing) || fineSpacing > size) {
		throw invalid('fineSpacing', `Fine spacing must be a power of two no more than the Region size, not ${fineSpacing}`)
	}
	if (!Number.isInteger(margin) || margin < 0 || margin >= size / 2) {
		throw invalid('margin', `Region Margin must be at least 0 and less than half the Region size, not ${margin}`)
	}
	if (!isPowerOfTwo(coarseSpacing) || coarseSpacing < fineSpacing || coarseSpacing > size) {
		throw invalid('coarseSpacing', `Coarse spacing must be a power of two from fine spacing to the Region size, not ${coarseSpacing}`)
	}
	if (!Number.isInteger(refinedCells) || refinedCells < 1) {
		throw invalid('refinedCells', `Refined cells must be at least 1, not ${refinedCells}`)
	}
	return { size, fineSpacing, margin, coarseSpacing, refinedCells }
}

function invalid(field: keyof RegionGrid, message: string) {
	return new InvalidFields([{ field: `regionGrid.${field}`, message }])
}

function isPowerOfTwo(value: number) {
	return Number.isInteger(value) && value > 0 && value <= 2 ** 30 && (value & (value - 1)) === 0
}

export function regionAt(grid: RegionGrid, x: number, z: number): Region {
	return { grid, x: Math.floor(x / grid.size), z: Math.floor(z / grid.size) }
}

export function minBlockX(region: Region) {
	return region.x * region.grid.size
}

export function minBlockZ(region: Region) {
	return region.z * region.grid.size
}
