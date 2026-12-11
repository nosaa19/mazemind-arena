// Engine public entry (api-contract §D). Plain ESM with no build step: a plain `node` process imports this
// file as committed (AC-2). Every function is synchronous and pure and never mutates its arguments; expected
// failures are returned as results, never thrown. Other layers import the engine only through this file and
// engine/contract/*.js (ADR-005).
export * from './contract/constants.js';

export { createBlankMap, countFood, floodFillRegion, getTile } from './core/map.js';
export { parseMapFile, serializeMapFile } from './core/map-file.js';
export { validateMap } from './core/validate.js';
export { defaultConfig, validateSettings } from './core/config.js';
export { createGameState } from './core/state.js';
export { parseState, serializeState } from './core/serialize.js';
export { availableMoves, buildObservation } from './core/observation.js';
export { fallbackAction } from './core/fallback.js';
export { applyIntervention, editMap } from './core/interventions.js';
export { resolveTick } from './core/step.js';
export { releaseInTicks, speedAllows, streamNameFor, virusMoves } from './core/viruses.js';
export { deriveStreamKey, fallbackUnit, fmix32, mulberry32At, streamUnit } from './core/rng.js';
