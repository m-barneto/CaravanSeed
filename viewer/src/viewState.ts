export type ViewState = { seed: bigint, x: number, z: number, zoom: number }

export const DEFAULT_VIEW: ViewState = { seed: 0n, x: 0, z: 0, zoom: -4 }

export function parseViewState(search: string): ViewState {
	const params = new URLSearchParams(search)
	return {
		seed: params.has('seed') ? parseSeed(params.get('seed')!) : DEFAULT_VIEW.seed,
		x: params.has('x') ? parseInteger('x', params.get('x')!) : DEFAULT_VIEW.x,
		z: params.has('z') ? parseInteger('z', params.get('z')!) : DEFAULT_VIEW.z,
		zoom: params.has('zoom') ? parseInteger('zoom', params.get('zoom')!) : DEFAULT_VIEW.zoom,
	}
}

export function formatViewState(state: ViewState): string {
	return new URLSearchParams({ seed: state.seed.toString(), x: String(state.x), z: String(state.z), zoom: String(state.zoom) }).toString()
}

export function parseSeed(text: string): bigint {
	if (!/^-?\d+$/.test(text)) throw new Error(`The seed must be a whole number, not "${text}"`)
	const seed = BigInt(text)
	if (BigInt.asIntN(64, seed) !== seed) throw new Error(`The seed ${text} doesn't fit in 64 bits`)
	return seed
}

function parseInteger(name: string, text: string): number {
	if (!/^-?\d+$/.test(text)) throw new Error(`${name} must be a whole number, not "${text}"`)
	return Number(text)
}
