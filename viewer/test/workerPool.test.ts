import { expect, test } from 'vitest'
import { WorkerPool } from '../src/workerPool.js'

class FakeWorker {
	onmessage: ((event: { data: unknown }) => void) | null = null
	onerror: ((event: { message: string }) => void) | null = null
	received: number[] = []
	terminated = false
	postMessage(request: number) { this.received.push(request) }
	terminate() { this.terminated = true }
	answer(data: unknown) { this.onmessage!({ data }) }
	fail() { this.onerror!({ message: '' }) }
}

function poolOf(maxWorkers: number) {
	const workers: FakeWorker[] = []
	const pool = new WorkerPool<number, { doubled: number }>(() => {
		const worker = new FakeWorker()
		workers.push(worker)
		return worker as unknown as Worker
	}, maxWorkers)
	return { pool, workers }
}

test('replaces a worker that fails to load, failing only its own job', async () => {
	const { pool, workers } = poolOf(1)
	const first = pool.run(1)
	const second = pool.run(2)
	workers[0].fail()
	await expect(first.promise).rejects.toThrow('Worker failed: it could not load')
	expect(workers[0].terminated).toBe(true)
	expect(workers[1].received).toEqual([2])
	workers[1].answer({ doubled: 4 })
	await expect(second.promise).resolves.toEqual({ doubled: 4 })
})

test('skips cancelled jobs and runs urgent jobs first', async () => {
	const { pool, workers } = poolOf(1)
	const running = pool.run(1)
	pool.run(2).cancel()
	pool.run(3)
	const urgent = pool.run(4, { urgent: true })
	workers[0].answer({ doubled: 2 })
	workers[0].answer({ error: 'no' })
	await expect(running.promise).resolves.toEqual({ doubled: 2 })
	await expect(urgent.promise).rejects.toThrow('no')
	expect(workers[0].received).toEqual([1, 4, 3])
	expect(workers).toHaveLength(1)
})
