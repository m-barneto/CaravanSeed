import type { BiomeTableEntry, Climate } from './world.js'

const PARAMETERS = ['temperature', 'humidity', 'continentalness', 'erosion', 'depth', 'weirdness'] as const
const DIMENSIONS = PARAMETERS.length
const LEAF_SIZE = 8

type Boxes = { low: Float64Array, high: Float64Array, offsetSquared: Float64Array }

const searches = new WeakMap<BiomeTableEntry[], (climate: Climate) => string[]>()

// Every biome at the least distance from the climate, in table order. Minecraft picks one of them depending on what it looked up before.
export function nearestBiomes(table: BiomeTableEntry[], climate: Climate): string[] {
	let search = searches.get(table)
	if (!search) {
		search = createBiomeSearch(table)
		searches.set(table, search)
	}
	return search(climate)
}

function createBiomeSearch(table: BiomeTableEntry[]): (climate: Climate) => string[] {
	const entries: Boxes = { low: new Float64Array(table.length * DIMENSIONS), high: new Float64Array(table.length * DIMENSIONS), offsetSquared: new Float64Array(table.length) }
	table.forEach((entry, index) => {
		PARAMETERS.forEach((p, i) => {
			entries.low[index * DIMENSIONS + i] = entry[p][0]
			entries.high[index * DIMENSIONS + i] = entry[p][1]
		})
		entries.offsetSquared[index] = entry.offset * entry.offset
	})
	const { nodes, firstChild, secondChild, leafStart, leafEnd, order } = buildTree(entries, table.length)

	return climate => {
		let best = Infinity
		const nearest: number[] = []
		const visit = (node: number) => {
			if (firstChild[node] < 0) {
				for (let k = leafStart[node]; k < leafEnd[node]; k++) {
					const entry = order[k]
					const distance = distanceTo(entries, entry, climate)
					if (distance < best) {
						best = distance
						nearest.length = 0
						nearest.push(entry)
					} else if (distance === best) {
						nearest.push(entry)
					}
				}
				return
			}
			const first = firstChild[node]
			const second = secondChild[node]
			const firstBound = distanceTo(nodes, first, climate)
			const secondBound = distanceTo(nodes, second, climate)
			if (firstBound <= secondBound) {
				if (firstBound <= best) visit(first)
				if (secondBound <= best) visit(second)
			} else {
				if (secondBound <= best) visit(second)
				if (firstBound <= best) visit(first)
			}
		}
		visit(0)
		nearest.sort((a, b) => a - b)
		const biomes: string[] = []
		for (const entry of nearest) {
			if (!biomes.includes(table[entry].biome)) biomes.push(table[entry].biome)
		}
		return biomes
	}
}

function distanceTo(boxes: Boxes, index: number, climate: Climate): number {
	let distance = boxes.offsetSquared[index]
	for (let i = 0; i < DIMENSIONS; i++) {
		const d = Math.max(climate[i] - boxes.high[index * DIMENSIONS + i], boxes.low[index * DIMENSIONS + i] - climate[i], 0)
		distance += d * d
	}
	return distance
}

function buildTree(entries: Boxes, count: number) {
	const order = Int32Array.from({ length: count }, (_, i) => i)
	const low: number[] = []
	const high: number[] = []
	const offsetSquared: number[] = []
	const firstChild: number[] = []
	const secondChild: number[] = []
	const leafStart: number[] = []
	const leafEnd: number[] = []

	const build = (start: number, end: number): number => {
		const node = offsetSquared.length
		const nodeLow = new Array<number>(DIMENSIONS).fill(Infinity)
		const nodeHigh = new Array<number>(DIMENSIONS).fill(-Infinity)
		let leastOffsetSquared = Infinity
		for (let k = start; k < end; k++) {
			const entry = order[k]
			for (let i = 0; i < DIMENSIONS; i++) {
				nodeLow[i] = Math.min(nodeLow[i], entries.low[entry * DIMENSIONS + i])
				nodeHigh[i] = Math.max(nodeHigh[i], entries.high[entry * DIMENSIONS + i])
			}
			leastOffsetSquared = Math.min(leastOffsetSquared, entries.offsetSquared[entry])
		}
		low.push(...nodeLow)
		high.push(...nodeHigh)
		offsetSquared.push(leastOffsetSquared)
		firstChild.push(-1)
		secondChild.push(-1)
		leafStart.push(start)
		leafEnd.push(end)
		if (end - start <= LEAF_SIZE) return node

		const centre = (entry: number, i: number) => entries.low[entry * DIMENSIONS + i] + entries.high[entry * DIMENSIONS + i]
		let splitDimension = 0
		let widestSpread = -1
		for (let i = 0; i < DIMENSIONS; i++) {
			let least = Infinity
			let most = -Infinity
			for (let k = start; k < end; k++) {
				least = Math.min(least, centre(order[k], i))
				most = Math.max(most, centre(order[k], i))
			}
			if (most - least > widestSpread) {
				widestSpread = most - least
				splitDimension = i
			}
		}
		order.subarray(start, end).sort((a, b) => centre(a, splitDimension) - centre(b, splitDimension))
		const middle = (start + end) >> 1
		firstChild[node] = build(start, middle)
		secondChild[node] = build(middle, end)
		return node
	}
	build(0, count)

	return {
		nodes: { low: Float64Array.from(low), high: Float64Array.from(high), offsetSquared: Float64Array.from(offsetSquared) },
		firstChild: Int32Array.from(firstChild),
		secondChild: Int32Array.from(secondChild),
		leafStart: Int32Array.from(leafStart),
		leafEnd: Int32Array.from(leafEnd),
		order,
	}
}
