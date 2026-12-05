// Runtime public entry (api-contract §E). Other layers use the runtime only through this file (ADR-005).
// Everything is synchronous and callback-driven over injected ports (ADR-008); no command throws for an expected
// failure.
export { LOG_EVENT_TYPES } from '../engine/contract/constants.js';
export { createSession } from './session.js';
export { replayRecord } from './replay.js';
