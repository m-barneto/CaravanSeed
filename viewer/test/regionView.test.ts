import { describe, expect, test } from 'vitest'
import { createRegionGrid } from '../src/regionGrid.js'
import type { RegionSearch } from '../src/regionSearch.js'
import { recordsAt, regionsOnScreen } from '../src/regionView.js'
import type { Sighting } from '../src/surveyor.js'

const grid = createRegionGrid({ size: 512, fineSpacing: 4, margin: 64, coarseSpacing: 32, refinedCells: 4 })

describe('regionsOnScreen', () => {
	const screen = { minX: -600, minZ: -100, maxX: 400, maxZ: 512 }

	test('lists every Region the screen touches, nearest the centre first', () => {
		expect(regionsOnScreen(grid, screen, -2)).toEqual([{ x: -1, z: 0 }, { x: 0, z: 0 }, { x: -1, z: -1 }, { x: 0, z: -1 }, { x: -2, z: 0 }, { x: -2, z: -1 }])
	})

	test('lists none once a Region is less than 128 pixels wide', () => {
		expect(regionsOnScreen(grid, screen, -3)).toEqual([])
		expect(regionsOnScreen(createRegionGrid({ ...grid, size: 1024 }), screen, -3)).toHaveLength(4)
	})
})

describe('recordsAt', () => {
	const region = { grid, x: 0, z: 0 }
	const sighting = (x: number, z: number): Sighting => ({ region, x, z, groundHeight: 70, seaLevel: 63, surfaceBiome: 'minecraft:plains', biomeTie: false })
	const search: RegionSearch = {
		region,
		sightings: [{ sighting: sighting(80, 80), ruledOutBy: null, estimate: 1, refined: true }],
		surveys: [{ survey: { sighting: sighting(68, 92), beneath: [], biomeTie: false }, ruledOutBy: null, siteScore: 1 }],
		candidateSite: null,
	}

	test('finds the coarse Sighting whose cell holds the block and the fine Survey whose square holds it', () => {
		expect(recordsAt(search, 71, 95)).toEqual({ sighting: search.sightings[0], survey: search.surveys[0] })
		expect(recordsAt(search, 72, 95)).toEqual({ sighting: search.sightings[0], survey: undefined })
		expect(recordsAt(search, 96, 64)).toEqual({ sighting: undefined, survey: undefined })
	})
})
