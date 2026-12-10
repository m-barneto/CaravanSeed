import type { ConstraintsAndScoresBase } from './builtInConstraintsAndScores.js'
import { CONSTRAINTS_AND_SCORES_BASES } from './builtInConstraintsAndScores.js'
import type { BiomeRegistry, EntryField, EntryKind } from './constraintsAndScores.js'
import { ENTRY_TYPES, entryOfType } from './constraintsAndScores.js'
import type { Control } from './controls.js'
import { biomePicker, element, slider } from './controls.js'
import type { ConstraintsAndScoresJson, LayeredConstraintsAndScores } from './settings.js'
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
	max_cells: { label: 'Scores 0 at', unit: 'coarse cells from the biome' },
	radius: { label: 'Reads ground', unit: 'blocks around' },
	tolerance: { label: 'Scores 0 at', unit: 'blocks between highest and lowest' },
}

const OPTIONAL_FIELDS: EntryField[] = ['min', 'max', 'min_depth', 'max_depth']

// Each entry's error slot is named <kind>:<its key as written>, as validateSettings names its errors.
// onSaveBuiltIns, when given, takes every change made over the mod's built-ins as the new built-ins.
export function constraintsAndScoresEditor(
	registry: BiomeRegistry,
	onCommit: (layered: LayeredConstraintsAndScores) => void,
	onSaveBuiltIns: ((builtIns: ConstraintsAndScoresJson) => void) | null,
): Control<LayeredConstraintsAndScores> {
	const container = element('div')
	const collapsed = new Set<string>()
	let layered: LayeredConstraintsAndScores
	const editsBuiltIns = () => onSaveBuiltIns !== null && layered.base === 'mod'

	// Puts json in force as id, after taking out the entry named removed, if any.
	function put(kind: EntryKind, id: string, json: JsonObject | null, removed: string | null = null) {
		if (editsBuiltIns()) {
			const inForce = constraintsAndScoresInForce(layered)
			const entries = Object.fromEntries(Object.entries(inForce[kind]).filter(([key]) => key !== removed))
			onSaveBuiltIns!({ ...inForce, [kind]: json === null ? entries : { ...entries, [id]: json } })
			return
		}
		const without = removed === null ? layered : withoutPackEntry(layered, kind, removed)
		onCommit(json === null ? without : withPackEntry(without, kind, id, json))
	}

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
		put(kind, `custom:${type}_${n}`, entryOfType(kind, type, {}) as JsonObject)
	}

	function card(kind: EntryKind, singular: string, id: string, json: JsonObject) {
		const base = CONSTRAINTS_AND_SCORES_BASES[layered.base][kind]
		const inPacks = Object.hasOwn(layered.packs[kind], id)
		const inBase = Object.hasOwn(base, id)
		const baseName = BASE_NAMES[layered.base]
		const update = (changed: JsonObject) => put(kind, id, changed)
		const without = (key: string) => Object.fromEntries(Object.entries(json).filter(([k]) => k !== key))
		const fieldId = (field: string) => `entry-${kind}-${id}-${field}`

		const renamable = !inBase || editsBuiltIns()
		const idInput = element<HTMLInputElement>('input', { type: 'text', value: id, id: fieldId('id'), onchange: () => {
			const renamed = idInput.value.trim()
			if (renamed === '' || renamed === id || Object.hasOwn(constraintsAndScoresInForce(layered)[kind], renamed)) return
			put(kind, renamed, json, id)
		} })
		const enabled = element<HTMLInputElement>('input', { type: 'checkbox', checked: json.enabled !== false, title: 'Enabled', id: fieldId('enabled') })
		enabled.onchange = () => update(enabled.checked ? without('enabled') : { ...json, enabled: false })
		const source = !inPacks ? baseName : inBase ? `Datapack, replacing ${baseName}` : 'Datapack'
		const removeButton = inPacks || editsBuiltIns()
			? element<HTMLButtonElement>('button', { type: 'button', textContent: inPacks && inBase && !editsBuiltIns() ? `Reset to ${baseName}` : 'Delete', onclick: () => put(kind, id, null, id) })
			: ''

		const type = typeof json.type === 'string' ? json.type : ''
		const types = Object.keys(ENTRY_TYPES[kind])
		const typeSelect = element<HTMLSelectElement>('select', { id: fieldId('type') },
			[...types, ...(types.includes(type) ? [] : [type])].map(t => element<HTMLOptionElement>('option', { value: t, textContent: t })))
		typeSelect.value = type
		typeSelect.onchange = () => update(entryOfType(kind, typeSelect.value, json))

		const fields = (ENTRY_TYPES[kind][type] ?? []).map(field => {
			if (field === 'biome_rule') {
				const key = Object.hasOwn(json, 'in') ? 'in' : 'not_in'
				const rule = element<HTMLSelectElement>('select', { id: fieldId('rule') }, [
					element<HTMLOptionElement>('option', { value: 'in', textContent: 'is' }),
					element<HTMLOptionElement>('option', { value: 'not_in', textContent: 'is not' }),
				])
				rule.value = key
				rule.onchange = () => update({ ...without(key), [rule.value]: json[key] })
				const picker = biomePicker(fieldId('biomes'), registry, biomes => update({ ...json, [key]: biomes }))
				picker.show(json[key])
				return element('div', {}, [type === 'biome_beneath' ? 'Biome beneath ' : type === 'near_biome' ? 'Surface biome of a nearby coarse cell ' : 'Surface biome ', rule, ' ', picker.element])
			}
			if (field === 'biomes') {
				const picker = biomePicker(fieldId('biomes'), registry, biomes => update({ ...json, biomes }))
				picker.show(json.biomes)
				return element('div', {}, ['Surface biome is ', picker.element])
			}
			if (field === 'weight') {
				const weight = slider(fieldId('weight'), { min: 0, max: 2, step: 0.05 }, value => update({ ...json, weight: value }))
				weight.show(typeof json.weight === 'number' ? json.weight : NaN)
				return element('label', {}, [element('span', {}, ['Weight']), weight.element])
			}
			const { label, unit } = type === 'region_edge' && field === 'max_distance'
				? { label: 'Scores 1 at', unit: 'blocks from the Region edge' }
				: kind === 'constraints' && field === 'max_cells'
					? { label: 'Nearby within', unit: 'coarse cells' }
					: NUMBER_FIELDS[field]!
			const optional = OPTIONAL_FIELDS.includes(field)
			const input = element<HTMLInputElement>('input', { type: 'number', step: '1', id: fieldId(field), placeholder: optional ? 'no limit' : '' })
			input.value = typeof json[field] === 'number' ? String(json[field]) : ''
			input.onchange = () => update(input.value === '' ? without(field) : { ...json, [field]: Number(input.value) })
			return element('label', {}, [element('span', {}, [label]), element('span', {}, [input, ` ${unit}`])])
		})

		if (kind === 'scores') {
			const note = element<HTMLInputElement>('input', { type: 'text', id: fieldId('note'), placeholder: 'what this Score represents' })
			note.value = typeof json.note === 'string' ? json.note : ''
			note.onchange = () => update(note.value.trim() === '' ? without('note') : { ...json, note: note.value.trim() })
			fields.unshift(element('label', {}, [element('span', {}, ['Note']), note]))
		}

		const errorSlot = element('div', { className: 'field-error' })
		errorSlot.dataset.field = `${kind}:${id}`
		const collapseKey = `${kind}:${id}`
		const entry = element<HTMLDetailsElement>('details', { className: `entry${json.enabled === false ? ' disabled' : ''}`, open: !collapsed.has(collapseKey) }, [
			element('summary', { className: 'entry-header' }, [enabled, element('strong', {}, [id]), element('small', {}, [source]), removeButton]),
			...(renamable ? [element('label', {}, [element('span', {}, ['ID']), idInput])] : []),
			element('label', {}, [element('span', {}, [`${singular} type`]), typeSelect]),
			...fields,
			errorSlot,
		])
		entry.ontoggle = () => entry.open ? collapsed.delete(collapseKey) : collapsed.add(collapseKey)
		return entry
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
