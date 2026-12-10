import fixtureSet from '../../fixtures/tectonic-default/constraints_and_scores.json'
import type { ConstraintsAndScoresJson } from './settings.js'

export type ConstraintsAndScoresBase = 'mod' | 'fixtures'

export type DatapackEntry = { kind: 'constraint' | 'score', id: string, packRoot: string }

const DATAPACK_ENTRY = /(?:^|\/)data\/([^/]+)\/caravanseed\/(constraint|score)\/(.+)\.json$/

// Like the mod's loader: data/<namespace>/caravanseed/{constraint,score}/<path>.json is <namespace>:<path>.
export function datapackEntry(path: string): DatapackEntry | null {
	const normalized = path.replaceAll('\\', '/')
	const match = normalized.match(DATAPACK_ENTRY)
	if (!match) return null
	const [whole, namespace, kind, entryPath] = match
	return { kind: kind as DatapackEntry['kind'], id: `${namespace}:${entryPath}`, packRoot: normalized.substring(0, match.index! + whole.indexOf('data/')).replace(/\/$/, '') }
}

function readModBuiltIns(): ConstraintsAndScoresJson {
	const files = import.meta.glob<unknown>('../../src/main/resources/data/*/caravanseed/{constraint,score}/**/*.json', { eager: true, import: 'default' })
	const builtIns: ConstraintsAndScoresJson = { constraints: {}, scores: {} }
	for (const [path, json] of Object.entries(files)) {
		const entry = datapackEntry(path)!
		const entries = entry.kind === 'constraint' ? builtIns.constraints : builtIns.scores
		entries[entry.id] = json
	}
	if (Object.keys(builtIns.constraints).length + Object.keys(builtIns.scores).length === 0) {
		throw new Error('Found none of the mod\'s built-in Constraints and Scores in src/main/resources')
	}
	return builtIns
}

export const CONSTRAINTS_AND_SCORES_BASES: Record<ConstraintsAndScoresBase, ConstraintsAndScoresJson> = {
	mod: readModBuiltIns(),
	fixtures: fixtureSet,
}
