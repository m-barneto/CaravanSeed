type Failure = { error: string }

type Job<Request, Result> = { request: Request, resolve: (result: Result) => void, reject: (error: Error) => void, cancelled: boolean }

export type PoolJob<Result> = { promise: Promise<Result>, cancel(): void }

export class WorkerPool<Request, Result extends object> {
	private readonly idleWorkers: Worker[] = []
	private readonly queue: Job<Request, Result>[] = []
	private readonly running = new Map<Worker, Job<Request, Result>>()
	private workerCount = 0

	constructor(private readonly createWorker: () => Worker, private readonly maxWorkers: number) {}

	run(request: Request, { urgent = false } = {}): PoolJob<Result> {
		let job!: Job<Request, Result>
		const promise = new Promise<Result>((resolve, reject) => {
			job = { request, resolve, reject, cancelled: false }
		})
		if (urgent) this.queue.unshift(job)
		else this.queue.push(job)
		this.dispatch()
		return { promise, cancel: () => { job.cancelled = true } }
	}

	private spawn() {
		const worker = this.createWorker()
		this.workerCount++
		worker.onmessage = (event: MessageEvent<Result | Failure>) => this.finish(worker, event.data)
		worker.onerror = event => this.replace(worker, new Error(`Worker failed: ${event.message || 'it could not load'}`))
		return worker
	}

	private finish(worker: Worker, response: Result | Failure) {
		const job = this.running.get(worker)!
		this.running.delete(worker)
		this.idleWorkers.push(worker)
		if ('error' in response) job.reject(new Error(response.error))
		else job.resolve(response)
		this.dispatch()
	}

	private replace(worker: Worker, error: Error) {
		worker.terminate()
		this.workerCount--
		const idleIndex = this.idleWorkers.indexOf(worker)
		if (idleIndex >= 0) this.idleWorkers.splice(idleIndex, 1)
		this.running.get(worker)?.reject(error)
		this.running.delete(worker)
		this.dispatch()
	}

	private dispatch() {
		while (this.idleWorkers.length > 0 || this.workerCount < this.maxWorkers) {
			const job = this.nextLiveJob()
			if (!job) return
			const worker = this.idleWorkers.pop() ?? this.spawn()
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
