// The authored map (data-model §3.2; AC-41, AC-42; FQ4): the Start snapshot plus applied GM edits, with eaten food
// restored. It is what getAuthoredMap() returns after a Start, and what the view shows as the working map.
import { describe, expect, it } from 'vitest';
import { parseMapFile, serializeMapFile } from '../../engine/index.js';
import { copyMap, createAuthoredMap, freezeMapCopy } from '../../runtime/authored-map.js';
import { DEFAULT_MAP, deepFreeze } from '../support/configs.js';
import { mapFrom } from '../support/engine-game.js';
import { createTestSession } from '../support/fake-time.js';

const ROOM_ROWS = Object.freeze(['#######', '#.....#', '#.___.#', '#.___.#', '#.___.#', '#.....#', '#######']);
const ROOM = deepFreeze({ ...mapFrom([...ROOM_ROWS], [1, 1], [5, 5]), name: 'Room' });
const META = Object.freeze({ name: 'Room', origin: 'bundled', bundledId: 'room' });

describe('createAuthoredMap (unit)', () => {
  it('applies only after-tiles of applied cells and spawn moves, never mutating the snapshot', () => {
    const authored = createAuthoredMap(ROOM);
    expect(authored.get()).toEqual(ROOM);
    authored.applyCells([[2, 2, 'PATH', 'WALL'], [3, 2, 'PATH', 'POWER']]);
    authored.applySpawn('virus', 4, 4);
    expect(authored.get().rows[2]).toBe('#.#o_.#');
    expect(authored.get().spawns).toEqual({ runner: { x: 1, y: 1 }, virus: { x: 4, y: 4 } });
    expect(ROOM.rows[2]).toBe('#.___.#');
    expect(Object.isFrozen(authored.get().rows)).toBe(true);
    expect(authored.version).toBe(2);
  });

  it('copies maps deeply (frozen and mutable forms)', () => {
    const frozen = freezeMapCopy(DEFAULT_MAP);
    expect(frozen).toEqual(DEFAULT_MAP);
    expect(Object.isFrozen(frozen.spawns.runner)).toBe(true);
    const copy = copyMap(frozen);
    copy.rows[0] = 'x';
    copy.spawns.runner.x = 0;
    expect(frozen.rows[0]).toBe(DEFAULT_MAP.rows[0]);
    expect(frozen.spawns.runner.x).toBe(DEFAULT_MAP.spawns.runner.x);
  });
});

describe('getAuthoredMap() through a session (AC-41, AC-42)', () => {
  it('is the working map in Ready, as a deep copy', () => {
    const t = createTestSession({ map: ROOM, mapMeta: META });
    const map = t.session.getAuthoredMap();
    expect(map).toEqual({ ...ROOM, name: 'Room' });
    map.rows[1] = 'changed';
    expect(t.session.getAuthoredMap().rows[1]).toBe(ROOM_ROWS[1]);
  });

  it('after Start: the snapshot plus applied GM edits, with eaten food restored', () => {
    const t = createTestSession({ map: ROOM, mapMeta: META, config: { maxTicks: null, initialLives: 9 } });
    t.session.start();
    t.runToTick(40);
    expect(t.view().game.foodRemaining).toBeLessThan(16);
    t.session.pause();
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[3, 3]] });
    t.session.edit({ kind: 'spawn', role: 'virus', x: 4, y: 4 });
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[40, 40]] });
    const authored = t.session.getAuthoredMap();
    expect(authored.rows).toEqual(['#######', '#.....#', '#.___.#', '#.?#_.#'.replace('?', '_'), '#.___.#', '#.....#', '#######']);
    expect(authored.spawns).toEqual({ runner: { x: 1, y: 1 }, virus: { x: 4, y: 4 } });
    expect(authored.name).toBe('Room');
    // The live map still has the eaten food removed.
    expect(t.view().game.rows.join('')).not.toBe(authored.rows.join(''));
    expect(t.view().workingMap.map.rows).toEqual(authored.rows);
    expect(t.view().workingMap.dirty).toBe(true);
    // Export round trip: the serialized authored map loads back as the same map.
    const parsed = parseMapFile(serializeMapFile(authored));
    expect(parsed.ok).toBe(true);
    expect(parsed.map).toEqual(authored);
  });

  it('a rejected edit and food collection leave it unchanged; it survives into Ended; Restart starts again from the snapshot', () => {
    const t = createTestSession({ map: ROOM, mapMeta: META, config: { maxTicks: null, initialLives: 9 } });
    t.session.start();
    t.session.pause();
    t.session.edit({ kind: 'stroke', tile: 'WALL', cells: [[1, 1]] });
    expect(t.view().workingMap.dirty).toBe(false);
    expect(t.session.getAuthoredMap()).toEqual(ROOM);
    t.session.edit({ kind: 'stroke', tile: 'POWER', cells: [[2, 3]] });
    t.session.stop();
    expect(t.view().lifecycle).toBe('ended');
    expect(t.session.getAuthoredMap().rows[3]).toBe('#.o__.#');
    t.session.restart();
    expect(t.session.getAuthoredMap()).toEqual(ROOM);
    expect(t.view().workingMap.dirty).toBe(true);
    t.session.stop();
  });

  it('keeps the working map name through markSaved, in Ready and during a game', () => {
    const t = createTestSession({ map: ROOM, mapMeta: META, config: { maxTicks: null } });
    t.session.start();
    t.session.pause();
    t.session.edit({ kind: 'stroke', tile: 'PATH', cells: [[1, 2]] });
    expect(t.session.markSaved('My room')).toEqual({ ok: true });
    expect(t.view().workingMap).toMatchObject({ name: 'My room', origin: 'library', bundledId: null, dirty: false });
    expect(t.session.getAuthoredMap().name).toBe('My room');
    expect(t.view().workingMap.map.name).toBe('My room');
    expect(t.session.markSaved('x'.repeat(41)).error.code).toBe('invalid_argument');
    expect(t.session.markSaved('   ').error.code).toBe('invalid_argument');
  });
});
