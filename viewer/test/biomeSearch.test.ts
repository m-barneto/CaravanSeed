import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { nearestBiomes } from '../src/biomeSearch.js'
import type { BiomeTableEntry, Climate } from '../src/world.js'

const FIXTURES = join(import.meta.dirname, '../../fixtures')
const PARAMETERS = ['temperature', 'humidity', 'continentalness', 'erosion', 'depth', 'weirdness'] as const
const RANDOM_CLIMATES = 10_000
const TABLE_EDGE_CLIMATES = 10_000

function readJson(path: string) {
	return JSON.parse(readFileSync(path, 'utf8'))
}

function linearScanNearestBiomes(table: BiomeTableEntry[], climate: Climate): string[] {
	let best = Infinity
	let biomes: string[] = []
	for (const entry of table) {
		let distance = entry.offset * entry.offset
		PARAMETERS.forEach((p, i) => {
			const [min, max] = entry[p]
			const d = Math.max(climate[i] - max, min - climate[i], 0)
			distance += d * d
		})
		if (distance < best) {
			best = distance
			biomes = [entry.biome]
		} else if (distance === best && !biomes.includes(entry.biome)) {
			biomes.push(entry.biome)
		}
	}
	return biomes
}

function seededRandom(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

describe.each([['tectonic-default', 1], ['tectonic-variant', 2]])('%s', (settings, seed) => {
	const dir = join(FIXTURES, settings)
	const table: BiomeTableEntry[] = readJson(join(dir, 'overworld_biome_table.json')).entries
	const random = seededRandom(seed)
	const randomInt = (least: number, most: number) => least + Math.floor(random() * (most - least + 1))

	const fixtureClimates: Climate[] = readdirSync(dir)
		.filter(f => f.startsWith('seed_'))
		.flatMap(f => readJson(join(dir, f)).points.map((p: { climate: Climate }) => p.climate))
	const randomClimates = Array.from({ length: RANDOM_CLIMATES }, () => PARAMETERS.map(() => randomInt(-25_000, 25_000)) as Climate)
	const tableEdgeClimates = Array.from({ length: TABLE_EDGE_CLIMATES }, () => PARAMETERS.map(p => {
		const [min, max] = table[randomInt(0, table.length - 1)][p]
		return [min, max][randomInt(0, 1)] + randomInt(-1, 1)
	}) as Climate)

	test('matches a linear scan, biomes and order, at fixture points, random climates and climates on and beside table edges', () => {
		const climates = [...fixtureClimates, ...randomClimates, ...tableEdgeClimates]
		const expected = climates.map(climate => linearScanNearestBiomes(table, climate))
		expect(climates.map(climate => nearestBiomes(table, climate))).toEqual(expected)
		expect(expected.filter(biomes => biomes.length > 1).length).toBeGreaterThan(1000)
	}, 120_000)
})
