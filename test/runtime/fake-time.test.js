// Self-test of the timing fakes (BE-9): later timing tests must not be able to pass on a broken fake.
// Covers fake time (ordering, jump, defer, clear) and the scripted executor's port obligations (api-contract §E.1):
// structuredClone both ways, delivery only through the scheduler, nothing after terminate(), and the null mode.
import { describe, expect, it } from 'vitest';
import { createFakeExecutorFactory, decideMessages } from '../support/fake-executor.js';
import { createFakeTime, FAKE_EPOCH_MS, isoFromEpochMs } from '../support/fake-time.js';

describe('fake time: ordering', () => {
  it('runs timers by due time, then by insertion order', () => {
    const t = createFakeTime();
    const order = [];
    t.scheduler.setTimeout(() => order.push('b30'), 30);
    t.scheduler.setTimeout(() => order.push('a10'), 10);
    t.scheduler.setTimeout(() => order.push('c30'), 30);
    t.scheduler.setTimeout(() => order.push('d0'), 0);
    t.runAll();
    expect(order).toEqual(['d0', 'a10', 'b30', 'c30']);
  });

  it('runs each timer at its own due time while advancing', () => {
    const t = createFakeTime();
    const seen = [];
    t.scheduler.setTimeout(() => seen.push(t.clock.now()), 25);
    t.scheduler.setTimeout(() => seen.push(t.clock.now()), 75);
    t.advance(100);
    expect(seen).toEqual([25, 75]);
    expect(t.now).toBe(100);
  });

  it('runs a timer scheduled by a callback in the same advance when it falls due', () => {
    const t = createFakeTime();
    const seen = [];
    t.scheduler.setTimeout(() => {
      seen.push(`first@${t.now}`);
      t.scheduler.setTimeout(() => seen.push(`second@${t.now}`), 5);
    }, 10);
    t.advance(20);
    expect(seen).toEqual(['first@10', 'second@15']);
  });

  it('treats a negative, NaN or missing delay as 0', () => {
    const t = createFakeTime();
    const seen = [];
    t.scheduler.setTimeout(() => seen.push('neg'), -5);
    t.scheduler.setTimeout(() => seen.push('nan'), Number.NaN);
    t.scheduler.setTimeout(() => seen.push('none'));
    t.runDue();
    expect(seen).toEqual(['neg', 'nan', 'none']);
    expect(t.now).toBe(0);
  });

  it('clearTimeout cancels a timer and ignores unknown handles', () => {
    const t = createFakeTime();
    const seen = [];
    const h = t.scheduler.setTimeout(() => seen.push('x'), 10);
    t.scheduler.setTimeout(() => seen.push('y'), 10);
    t.scheduler.clearTimeout(h);
    t.scheduler.clearTimeout(null);
    t.scheduler.clearTimeout(undefined);
    t.scheduler.clearTimeout({ id: 999 });
    t.runAll();
    expect(seen).toEqual(['y']);
  });

  it('runAll throws when callbacks never stop (a game that never ends)', () => {
    const t = createFakeTime();
    const again = () => t.scheduler.setTimeout(again, 1);
    again();
    expect(() => t.runAll(50)).toThrow(/runAll exceeded 50/);
  });

  it('runUntil stops as soon as the predicate holds', () => {
    const t = createFakeTime();
    let n = 0;
    for (let i = 1; i <= 5; i += 1) t.scheduler.setTimeout(() => { n += 1; }, i * 10);
    expect(t.runUntil(() => n === 3)).toBe(true);
    expect(t.now).toBe(30);
    expect(t.pendingCount).toBe(2);
  });
});

describe('fake time: jump and defer (host stalls, AC-83)', () => {
  it('jump moves time without running timers', () => {
    const t = createFakeTime();
    let ran = false;
    t.scheduler.setTimeout(() => { ran = true; }, 10);
    t.jump(40);
    expect(t.now).toBe(40);
    expect(ran).toBe(false);
    t.runDue();
    expect(ran).toBe(true);
    expect(t.now).toBe(40);
  });

  it('a timer that runs late after a jump sees the late time', () => {
    const t = createFakeTime();
    let seenAt = null;
    t.scheduler.setTimeout(() => { seenAt = t.clock.now(); }, 75);
    t.advance(70);
    t.jump(45);
    t.runDue();
    expect(seenAt).toBe(115);
  });

  it('defer runs after every timer that is already due, including ones due earlier', () => {
    const t = createFakeTime();
    const order = [];
    t.scheduler.setTimeout(() => {
      order.push('deadline');
      t.scheduler.defer(() => order.push('deferred judge'));
    }, 75);
    t.scheduler.setTimeout(() => order.push('reply at 80'), 80);
    t.scheduler.setTimeout(() => order.push('later at 200'), 200);
    t.jump(115);
    t.runDue();
    expect(order).toEqual(['deadline', 'reply at 80', 'deferred judge']);
  });

  it('defer queues after timers due at the same time that were scheduled before it', () => {
    const t = createFakeTime();
    const order = [];
    t.scheduler.setTimeout(() => order.push('timer'), 0);
    t.scheduler.defer(() => order.push('defer'));
    t.runDue();
    expect(order).toEqual(['timer', 'defer']);
  });

  it('jump rejects negative or non-finite amounts', () => {
    const t = createFakeTime();
    expect(() => t.jump(-1)).toThrow(TypeError);
    expect(() => t.jump(Number.POSITIVE_INFINITY)).toThrow(TypeError);
  });
});

describe('fake clock wall time', () => {
  it('maps fake time 0 to the fixed epoch, in ISO 8601 UTC', () => {
    const t = createFakeTime();
    expect(t.clock.wallTimeIso()).toBe('2026-11-22T00:00:00.000Z');
    t.advance(1234.9);
    expect(t.clock.wallTimeIso()).toBe('2026-11-22T00:00:01.234Z');
  });

  it('formats like Date#toISOString across leap years and month ends (no Date used at run time)', () => {
    const samples = [0, 951782400000, 951868799999, 1709164800000, 4102444799999, FAKE_EPOCH_MS + 86399999];
    for (const ms of samples) expect(isoFromEpochMs(ms)).toBe(new Date(ms).toISOString());
  });
});

describe('scripted executor: port obligations', () => {
  function setup(scripts) {
    const time = createFakeTime();
    const factory = createFakeExecutorFactory({ scheduler: time.scheduler, clock: time.clock, scripts });
    const received = [];
    const errors = [];
    const spec = (text) => ({
      role: 'runner', program: { text }, onMessage: (m) => received.push(m), onError: (e) => errors.push(e),
    });
    return { time, factory, received, errors, spec };
  }
  const boot = { v: 1, type: 'boot', gameGen: 1, ctxGen: 7, mode: 'game', studentKey: 1, rngCheck: 2, consoleLimits: { lines: 5, chars: 200 }, init: null };

  it('never calls back inside post(); replies arrive through the scheduler', () => {
    const { time, factory, received, spec } = setup();
    const ex = factory.create(spec('fake:reply'));
    ex.post(boot);
    expect(received).toEqual([]);
    time.advance(1);
    expect(received.map((m) => m.type)).toEqual(['evaluated', 'booted']);
    ex.post({ v: 1, type: 'decide', gameGen: 1, ctxGen: 7, reqId: 3, observation: { availableMoves: ['LEFT'] } });
    expect(received).toHaveLength(2);
    time.advance(1);
    expect(received[2]).toEqual({ v: 1, type: 'decision', gameGen: 1, ctxGen: 7, reqId: 3, ok: true, action: 'LEFT', elapsedMs: 1 });
  });

  it('structured-clones host messages: mutating the posted object afterwards changes nothing', () => {
    const { factory, spec } = setup();
    const ex = factory.create(spec('fake:reply'));
    const message = { ...boot, init: { observation: { tick: 0 } } };
    ex.post(message);
    message.init.observation.tick = 99;
    expect(factory.contexts[0].posted[0].message.init.observation.tick).toBe(0);
  });

  it('structured-clones sandbox messages: each delivery is a fresh copy', () => {
    const { time, factory, received, spec } = setup();
    const ex = factory.create(spec('fake:reply'));
    ex.post(boot);
    time.advance(1);
    received[0].hasInit = 'tampered';
    expect(factory.contexts[0].delivered[0].hasInit).toBe(false);
  });

  it('delivers nothing after terminate(), and terminate() is idempotent', () => {
    const { time, factory, received, errors, spec } = setup();
    const ex = factory.create(spec('fake:crash-after-evaluated'));
    ex.post(boot);
    ex.terminate();
    ex.terminate();
    time.runAll();
    expect(received).toEqual([]);
    expect(errors).toEqual([]);
    expect(factory.contexts[0].terminated).toBe(true);
    ex.post(boot);
    expect(factory.contexts[0].posted).toHaveLength(1);
  });

  it('reports onError through the scheduler too', () => {
    const { time, factory, errors, spec } = setup();
    const ex = factory.create(spec('fake:syntax-error:4'));
    ex.post(boot);
    expect(errors).toEqual([]);
    time.advance(1);
    expect(errors).toEqual([{ message: 'Unexpected token', line: 4 }]);
  });

  it('factory mode "null" returns null and "throw" throws (no isolated context)', () => {
    const { factory, spec } = setup();
    factory.mode = 'null';
    expect(factory.create(spec('fake:reply'))).toBeNull();
    factory.mode = 'throw';
    expect(() => factory.create(spec('fake:reply'))).toThrow(/no isolated context/);
    factory.mode = 'ok';
    expect(factory.create(spec('fake:reply'))).not.toBeNull();
  });

  it('parses script arguments: reply-after:ELAPSED:ARRIVAL', () => {
    const { time, factory, received, spec } = setup();
    const ex = factory.create(spec('fake:reply-after:49:80'));
    ex.post(boot);
    time.advance(1);
    ex.post({ v: 1, type: 'decide', gameGen: 1, ctxGen: 7, reqId: 1, observation: { availableMoves: [] } });
    time.advance(79);
    expect(received).toHaveLength(2);
    time.advance(1);
    expect(received[2]).toMatchObject({ type: 'decision', elapsedMs: 49, action: 'STAY' });
    expect(decideMessages(factory.contexts[0])[0].at).toBe(1);
  });

  it('accepts custom scripts and rejects unknown ones loudly', () => {
    const { time, factory, received, spec } = setup({
      echo: { boot: (sb) => sb.booted({ hasInit: true }, 3) },
    });
    factory.create(spec('fake:echo')).post(boot);
    time.advance(3);
    expect(received).toEqual([expect.objectContaining({ type: 'booted', hasInit: true, gameGen: 1, ctxGen: 7 })]);
    expect(() => factory.create(spec('fake:nope'))).toThrow(/unknown script nope/);
    expect(() => factory.create(spec('function decideMove() {}'))).toThrow(/must name a script/);
  });
});
