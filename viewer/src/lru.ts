// A Map that forgets its least recently used entries beyond capacity.
export class LruMap<Key, Value> {
	private readonly entries = new Map<Key, Value>()

	constructor(private readonly capacity: number) {}

	get(key: Key): Value | undefined {
		const value = this.entries.get(key)
		if (value !== undefined) {
			this.entries.delete(key)
			this.entries.set(key, value)
		}
		return value
	}

	set(key: Key, value: Value) {
		this.entries.delete(key)
		this.entries.set(key, value)
		if (this.entries.size > this.capacity) this.entries.delete(this.entries.keys().next().value!)
	}

	getOrCreate(key: Key, create: () => Value): Value {
		const value = this.get(key) ?? create()
		this.set(key, value)
		return value
	}
}
