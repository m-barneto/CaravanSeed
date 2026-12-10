import type { BlockState } from '../core/index.js'
import { BlockPos, ChunkPos } from '../core/index.js'
import { computeIfAbsent } from '../util/index.js'
import type { FluidPicker, FluidStatus } from './Aquifer.js'
import { Aquifer, NoiseAquifer } from './Aquifer.js'
import type { DensityFunction } from './DensityFunction.js'
import { NoiseSettings } from './NoiseSettings.js'
import type { RandomState } from './RandomState.js'

// Holds only results that are the same whichever NoiseChunk computes them.
export class SharedNoiseCache {
	public readonly preliminarySurfaceLevels = new Map<string, number>()
	public readonly aquiferStatuses = new Map<string, FluidStatus>()
}

export class NoiseChunk {
	private static readonly INTEGER_MAX_VALUE = 2147483647
	public readonly cellWidth: number
	public readonly cellHeight: number
	public readonly firstCellX: number
	public readonly firstCellZ: number
	public readonly firstNoiseX: number
	public readonly firstNoiseZ: number
	public readonly noiseSizeXZ: number
	private readonly aquifer: Aquifer
	private readonly materialRule: MaterialRule
	private readonly initialDensity: DensityFunction

	constructor(
		public readonly cellCountXZ: number,
		public readonly cellCountY: number,
		public readonly cellNoiseMinY: number,
		randomState: RandomState,
		public readonly minX: number,
		public readonly minZ: number,
		public readonly settings: NoiseSettings,
		aquifersEnabled: boolean,
		fluidPicker: FluidPicker,
		public readonly sharedCache: SharedNoiseCache,
	) {
		this.cellWidth = NoiseSettings.cellWidth(settings)
		this.cellHeight = NoiseSettings.cellHeight(settings)
		this.firstCellX = Math.floor(minX / this.cellWidth)
		this.firstCellZ = Math.floor(minZ / this.cellWidth)
		this.firstNoiseX = minX >> 2
		this.firstNoiseZ = minZ >> 2
		this.noiseSizeXZ = (cellCountXZ * this.cellWidth) >> 2

		if (!aquifersEnabled) {
			this.aquifer = Aquifer.createDisabled(fluidPicker)
		} else {
			const chunkPos = ChunkPos.fromBlockPos(BlockPos.create(minX, 0, minZ))
			this.aquifer = new NoiseAquifer(this, chunkPos, randomState.router, randomState.aquiferRandom, settings.minY, settings.height, fluidPicker)
		}
		const finalDensity = randomState.router.finalDensity
		this.materialRule = MaterialRule.fromList([
			(context) => this.aquifer.compute(context, finalDensity.compute(context)),
		])
		this.initialDensity = randomState.router.initialDensityWithoutJaggedness
	}

	public getFinalState(x: number, y: number, z: number): BlockState | undefined {
		return this.materialRule({ x, y, z })
	}

	public getPreliminarySurfaceLevel(blockX: number, blockZ: number) {
		const x = (blockX >> 2) << 2
		const z = (blockZ >> 2) << 2
		const outsideNoiseChunk = this.isOutsideFlatCache(x, z)
		return computeIfAbsent(this.sharedCache.preliminarySurfaceLevels, `${x} ${z} ${outsideNoiseChunk}`, () => {
			for (let y = this.settings.minY + this.settings.height; y >= this.settings.minY; y -= this.cellHeight) {
				const density = this.initialDensity.compute({ x, y, z, outsideNoiseChunk })
				if (density > 0.390625) {
					return y
				}
			}
			return NoiseChunk.INTEGER_MAX_VALUE
		})
	}

	public singlePointContext(x: number, y: number, z: number): DensityFunction.Context {
		return { x, y, z, outsideNoiseChunk: this.isOutsideFlatCache(x, z) }
	}

	public isOutsideFlatCache(x: number, z: number) {
		const quartX = (x >> 2) - this.firstNoiseX
		const quartZ = (z >> 2) - this.firstNoiseZ
		return quartX < 0 || quartZ < 0 || quartX > this.noiseSizeXZ || quartZ > this.noiseSizeXZ
	}
}

export type MaterialRule = (context: DensityFunction.Context) => BlockState | undefined

export namespace MaterialRule {
	export function fromList(rules: MaterialRule[]): MaterialRule {
		return (context) => {
			for (const rule of rules) {
				const state = rule(context)
				if (state) return state
			}
			return undefined
		}
	}
}
