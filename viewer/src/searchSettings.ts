import biomeRegistry from '../../fixtures/tectonic-default/biomes.json'
import constraintsAndScoresJson from '../../fixtures/tectonic-default/constraints_and_scores.json'
import { parseConstraintsAndScores } from './constraintsAndScores.js'
import { createRegionGrid } from './regionGrid.js'

export const regionGrid = createRegionGrid({ size: 512, fineSpacing: 4, margin: 64, coarseSpacing: 32, refinedCells: 4 })

export const constraintsAndScores = parseConstraintsAndScores(constraintsAndScoresJson.constraints, constraintsAndScoresJson.scores, biomeRegistry)
