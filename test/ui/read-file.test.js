// FE-8: file adapters — size caps before reading, SHA-256, input reset, and the Export download (AC-30, AC-41, AC-42).
// Runs on Node 22.13+, where File, Blob, TextEncoder and crypto.subtle are globals.
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { MAX_MAP_FILE_BYTES, MAX_STUDENT_FILE_BYTES } from '../../engine/contract/constants.js';
import { downloadText } from '../../browser/files/download.js';
import { readFromInput, readMapFile, readStudentFile, sha256Hex } from '../../browser/files/read-file.js';
import { createTestSession } from '../support/fake-time.js';

/** A File whose text() is spied on, so a test can prove it was never read. */
function spiedFile(parts, name, options) {
  const file = new File(parts, name, options);
  const text = vi.spyOn(file, 'text');
  return { file, text };
}

/** A File-like object of any declared size that must never be read. */
function hugeFile(name, size) {
  return { name, size, text: vi.fn(async () => { throw new Error('must not be read'); }) };
}

describe('sha256Hex', () => {
  it('matches the known SHA-256 vectors (lowercase hex of the UTF-8 text)', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    // UTF-8, not UTF-16: "é" is hashed as the two bytes c3 a9.
    expect(await sha256Hex('é')).toBe(createHash('sha256').update(Buffer.from([0xc3, 0xa9])).digest('hex'));
  });
});

describe('readStudentFile (AC-30)', () => {
  it('reads a file into a "file" AgentSelection with its size and SHA-256', async () => {
    const { file, text } = spiedFile(['function decideMove(s) { return "STAY"; }'], 'runner.js', { type: 'text/javascript' });
    const result = await readStudentFile(file);
    expect(text).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      ok: true,
      selection: { kind: 'file', name: 'runner.js', size: file.size, text: 'function decideMove(s) { return "STAY"; }', sha256: await sha256Hex('function decideMove(s) { return "STAY"; }') },
    });
    expect(result.selection.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it(`accepts exactly ${MAX_STUDENT_FILE_BYTES} bytes and rejects one more before reading`, async () => {
    const atLimit = spiedFile(['x'.repeat(MAX_STUDENT_FILE_BYTES)], 'big.js');
    expect((await readStudentFile(atLimit.file)).ok).toBe(true);
    const over = spiedFile(['x'.repeat(MAX_STUDENT_FILE_BYTES + 1)], 'bigger.js');
    const result = await readStudentFile(over.file);
    expect(result).toMatchObject({ ok: false, error: { code: 'file_too_large', details: { size: MAX_STUDENT_FILE_BYTES + 1, max: MAX_STUDENT_FILE_BYTES } } });
    expect(result.error.message).toContain('262,144 bytes');
    expect(over.text).not.toHaveBeenCalled();
  });

  it('checks File.size in bytes, not characters', async () => {
    const multibyte = 'é'.repeat(MAX_STUDENT_FILE_BYTES / 2 + 1); // fewer characters than the cap, more bytes
    const { file, text } = spiedFile([multibyte], 'accents.js');
    expect(file.size).toBeGreaterThan(MAX_STUDENT_FILE_BYTES);
    expect((await readStudentFile(file)).error.code).toBe('file_too_large');
    expect(text).not.toHaveBeenCalled();
  });

  it('a session accepts the selection as it is', async () => {
    const { file } = spiedFile(['fake:reply'], 'runner.js');
    const { selection } = await readStudentFile(file);
    const t = createTestSession();
    expect(t.session.selectAgent('runner', selection)).toEqual({ ok: true });
    expect(t.view().agents.runner.selection).toMatchObject({ kind: 'file', name: 'runner.js', size: file.size, sha256: selection.sha256 });
  });

  it('reports a read failure and a missing crypto.subtle', async () => {
    const broken = { name: 'x.js', size: 3, text: async () => { throw new Error('gone'); } };
    expect((await readStudentFile(broken)).error.code).toBe('read_failed');
    vi.stubGlobal('crypto', {});
    expect((await readStudentFile(new File(['a'], 'a.js'))).error.code).toBe('hash_failed');
    vi.unstubAllGlobals();
    expect((await readStudentFile(null)).error.code).toBe('no_file');
  });
});

describe('readMapFile (AC-42, decision E-10)', () => {
  it('reads the text for importMap', async () => {
    const { file } = spiedFile(['{"formatVersion":1}'], 'maze.json', { type: 'application/json' });
    expect(await readMapFile(file)).toEqual({ ok: true, name: 'maze.json', text: '{"formatVersion":1}' });
  });

  it(`rejects a file over ${MAX_MAP_FILE_BYTES} bytes before reading, as too_large`, async () => {
    const file = hugeFile('huge.json', MAX_MAP_FILE_BYTES + 1);
    const result = await readMapFile(file);
    expect(result).toMatchObject({ ok: false, error: { code: 'too_large', details: { max: MAX_MAP_FILE_BYTES } } });
    expect(file.text).not.toHaveBeenCalled();
    const atLimit = spiedFile(['x'.repeat(MAX_MAP_FILE_BYTES)], 'limit.json');
    expect((await readMapFile(atLimit.file)).ok).toBe(true);
  });
});

describe('readFromInput (AC-30: the same file can be picked again)', () => {
  const input = (files) => ({ files, value: 'C:\\fakepath\\runner.js' });

  it('resets the input value after a successful read', async () => {
    const el = input([new File(['fake:reply'], 'runner.js')]);
    const result = await readFromInput(el, readStudentFile);
    expect(result.ok).toBe(true);
    expect(el.value).toBe('');
  });

  it('resets it after a rejected file and after a cancelled picker too', async () => {
    const big = input([hugeFile('big.js', MAX_STUDENT_FILE_BYTES + 1)]);
    expect((await readFromInput(big, readStudentFile)).error.code).toBe('file_too_large');
    expect(big.value).toBe('');
    const cancelled = input([]);
    expect((await readFromInput(cancelled, readMapFile)).error.code).toBe('no_file');
    expect(cancelled.value).toBe('');
    const none = input(null);
    expect((await readFromInput(none, readMapFile)).error.code).toBe('no_file');
    expect(none.value).toBe('');
  });

  it('resets it even when the reader throws', async () => {
    const el = input([new File(['x'], 'x.js')]);
    await expect(readFromInput(el, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(el.value).toBe('');
  });

  it('reading the same file twice gives the same selection both times', async () => {
    const file = new File(['fake:reply'], 'runner.js');
    const el = input([file]);
    const a = await readFromInput(el, readStudentFile);
    el.value = 'C:\\fakepath\\runner.js';
    const b = await readFromInput(el, readStudentFile);
    expect(b).toEqual(a);
  });
});

describe('downloadText (AC-42 Export)', () => {
  function fakeDom() {
    const clicks = [];
    const body = { children: [], append(el) { this.children.push(el); } };
    const document = {
      body,
      createElement(tag) {
        const el = { tag, href: '', download: '', rel: '', hidden: false, click() { clicks.push({ href: this.href, download: this.download }); }, remove() { body.children.splice(body.children.indexOf(this), 1); } };
        return el;
      },
    };
    const urls = { created: [], revoked: [] };
    const URL = { createObjectURL(blob) { urls.created.push(blob); return `blob:${urls.created.length}`; }, revokeObjectURL(url) { urls.revoked.push(url); } };
    const timers = [];
    return { document, URL, Blob, setTimeout: (fn, ms) => timers.push([fn, ms]), clicks, urls, timers, body };
  }

  it('clicks a temporary download link for a JSON blob and revokes its URL later', async () => {
    const dom = fakeDom();
    expect(downloadText('Pinwheel.json', '{"a":1}\n', {}, dom)).toEqual({ ok: true });
    expect(dom.clicks).toEqual([{ href: 'blob:1', download: 'Pinwheel.json' }]);
    expect(dom.body.children).toEqual([]);
    const blob = dom.urls.created[0];
    expect(blob.type).toBe('application/json');
    expect(await blob.text()).toBe('{"a":1}\n');
    expect(dom.urls.revoked).toEqual([]);
    dom.timers[0][0]();
    expect(dom.urls.revoked).toEqual(['blob:1']);
  });

  it('reports a failure and revokes the URL at once', () => {
    const dom = fakeDom();
    dom.document.createElement = () => { throw new Error('no DOM'); };
    expect(downloadText('x.json', '{}', {}, dom)).toMatchObject({ ok: false, error: { code: 'download_failed' } });
    expect(dom.urls.revoked).toEqual(['blob:1']);
  });
});
