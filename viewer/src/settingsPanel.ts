import type { ConstraintsAndScoresBase } from './builtInConstraintsAndScores.js'
import { CONSTRAINTS_AND_SCORES_BASES } from './builtInConstraintsAndScores.js'
import type { RegionGrid } from './regionGrid.js'
import type { Settings } from './settings.js'
import { constraintsAndScoresInForce, parseConstraintsAndScoresJson, REGION_GRID_KEYS } from './settings.js'
import type { TextFile } from './settingsFiles.js'
import { datapackOverModBuiltIns, exportDatapack, exportServerConfig, exportTectonicJson, importDatapacks, importServerConfig, importTectonicJson, zipFiles } from './settingsFiles.js'
import { DEFAULT_TECTONIC_CONFIG, EDITABLE_TECTONIC_SETTINGS, tectonicSetting, withTectonicSetting } from './tectonicSettings.js'

export type SettingsPanelEvents = {
	// Called with the seed and settings as typed, which may be invalid.
	onChange(seedText: string, settings: Settings): void
	onError(message: string): void
}

export type SettingsPanel = { show(seedText: string, settings: Settings): void, showErrors(message: string | null): void }

function element<T extends HTMLElement>(tag: string, properties: Partial<T> = {}, children: (Node | string)[] = []): T {
	const node = Object.assign(document.createElement(tag) as T, properties)
	node.append(...children)
	return node
}

function download(name: string, contents: string | Uint8Array<ArrayBuffer>, type: string) {
	const url = URL.createObjectURL(new Blob([contents], { type }))
	element<HTMLAnchorElement>('a', { href: url, download: name }).click()
	setTimeout(() => URL.revokeObjectURL(url))
}

export function createSettingsPanel(container: HTMLElement, events: SettingsPanelEvents): SettingsPanel {
	let settings: Settings
	let seedText = ''
	let jsonError: string | null = null
	const fields: { show(): void }[] = []
	const change = () => jsonError === null ? events.onChange(seedText, settings) : events.onError(jsonError)
	const attempt = async (action: () => Promise<void>) => {
		try {
			await action()
		} catch (error) {
			events.onError((error as Error).message)
		}
	}

	const seedInput = element<HTMLInputElement>('input', { type: 'text', id: 'setting-seed', onchange: () => { seedText = seedInput.value.trim(); change() } })
	fields.push({ show: () => { seedInput.value = seedText } })

	const tectonicRows = EDITABLE_TECTONIC_SETTINGS.map(setting => {
		const isBoolean = typeof tectonicSetting(DEFAULT_TECTONIC_CONFIG, setting) === 'boolean'
		const input = element<HTMLInputElement>('input', { type: isBoolean ? 'checkbox' : 'number', step: 'any', id: `setting-${setting}` })
		input.onchange = () => {
			settings = { ...settings, tectonic: withTectonicSetting(settings.tectonic, setting, isBoolean ? input.checked : input.value === '' ? NaN : Number(input.value)) }
			change()
		}
		fields.push({ show: () => {
			const value = tectonicSetting(settings.tectonic, setting)
			if (isBoolean) input.checked = value as boolean
			else input.value = String(value)
		} })
		return element('label', {}, [element('span', {}, [setting]), input])
	})

	const gridRows = (Object.entries(REGION_GRID_KEYS) as [keyof RegionGrid, string][]).map(([field, key]) => {
		const input = element<HTMLInputElement>('input', { type: 'number', step: '1', id: `setting-${key}` })
		input.onchange = () => {
			settings = { ...settings, regionGrid: { ...settings.regionGrid, [field]: input.value === '' ? NaN : Number(input.value) } }
			change()
		}
		fields.push({ show: () => { input.value = String(settings.regionGrid[field]) } })
		return element('label', {}, [element('span', {}, [key]), input])
	})

	const baseSelect = element<HTMLSelectElement>('select', { id: 'setting-constraints-and-scores-base' }, [
		element<HTMLOptionElement>('option', { value: 'mod', textContent: 'Mod built-ins (what a server starts from)' }),
		element<HTMLOptionElement>('option', { value: 'fixtures', textContent: 'Fixture set (matches the game test fixtures)' }),
	])
	baseSelect.onchange = () => {
		settings = { ...settings, constraintsAndScores: { ...settings.constraintsAndScores, base: baseSelect.value as ConstraintsAndScoresBase } }
		showInForce()
		change()
	}
	fields.push({ show: () => { baseSelect.value = settings.constraintsAndScores.base } })

	const json = element<HTMLTextAreaElement>('textarea', { id: 'setting-constraints-and-scores', rows: 12, spellcheck: false })
	json.onchange = () => {
		try {
			settings = { ...settings, constraintsAndScores: { ...settings.constraintsAndScores, packs: parseConstraintsAndScoresJson(json.value) } }
			jsonError = null
		} catch (error) {
			jsonError = (error as Error).message
		}
		showInForce()
		change()
	}
	fields.push({ show: () => {
		json.value = JSON.stringify(settings.constraintsAndScores.packs, null, 2)
		jsonError = null
	} })

	const importedPacks = element<HTMLParagraphElement>('p', { hidden: true })
	const inForceList = element<HTMLUListElement>('ul', { id: 'constraints-and-scores-in-force' })
	const showInForce = () => {
		const { base, packs } = settings.constraintsAndScores
		const baseJson = CONSTRAINTS_AND_SCORES_BASES[base]
		const inForce = constraintsAndScoresInForce(settings.constraintsAndScores)
		const describe = (kind: string, entries: Record<string, unknown>, baseEntries: Record<string, unknown>, packEntries: Record<string, unknown>) =>
			Object.keys(entries).sort().map(id => {
				const disabled = (entries[id] as { enabled?: unknown } | null)?.enabled === false
				const source = !Object.hasOwn(packEntries, id) ? 'base' : Object.hasOwn(baseEntries, id) ? 'pack, replacing base' : 'pack'
				return element('li', {}, [`${kind} ${id}: ${source}${disabled ? ', disabled' : ''}`])
			})
		inForceList.replaceChildren(
			...describe('Constraint', inForce.constraints, baseJson.constraints, packs.constraints),
			...describe('Score', inForce.scores, baseJson.scores, packs.scores))
	}
	fields.push({ show: showInForce })

	const fileInput = (properties: Partial<HTMLInputElement>, read: (files: File[]) => Promise<void>) => {
		const input = element<HTMLInputElement>('input', { type: 'file', ...properties })
		input.onchange = () => attempt(async () => {
			await read(Array.from(input.files!))
			input.value = ''
			showFields()
			change()
		})
		return input
	}
	const datapackInput = fileInput({ webkitdirectory: true, multiple: true }, async files => {
		const texts: TextFile[] = await Promise.all(files.filter(f => f.name.endsWith('.json')).map(async f => ({ path: f.webkitRelativePath, text: await f.text() })))
		const imported = importDatapacks(texts)
		settings = { ...settings, constraintsAndScores: { ...settings.constraintsAndScores, packs: imported.constraintsAndScores } }
		importedPacks.hidden = false
		importedPacks.textContent = `Imported, first applied first: ${imported.packRoots.map(root => root === '' ? '(the picked data folder)' : root).join(', ')}`
	})
	const tectonicInput = fileInput({ accept: '.json' }, async ([file]) => {
		settings = { ...settings, tectonic: importTectonicJson(await file.text()) }
	})
	const serverConfigInput = fileInput({ accept: '.toml' }, async ([file]) => {
		settings = { ...settings, regionGrid: importServerConfig(await file.text()) }
	})

	const exportButtons = [
		element<HTMLButtonElement>('button', { type: 'button', textContent: 'tectonic.json', onclick: () => download('tectonic.json', exportTectonicJson(settings.tectonic), 'application/json') }),
		element<HTMLButtonElement>('button', { type: 'button', textContent: 'caravanseed-server.toml', onclick: () => download('caravanseed-server.toml', exportServerConfig(settings.regionGrid), 'text/plain') }),
		element<HTMLButtonElement>('button', { type: 'button', textContent: 'Constraints and Scores datapack (.zip)', onclick: () => download('caravanseed-constraints-and-scores.zip', zipFiles(exportDatapack(datapackOverModBuiltIns(settings.constraintsAndScores))) as Uint8Array<ArrayBuffer>, 'application/zip') }),
	]
	const errors = element<HTMLPreElement>('pre', { className: 'settings-errors', hidden: true })

	container.replaceChildren(element('details', {}, [
		element('summary', {}, ['Settings']),
		errors,
		element('label', {}, [element('span', {}, ['seed']), seedInput]),
		element('h4', {}, ['Tectonic (tectonic.json)']),
		element('p', {}, ['Import: ', tectonicInput]),
		...tectonicRows,
		element('h4', {}, ['RegionGrid (caravanseed-server.toml)']),
		element('p', {}, ['Import: ', serverConfigInput]),
		...gridRows,
		element('h4', {}, ['Constraints and Scores']),
		element('label', {}, [element('span', {}, ['Base']), baseSelect]),
		element('p', {}, ['Datapacks go on top of the base, as world datapacks go on top of the mod\'s built-in caravanseed:* entries in game: an entry replaces the base\'s entry with the same ID, and "enabled": false turns one off.']),
		element('p', {}, ['Import a datapack folder, or a folder of packs such as a world\'s datapacks folder: ', datapackInput]),
		element('p', {}, ['Packs apply in order of their folder names, by character code (capitals first), and a later pack replaces an earlier one\'s entry with the same ID. Your server\'s order may differ: check /datapack list. Zipped packs are not read.']),
		importedPacks,
		json,
		element('p', {}, ['In force:']),
		inForceList,
		element('h4', {}, ['Export']),
		element('p', {}, ['The datapack holds what a server needs on top of the mod\'s built-ins: the entries that differ from them, and "enabled": false for each built-in not in force.']),
		element('p', {}, exportButtons),
	]))

	function showFields() {
		for (const field of fields) field.show()
	}

	return {
		show(shownSeed, shown) {
			seedText = shownSeed
			settings = shown
			importedPacks.hidden = true
			showFields()
		},
		showErrors(message) {
			errors.hidden = message === null
			errors.textContent = message ?? ''
			for (const button of exportButtons) button.disabled = message !== null
		},
	}
}
