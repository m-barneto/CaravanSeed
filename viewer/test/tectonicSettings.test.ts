import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS, formatSettings, parseSettings } from '../src/settings.js'
import { DEFAULT_TECTONIC_CONFIG, EDITABLE_TECTONIC_SETTINGS, validateTectonicConfig, withTectonicSetting } from '../src/tectonicSettings.js'

test.each([
	['islands.enabled', false],
	['global_terrain.ultrasmooth', true],
	['experimental.alternate_erosion_scaling', true],
	['experimental.improved_jungle_pillars', true],
] as const)('%s = %s is editable, valid and kept in the URL', (setting, value) => {
	expect(EDITABLE_TECTONIC_SETTINGS).toContain(setting)
	const tectonic = withTectonicSetting(DEFAULT_TECTONIC_CONFIG, setting, value)
	expect(() => validateTectonicConfig(tectonic)).not.toThrow()
	const search = formatSettings({ ...DEFAULT_SETTINGS, tectonic })
	expect(search).toContain(`${setting}=${value}`)
	expect(parseSettings(search).tectonic).toEqual(tectonic)
})

test('rejects ultrasmooth from a config older than minor_version 1, which Tectonic turns into increased height', () => {
	const tectonic = withTectonicSetting(withTectonicSetting(DEFAULT_TECTONIC_CONFIG, 'global_terrain.ultrasmooth', true), 'minor_version', 0)
	expect(() => validateTectonicConfig(tectonic)).toThrow('global_terrain.ultrasmooth = true while minor_version is below 1')
})
