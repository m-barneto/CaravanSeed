import type { ConstraintsAndScoresBase } from './builtInConstraintsAndScores.js'
import { CONSTRAINTS_AND_SCORES_BASES } from './builtInConstraintsAndScores.js'
import type { BiomeRegistry, EntryField, EntryKind } from './constraintsAndScores.js'
import { ENTRY_TYPES, entryOfType } from './constraintsAndScores.js'
import type { Control } from './controls.js'
import { biomePicker, element, slider } from './controls.js'
import type { LayeredConstraintsAndScores } from './settings.js'
import { constraintsAndScoresInForce, withoutPackEntry, withPackEntry } from './settings.js'

type JsonObject = Record<string, unknown>

const KINDS: { kind: EntryKind, title: string, singular: string }[] = [
	{ kind: 'constraints', title: 'Constraints', singular: 'Constraint' },
	{ kind: 'scores', title: 'Scores', singular: 'Score' },
]

const BASE_NAMES: Record<ConstraintsAndScoresBase, string> = { mod: 'built-in', fixtures: 'fixture set' }

const NUMBER_FIELDS: Partial<Record<EntryField, { label: string, unit: string }>> = {
	min: { label: 'Lowest ground', unit: 'blocks above sea level' },
	max: { label: 'Highest ground', unit: 'blocks above sea level' },
	min_depth: { label: 'From depth', unit: 'blocks below ground' },
	max_depth: { label: 'To depth', unit: 'blocks below ground' },
	from: { label: 'Scores 0 at', unit: 'blocks above sea level' },
	to: { label: 'Scores 1 at', unit: 'blocks above sea level' },
	max_distance: { label: 'Scores 0 at', unit: 'blocks from the biome' },
	radius: { label: 'Reads ground', unit: 'blocks around' },
	tolerance: { label: 'Scores 0 at', unit: 'blocks between highest and lowest' },
}

const OPTIONAL_FIELDS: EntryField[] = ['min', 'max', 'min_depth', 'max_depth']

// Each entry's error slot is named <kind>:<its key as written>, as validateSettings names its errors.
export function constraintsAndScoresEditor(registry: BiomeRegistry, onCommit: (layered: LayeredConstraintsAndScores) => void): Control<LayeredConstraintsAndScores> {
	const container = element('div')
	let layered: LayeredConstraintsAndScores

	const baseSelect = element<HTMLSelectElement>('select', { id: 'setting-constraints-and-scores-base' }, [
		element<HTMLOptionElement>('option', { value: 'mod', textContent: 'Built-in (what a server starts from)' }),
		element<HTMLOptionElement>('option', { value: 'fixtures', textContent: 'Fixture set (matches the game test fixtures)' }),
	])
	baseSelect.onchange = () => onCommit({ ...layered, base: baseSelect.value as ConstraintsAndScoresBase })
	const lists = KINDS.map(() => element('div'))

	container.append(
		element('label', {}, [element('span', {}, ['Start from']), baseSelect]),
		...KINDS.flatMap(({ title, kind, singular }, i) => [
			element('h4', {}, [title]),
			lists[i],
			element<HTMLButtonElement>('button', { type: 'button', textContent: `+ Add ${singular}`, onclick: () => add(kind) }),
		]))

	function add(kind: EntryKind) {
		const type = Object.keys(ENTRY_TYPES[kind])[0]
		const taken = constraintsAndScoresInForce(layered)[kind]
		let n = 1
		while (Object.hasOwn(taken, `custom:${type}_${n}`)) n++
		onCommit(withPackEntry(layered, kind, `custom:${type}_${n}`, entryOfType(kind, type, {})))
	}

	function card(kind: EntryKind, singular: string, id: string, json: JsonObject) {
		const base = CONSTRAINTS_AND_SCORES_BASES[layered.base][kind]
		const inPacks = Object.hasOwn(layered.packs[kind], id)
		const inBase = Object.hasOwn(base, id)
		const baseName = BASE_NAMES[layered.base]
		const put = (changed: JsonObject) => onCommit(withPackEntry(layered, kind, id, changed))
		const without = (key: string) => Object.fromEntries(Object.entries(json).filter(([k]) => k !== key))
		const fieldId = (field: string) => `entry-${kind}-${id}-${field}`

		const idElement = inBase
			? element('strong', {}, [id])
			: element<HTMLInputElement>('input', { type: 'text', value: id, id: fieldId('id'), onchange: (event: Event) => {
				const renamed = (event.target as HTMLInputElement).value.trim()
				if (renamed === '' || renamed === id || Object.hasOwn(constraintsAndScoresInForce(layered)[kind], renamed)) return
				onCommit(withPackEntry(withoutPackEntry(layered, kind, id), kind, renamed, json))
			} })
		const enabled = element<HTMLInputElement>('input', { type: 'checkbox', checked: json.enabled !== false, title: 'Enabled', id: fieldId('enabled') })
		enabled.onchange = () => put(enabled.checked ? without('enabled') : { ...json, enabled: false })
		const source = !inPacks ? baseName : inBase ? `Datapack, replacing ${baseName}` : 'Datapack'
		const removeButton = inPacks
			? element<HTMLButtonElement>('button', { type: 'button', textContent: inBase ? `Reset to ${baseName}` : 'Delete', onclick: () => onCommit(withoutPackEntry(layered, kind, id)) })
			: ''

		const type = typeof json.type === 'string' ? json.type : ''
		const types = Object.keys(ENTRY_TYPES[kind])
		const typeSelect = element<HTMLSelectElement>('select', { id: fieldId('type') },
			[...types, ...(types.includes(type) ? [] : [type])].map(t => element<HTMLOptionElement>('option', { value: t, textContent: t })))
		typeSelect.value = type
		typeSelect.onchange = () => put(entryOfType(kind, typeSelect.value, json))

		const fields = (ENTRY_TYPES[kind][type] ?? []).map(field => {
			if (field === 'biome_rule') {
				const key = Object.hasOwn(json, 'in') ? 'in' : 'not_in'
				const rule = element<HTMLSelectElement>('select', { id: fieldId('rule') }, [
					element<HTMLOptionElement>('option', { value: 'in', textContent: 'is' }),
					element<HTMLOptionElement>('option', { value: 'not_in', textContent: 'is not' }),
				])
				rule.value = key
				rule.onchange = () => put({ ...without(key), [rule.value]: json[key] })
				const picker = biomePicker(fieldId('biomes'), registry, biomes => put({ ...json, [key]: biomes }))
				picker.show(json[key])
				return element('div', {}, [type === 'biome_beneath' ? 'Biome beneath ' : 'Surface biome ', rule, ' ', picker.element])
			}
			if (field === 'biomes') {
				const picker = biomePicker(fieldId('biomes'), registry, biomes => put({ ...json, biomes }))
				picker.show(json.biomes)
				return element('div', {}, ['Surface biome is ', picker.element])
			}
			if (field === 'weight') {
				const weight = slider(fieldId('weight'), { min: 0, max: 2, step: 0.05 }, value => put({ ...json, weight: value }))
				weight.show(typeof json.weight === 'number' ? json.weight : NaN)
				return element('label', {}, [element('span', {}, ['Weight']), weight.element])
			}
			const { label, unit } = NUMBER_FIELDS[field]!
			const optional = OPTIONAL_FIELDS.includes(field)
			const input = element<HTMLInputElement>('input', { type: 'number', step: '1', id: fieldId(field), placeholder: optional ? 'no limit' : '' })
			input.value = typeof json[field] === 'number' ? String(json[field]) : ''
			input.onchange = () => put(input.value === '' ? without(field) : { ...json, [field]: Number(input.value) })
			return element('label', {}, [element('span', {}, [label]), element('span', {}, [input, ` ${unit}`])])
		})

		const errorSlot = element('div', { className: 'field-error' })
		errorSlot.dataset.field = `${kind}:${id}`
		return element('div', { className: `entry${json.enabled === false ? ' disabled' : ''}` }, [
			element('div', { className: 'entry-header' }, [enabled, idElement, element('small', {}, [source]), removeButton]),
			element('label', {}, [element('span', {}, [`${singular} type`]), typeSelect]),
			...fields,
			errorSlot,
		])
	}

	return {
		element: container,
		show(shown) {
			layered = shown
			const focused = document.activeElement?.id
			baseSelect.value = layered.base
			const inForce = constraintsAndScoresInForce(layered)
			KINDS.forEach(({ kind, singular }, i) => {
				lists[i].replaceChildren(...Object.keys(inForce[kind]).sort().map(id => {
					const json = inForce[kind][id]
					return card(kind, singular, id, typeof json === 'object' && json !== null && !Array.isArray(json) ? json as JsonObject : {})
				}))
			})
			if (focused) document.getElementById(focused)?.focus()
		},
	}
}
