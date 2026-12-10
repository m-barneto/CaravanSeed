import type { ConstraintsAndScores } from './constraintsAndScores.js'
import type { ScoreTerm } from './constraintsAndScores.js'
import { constraintVerdicts, ruledOutBy, sumOfTerms } from './constraintsAndScores.js'
import type { Region } from './regionGrid.js'
import type { JudgedSighting, JudgedSurvey, RegionSearch } from './regionSearch.js'
import { recordsAt } from './regionView.js'
import type { Survey } from './surveyor.js'

type Child = Node | string

function element(tag: string, children: Child[], className?: string) {
	const node = document.createElement(tag)
	if (className) node.className = className
	node.append(...children)
	return node
}

function rounded(value: number) {
	return String(Number(value.toFixed(4)))
}

function verdictText(ruledOut: string | null) {
	return ruledOut === null ? 'passes every Constraint' : `is ruled out by ${ruledOut}`
}

const BIOME_TIE_TEXT = 'Biome Tie: the game may give another of the tied biomes here, so its verdicts can differ'

function scoreTable(terms: ScoreTerm[]) {
	const rows = terms.map(term =>
		element('tr', [element('td', [term.id]), element('td', [`${rounded(term.value)} × ${rounded(term.weight)}`]), element('td', [`= ${rounded(term.value * term.weight)}`])]))
	const total = element('tr', [element('th', ['Site Score']), element('td', []), element('th', [String(sumOfTerms(terms))])])
	return element('table', [...rows, total])
}

export function candidateSiteDetails(search: RegionSearch): HTMLElement {
	const site = search.candidateSite
	if (site === null) return element('p', [`Region (${search.region.x}, ${search.region.z}) has no Candidate Site: no Survey passed.`])
	return element('div', [
		element('p', [element('b', [`Candidate Site (${site.x}, ${site.y}, ${site.z})`]), ` of Region (${search.region.x}, ${search.region.z})`]),
		scoreTable(site.terms),
	])
}

function sightingRecord(judged: JudgedSighting | undefined) {
	if (!judged) return 'No coarse Sighting here: this is inside the Region Margin.'
	const { sighting } = judged
	const parts = [`Coarse Sighting at (${sighting.x}, ${sighting.z}): ${verdictText(judged.ruledOutBy)}, Estimate ${rounded(judged.estimate)}, ${judged.refined ? 'refined' : 'not refined'}.`]
	if (sighting.biomeTie) parts.push(` ${BIOME_TIE_TEXT}.`)
	return parts.join('')
}

function surveyRecord(judged: JudgedSurvey | undefined) {
	if (!judged) return 'The search never Surveyed here.'
	const { survey } = judged
	const parts = [`Fine Survey at (${survey.sighting.x}, ${survey.sighting.z}): ${verdictText(judged.ruledOutBy)}, Site Score ${judged.siteScore}.`]
	if (survey.biomeTie) parts.push(` ${BIOME_TIE_TEXT}.`)
	return parts.join('')
}

function regionSearchRecords(search: RegionSearch, x: number, z: number) {
	const records = recordsAt(search, x, z)
	return [element('p', [sightingRecord(records.sighting)]), element('p', [surveyRecord(records.survey)]), candidateSiteDetails(search)]
}

export function inspectorDetails(survey: Survey, terms: ScoreTerm[], data: ConstraintsAndScores, search: RegionSearch | undefined): HTMLElement[] {
	const { sighting } = survey
	const region: Region = sighting.region
	const heightAboveSea = sighting.groundHeight - sighting.seaLevel
	const beneath = survey.beneath.length === 0 ? 'none' : survey.beneath.map(b => `${b.biome} (Y ${b.highestY})`).join(', ')
	const verdicts = constraintVerdicts(data, survey).map(v => element('li', [`${v.passed ? 'pass' : 'FAIL'} ${v.id}`], v.passed ? 'pass' : 'fail'))
	const ruledOut = ruledOutBy(data, survey)
	const searchSection = search
		? regionSearchRecords(search, sighting.x, sighting.z)
		: [element('p', ['Not computed yet: Region Searches run for Regions on screen when zoomed in.'])]
	return [
		element('h3', [`Block (${sighting.x}, ${sighting.z}) in Region (${region.x}, ${region.z})`]),
		element('p', [`Ground Y ${sighting.groundHeight} (${heightAboveSea >= 0 ? '+' : ''}${heightAboveSea} from sea level ${sighting.seaLevel}), surface biome ${sighting.surfaceBiome}.`]),
		element('p', [`Biomes beneath: ${beneath}.`]),
		...(survey.biomeTie ? [element('p', [`${BIOME_TIE_TEXT}. It can never be a Candidate Site.`], 'tie')] : []),
		element('h4', ['Constraints']),
		element('ul', verdicts),
		element('p', [`This Survey ${verdictText(ruledOut)}.`]),
		element('h4', ['Scores']),
		scoreTable(terms),
		element('h4', ['Region Search']),
		...searchSection,
	]
}
