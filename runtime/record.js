// Match record 0.2.0 (api-contract §G; AC-55). Experimental, with no compatibility promise (NQ5).
//
// Inputs only: the Start snapshot (deep copy), the config, the seed, the versions, each role's identity (every
// Virus runs the one Virus program), one flat entry per resolved tick — [action, source, reason] for the Runner,
// then for each Virus in index order — and every applied or rejected intervention in primitive form.
// Displacements, captures and outcomes are re-derived by replay; the recorded outcome fields are informational.
// 0.2.0 (rules 2.0.0): the Virus settings in the config, one triple per Virus, and `index` on Virus interventions.
import {
  API_VERSION, MAP_FORMAT_VERSION, PRNG_ID, RECORD_FORMAT_VERSION, RULES_VERSION,
} from '../engine/contract/constants.js';

/** GameConfig keys in record order (§G). */
export const RECORD_CONFIG_KEYS = Object.freeze(['initialLives', 'maxTicks', 'virusCount', 'virusSpeedPercent',
  'virusReleaseTicks', 'foodPoints', 'powerPelletsEnabled', 'pelletPoints', 'vulnerableTicks', 'virusCapturePoints',
  'decisionTimeoutMs']);

export const RANDOM_AGENT_NAME = 'Random (default)';

const copy = (value) => JSON.parse(JSON.stringify(value));

/**
 * The record identity of an agent selection: `{source, name, sha256}`.
 * @param {{ kind: 'random' | 'example' | 'file', name?: string, sha256?: string | null }} selection
 * @returns {{ source: 'random' | 'example' | 'file', name: string, sha256: string | null }}
 */
export function agentIdentity(selection) {
  if (selection.kind === 'random') return { source: 'random', name: RANDOM_AGENT_NAME, sha256: null };
  return { source: selection.kind, name: selection.name, sha256: selection.sha256 };
}

/**
 * MapData as a map file v1 object (§C key order), deep-copied.
 * @param {import('../engine/contract/types.js').MapData} map
 */
export function mapFileObject(map) {
  const point = (p) => (p === null || p === undefined ? null : { x: p.x, y: p.y });
  return {
    formatVersion: MAP_FORMAT_VERSION,
    name: typeof map.name === 'string' ? map.name : null,
    width: map.width,
    height: map.height,
    rows: map.rows.slice(),
    spawns: { runner: point(map.spawns.runner), virus: point(map.spawns.virus) },
  };
}

/**
 * @param {{ seed: number, config: import('../engine/contract/types.js').GameConfig,
 *           initialMap: import('../engine/contract/types.js').MapData,
 *           agents: { runner: object, virus: object } }} options `agents` holds AgentSelection-like objects
 */
export function createMatchRecord({ seed, config, initialMap, agents }) {
  const configCopy = {};
  for (const key of RECORD_CONFIG_KEYS) configCopy[key] = config[key];
  const data = {
    recordFormatVersion: RECORD_FORMAT_VERSION,
    experimental: true,
    versions: { api: API_VERSION, rules: RULES_VERSION, mapFormat: MAP_FORMAT_VERSION, prng: PRNG_ID },
    seed,
    config: configCopy,
    initialMap: mapFileObject(initialMap),
    agents: { runner: agentIdentity(agents.runner), virus: agentIdentity(agents.virus) },
    ticks: [],
    interventions: [],
    end: null,
  };

  return {
    /**
     * Appended only after the tick resolves (Reference B step 8).
     * @param {{ runner: import('../engine/contract/types.js').ResolvedAction, viruses: import('../engine/contract/types.js').ResolvedAction[] }} actions
     */
    addTick(actions) {
      const entry = [];
      for (const a of [actions.runner, ...actions.viruses]) entry.push(a.action, a.source, a.reason);
      data.ticks.push(entry);
    },
    /** @param {import('../engine/contract/types.js').RecordedIntervention} entry */
    addIntervention(entry) {
      data.interventions.push(copy(entry));
    },
    /**
     * @param {number} boundary
     * @param {import('../engine/contract/types.js').EndReason} reason
     */
    setEnd(boundary, reason) {
      if (data.end === null) data.end = { boundary, reason };
    },
    /** @returns {import('../engine/contract/types.js').MatchRecord} a deep copy */
    snapshot() {
      return copy(data);
    },
    get tickCount() {
      return data.ticks.length;
    },
    get interventionCount() {
      return data.interventions.length;
    },
  };
}
