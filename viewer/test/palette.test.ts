import { expect, test } from 'vitest'
import { biomeColour } from '../src/palette.js'

test('a vanilla biome has its fixed colour', () => {
	expect(biomeColour('minecraft:plains')).toEqual([141, 179, 96])
})

test('a modded biome gets a colour derived from its ID', () => {
	expect(biomeColour('terralith:volcanic_peaks')).toEqual([112, 28, 160])
	expect(biomeColour('terralith:volcanic_crater')).not.toEqual(biomeColour('terralith:volcanic_peaks'))
})
