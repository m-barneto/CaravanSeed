import type { BiomeRegistry } from './constraintsAndScores.js'

// A slider either steps evenly or steps through the powers of two from 2^min to 2^max.
export type SliderScale = { min: number, max: number, step: number } | { powersOfTwo: [number, number] }

export type Control<T> = { element: HTMLElement, show(value: T): void }

export function element<T extends HTMLElement>(tag: string, properties: Partial<T> = {}, children: (Node | string)[] = []): T {
	const node = Object.assign(document.createElement(tag) as T, properties)
	node.append(...children)
	return node
}

// The number box shows the value while dragging; onCommit runs once the slider is let go or the box is changed. A blank box commits NaN.
export function slider(id: string, scale: SliderScale, onCommit: (value: number) => void): Control<number> {
	const powers = 'powersOfTwo' in scale
	const range = element<HTMLInputElement>('input', powers
		? { type: 'range', min: String(scale.powersOfTwo[0]), max: String(scale.powersOfTwo[1]), step: '1' }
		: { type: 'range', min: String(scale.min), max: String(scale.max), step: String(scale.step) })
	const box = element<HTMLInputElement>('input', { type: 'number', step: 'any', id })
	const fromRange = () => powers ? 2 ** Number(range.value) : Number(range.value)
	range.oninput = () => { box.value = String(fromRange()) }
	range.onchange = () => onCommit(fromRange())
	box.onchange = () => onCommit(box.value === '' ? NaN : Number(box.value))
	return {
		element: element('span', { className: 'slider' }, [range, box]),
		show(value) {
			box.value = Number.isNaN(value) ? '' : String(value)
			range.value = String(powers ? Math.log2(value) : value)
		},
	}
}

// A biome set is one #tag or a list of biomes: picking a tag replaces the biomes, and picking a biome replaces a tag.
export function biomePicker(id: string, registry: BiomeRegistry, onCommit: (json: string | string[]) => void): Control<unknown> {
	let picked: string[] = []
	const chips = element<HTMLSpanElement>('span')
	const search = element<HTMLInputElement>('input', { type: 'text', id, placeholder: 'Search biomes and #tags' })
	search.setAttribute('list', biomeOptions(registry).id)
	search.onchange = () => {
		const choice = search.value.trim()
		search.value = ''
		const isTag = choice.startsWith('#')
		if (isTag ? !Object.hasOwn(registry.tags, choice.substring(1)) : !registry.biomes.includes(choice)) return
		if (isTag) onCommit(choice)
		else onCommit([...picked.filter(p => !p.startsWith('#') && p !== choice), choice])
	}
	return {
		element: element('span', { className: 'biome-picker' }, [chips, search]),
		show(json) {
			picked = Array.isArray(json) ? json.map(String) : typeof json === 'string' ? [json] : []
			chips.replaceChildren(...picked.map(choice => element('span', {
				className: 'chip',
				title: choice.startsWith('#') ? (registry.tags[choice.substring(1)] ?? []).join('\n') : '',
			}, [choice, element<HTMLButtonElement>('button', {
				type: 'button',
				textContent: '×',
				title: `Remove ${choice}`,
				onclick: () => onCommit(picked.filter(p => p !== choice)),
			})])))
		},
	}
}

// One datalist for every picker, added to the page the first time it's needed.
function biomeOptions(registry: BiomeRegistry) {
	const existing = document.getElementById('biome-options')
	if (existing) return existing
	const options = [...Object.keys(registry.tags).sort().map(tag => `#${tag}`), ...[...registry.biomes].sort()]
	const list = element('datalist', { id: 'biome-options' }, options.map(value => element<HTMLOptionElement>('option', { value })))
	document.body.append(list)
	return list
}
