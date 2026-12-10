import { LruMap } from './lru.js'
import type { TectonicConfig } from './tectonicSettings.js'
import type { World } from './world.js'
import { createWorld } from './world.js'
import type { WorldgenData } from './worldgenData.js'

// key is the same for every request with the same seed and Tectonic config.
export type WorldRequest = { key: string, seed: string, tectonic: TectonicConfig }

export type WorkerReply = { response: object, transfer?: Transferable[] }

const CACHED_WORLDS = 3

// The first message is the worldgen data as JSON text; every later one is a request.
export function serveWorldRequests<Request extends { world: WorldRequest }>(handle: (request: Request, world: World, worldgen: WorldgenData) => WorkerReply) {
	let worldgen: WorldgenData | undefined
	const worlds = new LruMap<string, World>(CACHED_WORLDS)
	self.onmessage = (event: MessageEvent<Request | string>) => {
		if (worldgen === undefined) {
			worldgen = JSON.parse(event.data as string) as WorldgenData
			return
		}
		const request = event.data as Request
		try {
			const { key, seed, tectonic } = request.world
			const world = worlds.getOrCreate(key, () => createWorld(worldgen!.datapacks, tectonic, BigInt(seed), worldgen!.biomeTable))
			const { response, transfer = [] } = handle(request, world, worldgen)
			self.postMessage(response, { transfer })
		} catch (error) {
			self.postMessage({ error: String(error) })
		}
	}
}
