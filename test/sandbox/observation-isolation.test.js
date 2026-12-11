// AC-22: each decision gets a fresh copy of the observation, so mutating it affects nothing: not the engine state,
// not the other agent, not this tick and not the next. Played through the real session on the vm executor.
import { describe, expect, it } from 'vitest';
import { ONE_VIRUS } from '../support/configs.js';
import { createVmTestSession, fileSelection, readAgentFixture } from '../support/vm-executor.js';

/** The same moves as mutate-observation.js (its first available move), without mutating anything. */
const TWIN = "function decideMove(state) { return state.availableMoves.length > 0 ? state.availableMoves[0] : 'STAY'; }";
/** A Virus that reads its observation, so the test can compare what the other agent was sent. */
const VIRUS = "function decideMove(state) { var m = state.availableMoves; return m.length === 0 ? 'STAY' : m[state.tick % m.length]; }";

function playGame(runnerText) {
  // One Virus deciding every tick, so the Virus is sent exactly one observation per tick.
  const t = createVmTestSession({ config: { ...ONE_VIRUS, maxTicks: 150 } });
  t.session.selectAgent('runner', fileSelection('runner.js', runnerText));
  t.session.selectAgent('virus', fileSelection('virus.js', VIRUS));
  t.time.runAll();
  expect(t.session.start()).toEqual({ ok: true });
  t.runUntilLifecycle('ended');
  const virusObservations = t.factory.contextsFor('virus')
    .flatMap((c) => c.posted.filter((p) => p.message.type === 'decide').map((p) => p.message.observation));
  return { t, record: t.session.getRecord(), view: t.view(), virusObservations };
}

describe('mutating the observation has no effect (AC-22)', () => {
  const mutated = playGame(readAgentFixture('mutate-observation'));
  const twin = playGame(TWIN);

  it('the mutating agent never sees a leak (it would throw) and is never a fallback', () => {
    expect(mutated.t.fallbacks('runner')).toEqual([]);
    expect(mutated.view.agents.runner.metrics).toMatchObject({ fallbacksTotal: 0, decisions: 150 });
  });

  it('the game is identical to one with an agent that makes the same moves without mutating anything', () => {
    expect(mutated.view.endReason).toBe('time_limit');
    expect(mutated.record.ticks).toEqual(twin.record.ticks);
    expect(mutated.view.game).toEqual(twin.view.game);
  });

  it('the other agent receives exactly the same observations, tick after tick', () => {
    expect(mutated.virusObservations).toHaveLength(150);
    expect(mutated.virusObservations).toEqual(twin.virusObservations);
  });
});
