import { expect, test } from 'vitest'
import { DEFAULT_VIEW, formatViewState, parseViewState } from '../src/viewState.js'

test('the view survives a round trip through the URL', () => {
	const view = { seed: -4172144997902289642n, x: -1072, z: 938, zoom: -5 }
	expect(parseViewState(`?${formatViewState(view)}`)).toEqual(view)
})

test('missing parameters fall back to the default view', () => {
	expect(parseViewState('')).toEqual(DEFAULT_VIEW)
})

test('a seed that is not a 64-bit whole number is rejected', () => {
	expect(() => parseViewState('?seed=abc')).toThrow('whole number')
	expect(() => parseViewState('?seed=9223372036854775808')).toThrow('64 bits')
})
