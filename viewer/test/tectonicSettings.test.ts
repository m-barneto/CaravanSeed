import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS, formatSettings, parseSettings } from '../src/settings.js'
import { DEFAULT_TECTONIC_CONFIG, EDITABLE_TECTONIC_SETTINGS, TECTONIC_COMMENTS, TECTONIC_SLIDERS, tectonicSetting, validateTectonicConfig, withTectonicSetting } from '../src/tectonicSettings.js'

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

test('reads the comment above each key of tectonic.json', () => {
	expect(TECTONIC_COMMENTS['caves.cheese_additive']).toBe('Density added to cheese caves. Lower values = bigger cheese caves.')
	expect(TECTONIC_COMMENTS['oceans.ocean_depth']).toBe('0 is at sea level, -0.5 is 64 blocks below sea level.')
	expect(TECTONIC_COMMENTS['global_terrain.min_y']).toBeUndefined()
})

test('every editable number has a slider whose range holds its default', () => {
	for (const setting of EDITABLE_TECTONIC_SETTINGS) {
		const value = tectonicSetting(DEFAULT_TECTONIC_CONFIG, setting)
		if (typeof value !== 'number') continue
		const scale = TECTONIC_SLIDERS[setting]
		expect(scale, setting).toBeDefined()
		if ('min' in scale) expect(value >= scale.min && value <= scale.max, setting).toBe(true)
	}
})
