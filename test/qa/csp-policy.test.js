// QA (Phase 4): the Content-Security-Policy text itself (AC-85, backing AC-58). Until now only a reviewer read it;
// how each browser enforces it stays manual (test plan M-12). The policies are pinned to ADR-004, and each AC-85
// property is also checked on its own, so a change that updates both files at once still has to keep them.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import viteConfig from '../../vite.config.js';

const ADR = readFileSync(
  new URL('../../docs/features/algorithm-battle-arena/02-planning/adr/004-sandbox-blob-worker.md', import.meta.url),
  'utf8',
);

/** The policy from the ADR-004 table row whose first cell starts with `label`. */
function adrPolicy(label) {
  const row = ADR.split('\n').find((line) => line.startsWith(`| \`${label}\``));
  expect(row, `ADR-004 has a row for ${label}`).toBeDefined();
  const cells = row.split('|').map((c) => c.trim()).filter(Boolean);
  return cells[1].replace(/^`|`$/g, '');
}

/** Directive name → source list. Fails on a duplicated directive (browsers ignore the second one). */
function directives(policy) {
  const out = new Map();
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/).filter(Boolean);
    if (name === undefined) continue;
    expect(out.has(name), `duplicate directive ${name}`).toBe(false);
    out.set(name, sources);
  }
  return out;
}

const DEV = viteConfig.server.headers['Content-Security-Policy'];
const PROD = viteConfig.preview.headers['Content-Security-Policy'];
const POLICIES = [['dev (npm start)', DEV], ['preview (built app)', PROD]];

describe('the CSP headers are configured on both servers (AC-85)', () => {
  it('npm start and npm run preview each send a Content-Security-Policy header', () => {
    expect(typeof DEV).toBe('string');
    expect(typeof PROD).toBe('string');
    expect(DEV.length).toBeGreaterThan(0);
    expect(PROD.length).toBeGreaterThan(0);
  });

  it('equal the ADR-004 policies verbatim', () => {
    expect(DEV).toBe(adrPolicy('vite'));
    expect(PROD).toBe(adrPolicy('vite preview'));
  });

  it('use the fixed ports the policies name (strictPort, so the dev ws: sources cannot drift)', () => {
    expect(viteConfig.server).toMatchObject({ port: 5173, strictPort: true });
    expect(viteConfig.preview).toMatchObject({ port: 4173, strictPort: true });
  });
});

describe.each(POLICIES)('%s policy (AC-85)', (_label, policy) => {
  const d = directives(policy);

  it("has no 'unsafe-eval' anywhere", () => {
    expect(policy).not.toMatch(/unsafe-eval/);
  });

  it('has no wildcard origin and no bare network scheme', () => {
    for (const [name, sources] of d) {
      for (const source of sources) {
        expect(source, `${name} ${source}`).not.toContain('*');
        expect(['http:', 'https:', 'ws:', 'wss:'], `${name} ${source}`).not.toContain(source);
      }
    }
  });

  it("denies by default and loads scripts from the page's own origin only", () => {
    expect(d.get('default-src')).toEqual(["'none'"]);
    expect(d.get('script-src')).toEqual(["'self'"]);
    expect(d.get('object-src')).toEqual(["'none'"]);
    expect(d.get('base-uri')).toEqual(["'none'"]);
  });

  it('allows blob: workers, so the sandbox contexts inherit this policy (no eval, no new Function)', () => {
    expect(d.get('worker-src')).toEqual(["'self'", 'blob:']);
  });
});

describe('connections to other origins (AC-85, AC-58)', () => {
  it('dev allows only its own origin plus the hot-reload ws: on localhost at the dev port', () => {
    const sources = directives(DEV).get('connect-src');
    expect(sources[0]).toBe("'self'");
    const extra = sources.slice(1);
    expect(extra.length).toBeGreaterThan(0);
    for (const source of extra) {
      expect(source).toMatch(/^ws:\/\/(localhost|127\.0\.0\.1):5173$/);
    }
  });

  it('the built app allows no connection at all, and no ws: source anywhere', () => {
    expect(directives(PROD).get('connect-src')).toEqual(["'none'"]);
    expect(PROD).not.toMatch(/\bwss?:/);
  });

  it("the built app allows no inline style and no font loading ('unsafe-inline' is dev-only, for Vite's style injection)", () => {
    const d = directives(PROD);
    expect(d.get('style-src')).toEqual(["'self'"]);
    expect(d.get('font-src')).toEqual(["'none'"]);
    expect(PROD).not.toMatch(/unsafe-inline/);
  });
});
