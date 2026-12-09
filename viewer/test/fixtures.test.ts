import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { parseTectonicConfig } from '../src/tectonic.js'
import type { BiomeTableEntry, Climate, DatapackFile } from '../src/world.js'
import { createWorld, nearestBiomes } from '../src/world.js'

const FIXTURES = join(import.meta.dirname, '../../fixtures')

type Point = { x: number, z: number, ground: number, biome: string, climate: Climate }

// Points where the mod's aquifer barriers decide the ground, which the viewer doesn't reproduce yet (ADR-0005).
const AQUIFER_BARRIER_GAPS: string[] = []

function readDatapack(root: string): DatapackFile[] {
	return readdirSync(root, { recursive: true, encoding: 'utf8' })
		.filter(f => f.endsWith('.json'))
		.map(f => ({ path: relative(root, join(root, f)).replaceAll('\\', '/'), json: readJson(join(root, f)) }))
}

function readJson(path: string) {
	return JSON.parse(readFileSync(path, 'utf8'))
}

const datapacks = [
	...readDatapack(join(FIXTURES, 'vanilla-1.21.1')),
	...readDatapack(join(FIXTURES, 'tectonic-3.0.28')),
]

describe.each(['tectonic-default', 'tectonic-variant'])('%s', settings => {
	const dir = join(FIXTURES, settings)
	const config = parseTectonicConfig(readFileSync(join(dir, 'tectonic.json'), 'utf8'))
	const table: BiomeTableEntry[] = readJson(join(dir, 'overworld_biome_table.json')).entries
	const seeds = readdirSync(dir).filter(f => f.startsWith('seed_'))

	test.each(seeds)('%s', file => {
		const fixture = readJson(join(dir, file))
		const world = createWorld(datapacks, config, BigInt(fixture.seed))
		expect(world.seaLevel).toBe(fixture.sea_level)

		const mismatches: string[] = []
		for (const p of fixture.points as Point[]) {
			const at = `${settings} seed ${fixture.seed} (${p.x}, ${p.z})`
			const ground = world.ground(p.x, p.z)
			if (ground !== p.ground && !AQUIFER_BARRIER_GAPS.includes(at)) {
				mismatches.push(`${at}: ground ${ground}, expected ${p.ground}`)
			}
			const climate = world.climate(p.x, p.ground, p.z)
			if (climate.join() !== p.climate.join()) {
				mismatches.push(`${at}: climate ${climate}, expected ${p.climate}`)
			}
			const biomes = nearestBiomes(table, climate)
			if (!biomes.includes(p.biome)) {
				mismatches.push(`${at}: biome ${biomes}, expected ${p.biome}`)
			}
		}
		expect(mismatches).toEqual([])
	}, 120_000)
})
