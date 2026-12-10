import { CONSTRAINTS_AND_SCORES_BASES } from './builtInConstraintsAndScores.js'
import type { BiomeRegistry } from './constraintsAndScores.js'
import { constraintsAndScoresEditor } from './constraintsAndScoresEditor.js'
import type { SliderScale } from './controls.js'
import { element, slider } from './controls.js'
import type { FieldError } from './invalidFields.js'
import type { RegionGrid } from './regionGrid.js'
import type { ConstraintsAndScoresJson, Settings } from './settings.js'
import { MINIMUM_SITE_SCORE_KEY, REGION_GRID_KEYS } from './settings.js'
import type { TextFile } from './settingsFiles.js'
import { builtInChanges, datapackOverModBuiltIns, exportDatapack, exportServerConfig, exportTectonicJson, importDatapacks, importServerConfig, importTectonicJson, zipFiles } from './settingsFiles.js'
import { DEFAULT_TECTONIC_CONFIG, EDITABLE_TECTONIC_SETTINGS, TECTONIC_COMMENTS, TECTONIC_SLIDERS, tectonicSetting, withTectonicSetting } from './tectonicSettings.js'

export type SettingsPanelEvents = {
	// Called with the seed and settings as typed, which may be invalid.
	onChange(seedText: string, settings: Settings): void
	onError(message: string): void
}

export type SettingsPanel = { show(seedText: string, settings: Settings): void, showErrors(errors: FieldError[]): void }

const OPEN_TECTONIC_SECTIONS = ['global_terrain', 'continents']

const REGION_GRID_CONTROLS: Record<keyof RegionGrid, { label: string, scale: SliderScale }> = {
	size: { label: 'Region size', scale: { powersOfTwo: [6, 12] } },
	coarseSpacing: { label: 'Coarse Spacing', scale: { powersOfTwo: [2, 10] } },
}

function readable(key: string) {
	const words = key.replaceAll('_', ' ')
	return words[0].toUpperCase() + words.substring(1)
}

function download(name: string, contents: string | Uint8Array<ArrayBuffer>, type: string) {
	const url = URL.createObjectURL(new Blob([contents], { type }))
	element<HTMLAnchorElement>('a', { href: url, download: name }).click()
	setTimeout(() => URL.revokeObjectURL(url))
}

function errorSlot(field: string) {
	const slot = element('div', { className: 'field-error' })
	slot.dataset.field = field
	return slot
}

// A labelled control: the readable name, the name the file uses in small text, and where its errors show.
function row(label: string, key: string, control: HTMLElement, field: string, tooltip = '') {
	return element('div', { className: 'row', title: tooltip }, [
		element('label', {}, [element('span', {}, [label, ' ', element('small', {}, [key])]), control]),
		errorSlot(field),
	])
}

export function createSettingsPanel(container: HTMLElement, registry: BiomeRegistry, events: SettingsPanelEvents): SettingsPanel {
	let settings: Settings
	let seedText = ''
	const fields: { show(): void }[] = []
	const change = () => {
		showFields()
		events.onChange(seedText, settings)
	}
	const attempt = async (action: () => Promise<void>) => {
		try {
			await action()
		} catch (error) {
			events.onError((error as Error).message)
		}
	}

	const seedInput = element<HTMLInputElement>('input', { type: 'text', id: 'setting-seed', onchange: () => { seedText = seedInput.value.trim(); change() } })
	fields.push({ show: () => { seedInput.value = seedText } })

	const tectonicGroups = new Map<string, HTMLDetailsElement>()
	for (const setting of EDITABLE_TECTONIC_SETTINGS) {
		const [section, key] = setting.split('.')
		const commit = (value: number | boolean) => {
			settings = { ...settings, tectonic: withTectonicSetting(settings.tectonic, setting, value) }
			change()
		}
		let control: HTMLElement
		if (typeof tectonicSetting(DEFAULT_TECTONIC_CONFIG, setting) === 'boolean') {
			const checkbox = element<HTMLInputElement>('input', { type: 'checkbox', id: `setting-${setting}`, onchange: () => commit(checkbox.checked) })
			fields.push({ show: () => { checkbox.checked = tectonicSetting(settings.tectonic, setting) as boolean } })
			control = checkbox
		} else {
			const numeric = slider(`setting-${setting}`, TECTONIC_SLIDERS[setting], commit)
			fields.push({ show: () => numeric.show(tectonicSetting(settings.tectonic, setting) as number) })
			control = numeric.element
		}
		if (!tectonicGroups.has(section)) {
			tectonicGroups.set(section, element<HTMLDetailsElement>('details', { className: 'group', open: OPEN_TECTONIC_SECTIONS.includes(section) }, [element('summary', {}, [readable(section)])]))
		}
		tectonicGroups.get(section)!.append(row(readable(key), setting, control, setting, TECTONIC_COMMENTS[setting]))
	}

	const gridRows = (Object.entries(REGION_GRID_KEYS) as [keyof RegionGrid, string][]).map(([field, key]) => {
		const { label, scale } = REGION_GRID_CONTROLS[field]
		const control = slider(`setting-${key}`, scale, value => {
			settings = { ...settings, regionGrid: { ...settings.regionGrid, [field]: value } }
			change()
		})
		fields.push({ show: () => control.show(settings.regionGrid[field]) })
		return row(label, key, control.element, `regionGrid.${field}`)
	})

	const minimumSiteScore = slider(`setting-${MINIMUM_SITE_SCORE_KEY}`, { min: 0, max: 5, step: 0.05 }, value => {
		settings = { ...settings, minimumSiteScore: value }
		change()
	})
	fields.push({ show: () => minimumSiteScore.show(settings.minimumSiteScore) })
	const minimumSiteScoreRow = row('Minimum Site Score', MINIMUM_SITE_SCORE_KEY, minimumSiteScore.element, 'minimumSiteScore', 'A Region whose best passing Survey scores less than this has no Candidate Site.')

	const editor = constraintsAndScoresEditor(registry, constraintsAndScores => {
		settings = { ...settings, constraintsAndScores }
		change()
	}, import.meta.env.DEV ? builtIns => attempt(() => saveBuiltIns(builtIns)) : null)
	fields.push({ show: () => editor.show(settings.constraintsAndScores) })

	const importedPacks = element<HTMLParagraphElement>('p', { hidden: true })
	const fileInput = (properties: Partial<HTMLInputElement>, read: (files: File[]) => Promise<void>) => {
		const input = element<HTMLInputElement>('input', { type: 'file', ...properties })
		input.onchange = () => attempt(async () => {
			await read(Array.from(input.files!))
			input.value = ''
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
		settings = { ...settings, ...importServerConfig(await file.text()) }
	})

	const exportButton = (textContent: string, onclick: () => void) => element<HTMLButtonElement>('button', { type: 'button', textContent: `Export ${textContent}`, onclick })
	const exportButtons = [
		exportButton('tectonic.json', () => download('tectonic.json', exportTectonicJson(settings.tectonic), 'application/json')),
		exportButton('caravanseed-server.toml', () => download('caravanseed-server.toml', exportServerConfig(settings), 'text/plain')),
		exportButton('Datapack (.zip)', () => download('caravanseed-constraints-and-scores.zip', zipFiles(exportDatapack(datapackOverModBuiltIns(settings.constraintsAndScores))) as Uint8Array<ArrayBuffer>, 'application/zip')),
	]
	// Shows the new built-ins before writing them; puts the old ones back if the write fails.
	async function saveBuiltIns(builtIns: ConstraintsAndScoresJson) {
		const before = { settings, builtIns: CONSTRAINTS_AND_SCORES_BASES.mod }
		const { files, deleted } = builtInChanges(builtIns)
		CONSTRAINTS_AND_SCORES_BASES.mod = builtIns
		settings = { ...settings, constraintsAndScores: { base: 'mod', packs: { constraints: {}, scores: {} } } }
		change()
		const response = await fetch('/__save-built-ins', { method: 'POST', body: JSON.stringify({ files, deleted }) })
		if (!response.ok) {
			CONSTRAINTS_AND_SCORES_BASES.mod = before.builtIns
			settings = before.settings
			change()
			throw new Error(`Changing the built-ins failed: ${await response.text()}`)
		}
	}
	const errors = element<HTMLPreElement>('pre', { className: 'settings-errors', hidden: true })

	const tabs = [
		{ title: 'World', panel: element('div', {}, [
			element('p', {}, ['Import tectonic.json: ', tectonicInput]),
			...tectonicGroups.values(),
			element('p', {}, [exportButtons[0]]),
		]) },
		{ title: 'CaravanSeed', panel: element('div', {}, [
			element('h4', {}, ['Server config']),
			element('p', {}, ['Import caravanseed-server.toml: ', serverConfigInput]),
			...gridRows,
			minimumSiteScoreRow,
			element('p', {}, [exportButtons[1]]),
			element('h4', {}, ['Constraints and Scores']),
			element('p', {}, ['Datapacks go on top of the built-in Constraints and Scores, as in game: an entry replaces the built-in one with the same ID, and turning one off writes "enabled": false.']),
			element('p', {}, ['Import a Datapack folder, or a folder of them such as a world\'s datapacks folder: ', datapackInput]),
			element('p', {}, ['Datapacks apply in order of their folder names, by character code (capitals first), and a later one replaces an earlier one\'s entry with the same ID. Your server\'s order may differ: check /datapack list. Zipped Datapacks are not read.']),
			importedPacks,
			editor.element,
			element('p', {}, ['The export holds what a server needs on top of the mod\'s built-ins: the entries that differ from them, and "enabled": false for each built-in not in force.']),
			element('p', {}, [exportButtons[2]]),
		]) },
	].map(tab => ({ ...tab, button: element<HTMLButtonElement>('button', { type: 'button', className: 'tab', textContent: tab.title }) }))
	const selectTab = (selected: typeof tabs[number]) => {
		for (const tab of tabs) {
			tab.panel.hidden = tab !== selected
			tab.button.classList.toggle('selected', tab === selected)
		}
	}
	for (const tab of tabs) tab.button.onclick = () => selectTab(tab)
	selectTab(tabs[0])

	container.replaceChildren(element('details', {}, [
		element('summary', {}, ['Settings']),
		errors,
		row('Seed', '', seedInput, 'seed'),
		element('div', { className: 'tabs' }, tabs.map(tab => tab.button)),
		...tabs.map(tab => tab.panel),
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
		showErrors(fieldErrors) {
			container.querySelectorAll('.field-error').forEach(slot => slot.replaceChildren())
			const unplaced: string[] = []
			for (const { field, message } of fieldErrors) {
				const slot = field === null ? null : container.querySelector(`.field-error[data-field="${CSS.escape(field)}"]`)
				if (slot === null) {
					unplaced.push(message)
					continue
				}
				slot.append(element('div', {}, [message]))
				const group = slot.closest<HTMLDetailsElement>('details.group')
				if (group) group.open = true
			}
			errors.hidden = unplaced.length === 0
			errors.textContent = unplaced.join('\n')
			for (const tab of tabs) tab.button.classList.toggle('has-errors', tab.panel.querySelector('.field-error:not(:empty)') !== null)
			for (const button of exportButtons) button.disabled = fieldErrors.length > 0
		},
	}
}
