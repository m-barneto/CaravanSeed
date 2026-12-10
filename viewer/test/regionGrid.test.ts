import { expect, test } from 'vitest'
import { createRegionGrid } from '../src/regionGrid.js'

const valid = { size: 512, margin: 64, coarseSpacing: 32 }

test('accepts the edges of what the mod accepts', () => {
	for (const grid of [
		valid,
		{ size: 1, margin: 0, coarseSpacing: 1 },
		{ ...valid, margin: 255 },
		{ ...valid, coarseSpacing: 512 },
		{ ...valid, size: 2 ** 30, coarseSpacing: 2 ** 30 },
	]) {
		expect(createRegionGrid(grid)).toEqual(grid)
	}
})

test.each([
	['a Region size that is not a power of two', { size: 384 }, 'Region size must be a power of two, not 384'],
	['a Region size of 0', { size: 0 }, 'Region size must be a power of two, not 0'],
	['a Region size beyond an int', { size: 2 ** 31 }, 'Region size must be a power of two'],
	['a fractional Region size', { size: 512.5 }, 'Region size must be a power of two'],
	['a negative Region Margin', { margin: -1 }, 'Region Margin must be at least 0 and less than half the Region size, not -1'],
	['a Region Margin of half the Region size', { margin: 256 }, 'Region Margin must be at least 0 and less than half the Region size, not 256'],
	['a fractional Region Margin', { margin: 1.5 }, 'Region Margin must be at least 0'],
	['a coarse spacing of 0', { coarseSpacing: 0 }, 'Coarse spacing must be a power of two no more than the Region size, not 0'],
	['a coarse spacing above the Region size', { coarseSpacing: 1024 }, 'Coarse spacing must be a power of two no more than the Region size, not 1024'],
	['a coarse spacing that is not a power of two', { coarseSpacing: 48 }, 'Coarse spacing must be a power of two'],
	['a missing value', { margin: NaN }, 'Region Margin must be at least 0 and less than half the Region size, not NaN'],
])('rejects %s, as the mod does', (_, change, message) => {
	expect(() => createRegionGrid({ ...valid, ...change })).toThrow(message)
})
