import type { TileRequest, TileResponse } from './tileWorker.js'

type Job = { request: TileRequest, resolve: (pixels: Uint8ClampedArray<ArrayBuffer>) => void, reject: (error: Error) => void, cancelled: boolean }

export type TileJob = { promise: Promise<Uint8ClampedArray<ArrayBuffer>>, cancel(): void }

export class TilePool {
	private readonly idleWorkers: Worker[] = []
	private readonly queue: Job[] = []
	private readonly running = new Map<Worker, Job>()

	constructor(workerCount: number) {
		for (let i = 0; i < workerCount; i++) {
			const worker = new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' })
			worker.onmessage = (event: MessageEvent<TileResponse>) => this.finish(worker, event.data)
			worker.onerror = event => this.running.get(worker)?.reject(new Error(`Tile worker failed: ${event.message ?? 'it could not load'}`))
			this.idleWorkers.push(worker)
		}
	}

	render(request: TileRequest): TileJob {
		let job!: Job
		const promise = new Promise<Uint8ClampedArray<ArrayBuffer>>((resolve, reject) => {
			job = { request, resolve, reject, cancelled: false }
		})
		this.queue.push(job)
		this.dispatch()
		return { promise, cancel: () => { job.cancelled = true } }
	}

	private finish(worker: Worker, response: TileResponse) {
		const job = this.running.get(worker)!
		this.running.delete(worker)
		this.idleWorkers.push(worker)
		if ('error' in response) job.reject(new Error(response.error))
		else job.resolve(response.pixels)
		this.dispatch()
	}

	private dispatch() {
		while (this.idleWorkers.length > 0) {
			const job = this.nextLiveJob()
			if (!job) return
			const worker = this.idleWorkers.pop()!
			this.running.set(worker, job)
			worker.postMessage(job.request)
		}
	}

	private nextLiveJob() {
		let job = this.queue.shift()
		while (job?.cancelled) job = this.queue.shift()
		return job
	}
}
