import { BlockPos, BlockState, ChunkPos } from '../core/index.js'
import type { PositionalRandom } from '../math/index.js'
import { clamp, clampedMap, map } from '../math/index.js'
import { computeIfAbsent } from '../util/index.js'
import type { DensityFunction } from './DensityFunction.js'
import type { NoiseChunk } from './NoiseChunk.js'
import type { NoiseRouter } from './NoiseRouter.js'

export class FluidStatus {
	constructor(
		public readonly level: number,
		public readonly type: BlockState,
	) {}

	public at(level: number) {
		return level < this.level ? this.type : BlockState.AIR
	}
}

export type FluidPicker = (x: number, y: number, z: number) => FluidStatus

export interface Aquifer {
	compute(context: DensityFunction.Context, density: number): BlockState | undefined
}

export namespace Aquifer {
	export function createDisabled(fluidPicker: FluidPicker): Aquifer {
		return {
			compute({ x, y, z }: DensityFunction.Context, density) {
				if (density > 0) {
					return undefined
				}
				return fluidPicker(x, y, z).at(y)
			},
		}
	}
}

export class NoiseAquifer implements Aquifer {
	private static readonly INTEGER_MAX_VALUE = 2147483647
	private static readonly WAY_BELOW_MIN_Y = -32512

	private static readonly SURFACE_SAMPLING_OFFSETS_IN_CHUNKS: [number, number][] = [[0, 0], [-2, -1], [-1, -1], [0, -1], [1, -1], [-3, 0], [-2, 0], [-1, 0], [1, 0], [-2, 1], [-1, 1], [0, 1], [1, 1]]

	private readonly minGridX: number
	private readonly minGridY: number
	private readonly minGridZ: number
	private readonly gridSizeX: number
	private readonly gridSizeZ: number
	private readonly gridSize: number

	private readonly aquiferCache: (FluidStatus | undefined)[]
	private readonly aquiferLocationCache: (BlockPos | undefined)[]

	constructor(
		private readonly noiseChunk: NoiseChunk,
		chunkPos: ChunkPos,
		private readonly router: NoiseRouter,
		private readonly random: PositionalRandom,
		minY: number,
		height: number,
		private readonly globalFluidPicker: FluidPicker,
	) {
		this.minGridX = NoiseAquifer.gridX(ChunkPos.minBlockX(chunkPos)) - 1
		this.gridSizeX = NoiseAquifer.gridX(ChunkPos.maxBlockX(chunkPos)) + 1 - this.minGridX + 1
		this.minGridY = NoiseAquifer.gridY(minY) - 1
		const gridSizeY = NoiseAquifer.gridY(minY + height) + 1 - this.minGridY + 1
		this.minGridZ = NoiseAquifer.gridZ(ChunkPos.minBlockZ(chunkPos)) - 1
		this.gridSizeZ = NoiseAquifer.gridZ(ChunkPos.maxBlockZ(chunkPos)) + 1 - this.minGridZ + 1
		this.gridSize = this.gridSizeX * gridSizeY * this.gridSizeZ
		this.aquiferCache = Array(this.gridSize).fill(undefined)
		this.aquiferLocationCache = Array(this.gridSize).fill(undefined)
	}

	public compute(context: DensityFunction.Context, density: number) {
		const { x, y, z } = context
		if (density > 0) {
			return undefined
		}
		if (this.globalFluidPicker(x, y, z).at(y).is(BlockState.LAVA)) {
			return BlockState.LAVA
		}
		const gridX = NoiseAquifer.gridX(x - 5)
		const gridY = NoiseAquifer.gridY(y + 1)
		const gridZ = NoiseAquifer.gridZ(z - 5)
		let distance1 = NoiseAquifer.INTEGER_MAX_VALUE
		let distance2 = NoiseAquifer.INTEGER_MAX_VALUE
		let distance3 = NoiseAquifer.INTEGER_MAX_VALUE
		let location1 = BlockPos.ZERO
		let location2 = BlockPos.ZERO
		let location3 = BlockPos.ZERO
		for (let xOffset = 0; xOffset <= 1; xOffset += 1) {
			for (let yOffset = -1; yOffset <= 1; yOffset += 1) {
				for (let zOffset = 0; zOffset <= 1; zOffset += 1) {
					const location = this.getLocation(gridX + xOffset, gridY + yOffset, gridZ + zOffset)
					const dx = location[0] - x
					const dy = location[1] - y
					const dz = location[2] - z
					const distance = dx * dx + dy * dy + dz * dz
					if (distance1 >= distance) {
						location3 = location2
						location2 = location1
						location1 = location
						distance3 = distance2
						distance2 = distance1
						distance1 = distance
					} else if (distance2 >= distance) {
						location3 = location2
						location2 = location
						distance3 = distance2
						distance2 = distance
					} else if (distance3 >= distance) {
						location3 = location
						distance3 = distance
					}
				}
			}
		}

		const status1 = this.getAquiferStatus(location1)
		const similarity12 = NoiseAquifer.similarity(distance1, distance2)
		const state = status1.at(y)
		if (similarity12 <= 0) {
			return state
		}
		if (state.is(BlockState.WATER) && this.globalFluidPicker(x, y - 1, z).at(y - 1).is(BlockState.LAVA)) {
			return state
		}
		let barrier = NaN
		const barrierAt = () => {
			if (Number.isNaN(barrier)) {
				barrier = this.router.barrier.compute(context)
			}
			return barrier
		}
		const status2 = this.getAquiferStatus(location2)
		if (density + similarity12 * NoiseAquifer.calculatePressure(y, barrierAt, status1, status2) > 0) {
			return undefined
		}
		const status3 = this.getAquiferStatus(location3)
		const similarity13 = NoiseAquifer.similarity(distance1, distance3)
		if (similarity13 > 0 && density + similarity12 * similarity13 * NoiseAquifer.calculatePressure(y, barrierAt, status1, status3) > 0) {
			return undefined
		}
		const similarity23 = NoiseAquifer.similarity(distance2, distance3)
		if (similarity23 > 0 && density + similarity12 * similarity23 * NoiseAquifer.calculatePressure(y, barrierAt, status2, status3) > 0) {
			return undefined
		}
		return state
	}

	private static similarity(firstDistance: number, secondDistance: number) {
		return 1 - Math.abs(secondDistance - firstDistance) / 25
	}

	private static calculatePressure(y: number, barrierAt: () => number, firstFluid: FluidStatus, secondFluid: FluidStatus) {
		const first = firstFluid.at(y)
		const second = secondFluid.at(y)
		if ((first.is(BlockState.LAVA) && second.is(BlockState.WATER)) || (first.is(BlockState.WATER) && second.is(BlockState.LAVA))) {
			return 2
		}
		const levelDifference = Math.abs(firstFluid.level - secondFluid.level)
		if (levelDifference === 0) {
			return 0
		}
		const levelMidpoint = 0.5 * (firstFluid.level + secondFluid.level)
		const aboveMidpoint = y + 0.5 - levelMidpoint
		const halfDifference = levelDifference / 2
		const distanceFromMidpoint = halfDifference - Math.abs(aboveMidpoint)
		let pressure: number
		if (aboveMidpoint > 0) {
			pressure = distanceFromMidpoint > 0 ? distanceFromMidpoint / 1.5 : distanceFromMidpoint / 2.5
		} else {
			const shifted = 3 + distanceFromMidpoint
			pressure = shifted > 0 ? shifted / 3 : shifted / 10
		}
		const barrier = pressure < -2 || pressure > 2 ? 0 : barrierAt()
		return 2 * (barrier + pressure)
	}

	private getLocation(gridX: number, gridY: number, gridZ: number) {
		const index = this.getIndex(gridX, gridY, gridZ)
		const cached = this.aquiferLocationCache[index]
		if (cached !== undefined) {
			return cached
		}
		const random = this.random.at(gridX, gridY, gridZ)
		const location = BlockPos.create(gridX * 16 + random.nextInt(10), gridY * 12 + random.nextInt(9), gridZ * 16 + random.nextInt(10))
		this.aquiferLocationCache[index] = location
		return location
	}

	private getAquiferStatus(location: BlockPos) {
		const [x, y, z] = location
		const index = this.getIndex(NoiseAquifer.gridX(x), NoiseAquifer.gridY(y), NoiseAquifer.gridZ(z))
		const cached = this.aquiferCache[index]
		if (cached !== undefined) {
			return cached
		}
		const status = this.dependsOnlyOnPointsOutsideFlatCache(x, z)
			? computeIfAbsent(this.noiseChunk.sharedCache.aquiferStatuses, `${x} ${y} ${z}`, () => this.computeFluid(x, y, z))
			: this.computeFluid(x, y, z)
		this.aquiferCache[index] = status
		return status
	}

	private dependsOnlyOnPointsOutsideFlatCache(x: number, z: number) {
		const isOutside = (pointX: number, pointZ: number) => this.noiseChunk.isOutsideFlatCache(pointX, pointZ)
		return NoiseAquifer.SURFACE_SAMPLING_OFFSETS_IN_CHUNKS.every(([chunkOffsetX, chunkOffsetZ]) => isOutside(x + (chunkOffsetX << 4), z + (chunkOffsetZ << 4)))
			&& isOutside(Math.floor(x / 16), Math.floor(z / 16))
			&& isOutside(Math.floor(x / 64), Math.floor(z / 64))
	}

	private computeFluid(x: number, y: number, z: number) {
		const globalStatus = this.globalFluidPicker(x, y, z)
		let minSurfaceLevel = NoiseAquifer.INTEGER_MAX_VALUE
		const above = y + 12
		const below = y - 12
		let fluidPresent = false
		for (const [chunkOffsetX, chunkOffsetZ] of NoiseAquifer.SURFACE_SAMPLING_OFFSETS_IN_CHUNKS) {
			const sampleX = x + (chunkOffsetX << 4)
			const sampleZ = z + (chunkOffsetZ << 4)
			const surfaceLevel = this.noiseChunk.getPreliminarySurfaceLevel(sampleX, sampleZ)
			const fluidCheckY = (surfaceLevel + 8) | 0
			const isCentre = chunkOffsetX === 0 && chunkOffsetZ === 0
			if (isCentre && below > fluidCheckY) {
				return globalStatus
			}
			const aboveFluidCheck = above > fluidCheckY
			if (aboveFluidCheck || isCentre) {
				const sampleStatus = this.globalFluidPicker(sampleX, fluidCheckY, sampleZ)
				if (!sampleStatus.at(fluidCheckY).is(BlockState.AIR)) {
					if (isCentre) {
						fluidPresent = true
					}
					if (aboveFluidCheck) {
						return sampleStatus
					}
				}
			}
			minSurfaceLevel = Math.min(minSurfaceLevel, surfaceLevel)
		}
		const surfaceLevel = this.computeSurfaceLevel(x, y, z, globalStatus, minSurfaceLevel, fluidPresent)
		return new FluidStatus(surfaceLevel, this.computeFluidType(x, y, z, globalStatus, surfaceLevel))
	}

	private computeSurfaceLevel(x: number, y: number, z: number, globalStatus: FluidStatus, maxSurfaceLevel: number, fluidPresent: boolean) {
		const context = this.noiseChunk.singlePointContext(x, y, z)
		let floodedAboveEmpty: number
		let floodedAboveGlobal: number
		if (this.isDeepDarkRegion(context)) {
			floodedAboveEmpty = -1
			floodedAboveGlobal = -1
		} else {
			const distanceBelowSurface = (maxSurfaceLevel + 8 - y) | 0
			const allowedFloodedness = fluidPresent ? clampedMap(distanceBelowSurface, 0, 64, 1, 0) : 0
			const floodedness = clamp(this.router.fluidLevelFloodedness.compute(context), -1, 1)
			floodedAboveGlobal = floodedness - map(allowedFloodedness, 1, 0, -0.3, 0.8)
			floodedAboveEmpty = floodedness - map(allowedFloodedness, 1, 0, -0.8, 0.4)
		}
		if (floodedAboveGlobal > 0) {
			return globalStatus.level
		}
		if (floodedAboveEmpty > 0) {
			return this.computeRandomizedFluidSurfaceLevel(x, y, z, maxSurfaceLevel)
		}
		return NoiseAquifer.WAY_BELOW_MIN_Y
	}

	private isDeepDarkRegion(context: DensityFunction.Context) {
		return this.router.erosion.compute(context) < Math.fround(-0.225) && this.router.depth.compute(context) > Math.fround(0.9)
	}

	private computeRandomizedFluidSurfaceLevel(x: number, y: number, z: number, maxSurfaceLevel: number) {
		const gridY = Math.floor(y / 40)
		const spread = this.router.fluidLevelSpread.compute(this.noiseChunk.singlePointContext(Math.floor(x / 16), gridY, Math.floor(z / 16))) * 10
		const quantizedSpread = Math.floor(spread / 3) * 3
		return Math.min(maxSurfaceLevel, gridY * 40 + 20 + quantizedSpread)
	}

	private computeFluidType(x: number, y: number, z: number, globalStatus: FluidStatus, surfaceLevel: number) {
		if (surfaceLevel <= -10 && surfaceLevel !== NoiseAquifer.WAY_BELOW_MIN_Y && !globalStatus.type.is(BlockState.LAVA)) {
			const lava = this.router.lava.compute(this.noiseChunk.singlePointContext(Math.floor(x / 64), Math.floor(y / 40), Math.floor(z / 64)))
			if (Math.abs(lava) > 0.3) {
				return BlockState.LAVA
			}
		}
		return globalStatus.type
	}

	private getIndex(gridX: number, gridY: number, gridZ: number) {
		const index = ((gridY - this.minGridY) * this.gridSizeZ + gridZ - this.minGridZ) * this.gridSizeX + gridX - this.minGridX
		if (index < 0 || index >= this.gridSize) {
			throw new Error(`Aquifer grid position ${gridX} ${gridY} ${gridZ} is outside this NoiseChunk's grid`)
		}
		return index
	}

	private static gridX(x: number) {
		return Math.floor(x / 16)
	}

	private static gridY(y: number) {
		return Math.floor(y / 12)
	}

	private static gridZ(z: number) {
		return Math.floor(z / 16)
	}
}
