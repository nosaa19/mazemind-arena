// The deploy tooling (docs/deploy.md): the pure parts of scripts/deploy.mjs, and the Caddy site file in
// ops/caddy/. Nothing here opens a connection: the script only deploys when it is run directly.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import viteConfig from '../../vite.config.js';
import { DEFAULT_ROOT, expectedCsp, parseArgs, remoteCommands, rollbackHint } from '../../scripts/deploy.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const PROD_CSP = viteConfig.preview.headers['Content-Security-Policy'];
const CADDY = readFileSync(new URL('../../ops/caddy/mazemind.caddy', import.meta.url), 'utf8');
const PKG = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

/** The lines of the first top-level `header { … }` block (one tab of indentation) in the site file. */
function headerBlock() {
  const lines = CADDY.split('\n');
  const start = lines.findIndex((l) => l === '\theader {');
  const end = lines.findIndex((l, i) => i > start && l === '\t}');
  return lines.slice(start + 1, end).map((l) => l.trim());
}

describe('scripts/deploy.mjs options', () => {
  it('needs only a host, and defaults the rest', () => {
    expect(parseArgs(['--host=vps'])).toEqual({
      host: 'vps', url: null, ref: 'origin/main', root: DEFAULT_ROOT, list: false, rollback: null, dryRun: false, help: false,
    });
    expect(DEFAULT_ROOT).toBe('/srv/mazemind');
  });

  it('takes DEPLOY_* environment variables, and flags win over them', () => {
    const env = { DEPLOY_HOST: 'env-host', DEPLOY_URL: 'https://example.org/', DEPLOY_REF: 'v1', DEPLOY_ROOT: '/srv/app' };
    expect(parseArgs([], env)).toMatchObject({ host: 'env-host', url: 'https://example.org/', ref: 'v1', root: '/srv/app' });
    expect(parseArgs(['--host=flag-host', '--ref=main'], env)).toMatchObject({ host: 'flag-host', ref: 'main' });
  });

  it('accepts --list, --rollback and --dry-run, one at a time', () => {
    expect(parseArgs(['--host=vps', '--list']).list).toBe(true);
    expect(parseArgs(['--host=vps', '--rollback=2c28f26']).rollback).toBe('2c28f26');
    expect(parseArgs(['--host=vps', '--dry-run']).dryRun).toBe(true);
    expect(() => parseArgs(['--host=vps', '--list', '--rollback=2c28f26'])).toThrow(/only one of/);
    expect(parseArgs(['--help']).help).toBe(true);
  });

  it.each([
    [[], /--host/],
    [['--host=vps; rm -rf /'], /--host/],
    [['--host=-oProxyCommand=x'], /--host/],
    [['--host=vps', '--root=srv/mazemind'], /--root/],
    [['--host=vps', '--root=/srv/../etc'], /--root/],
    [['--host=vps', '--root=/srv/maze mind'], /--root/],
    [['--host=vps', '--ref=main;id'], /--ref/],
    [['--host=vps', '--ref=main..dev'], /--ref/],
    [['--host=vps', '--rollback=current'], /--rollback/],
    [['--host=vps', '--url=http://example.org/'], /https/],
    [['--host=vps', '--url=example.org'], /https/],
    [['--host=vps', '--force'], /unknown option/],
    [['vps'], /unknown argument/],
    // On/off options take no value, so a spelling such as --dry-run=true can never fall through to a real deploy.
    [['--host=vps', '--dry-run=true'], /--dry-run takes no value/],
    [['--host=vps', '--list=1'], /--list takes no value/],
    [['--help=x'], /--help takes no value/],
    // Value options need a value.
    [['--host'], /--host needs a value/],
    [['--host=vps', '--ref'], /--ref needs a value/],
    [['--host=vps', '--root='], /--root needs a value/],
    [['--host=vps', '--rollback'], /--rollback needs a value/],
  ])('rejects %j', (argv, message) => {
    expect(() => parseArgs(argv)).toThrow(message);
  });
});

describe('scripts/deploy.mjs remote commands', () => {
  const cmds = remoteCommands('/srv/mazemind');

  it('uploads into a .partial folder and renames it only after tar succeeds, never over a release', () => {
    const upload = cmds.upload('2c28f26');
    expect(upload).toMatch(/^set -e; /);
    expect(upload).toContain("R='/srv/mazemind/releases/2c28f26'");
    expect(upload).toContain('if [ -e "$R" ]; then');
    expect(upload).toContain('tar -C "$R.partial" --no-same-owner -xf -');
    expect(upload.indexOf('tar -C')).toBeLessThan(upload.indexOf('mv "$R.partial" "$R"'));
  });

  it('switches current with a single rename, and only to a release that has an index.html', () => {
    const sw = cmds.switch('2c28f26');
    expect(sw).toContain('if [ ! -f "$R/index.html" ]');
    expect(sw).toContain(`ln -sfn "$R" '/srv/mazemind/current.next'`);
    expect(sw).toContain(`mv -Tf '/srv/mazemind/current.next' '/srv/mazemind/current'`);
  });

  it('lists the releases and the current one, and reads current without failing when there is none', () => {
    expect(cmds.list).toContain("ls -1 '/srv/mazemind/releases'");
    expect(cmds.current).toBe("readlink '/srv/mazemind/current' || true");
  });

  it('checks whether a release is already on the host before building it', () => {
    expect(cmds.exists('2c28f26')).toBe("if [ -e '/srv/mazemind/releases/2c28f26' ]; then echo yes; else echo no; fi");
  });
});

describe('scripts/deploy.mjs rollback hint', () => {
  it('names the previous release, and the root when it is not the default, so it never targets another root', () => {
    expect(rollbackHint({ host: 'vps', root: DEFAULT_ROOT }, '/srv/mazemind/releases/2c28f26'))
      .toBe('npm run deploy -- --host=vps --rollback=2c28f26');
    expect(rollbackHint({ host: 'vps', root: '/srv/mazemind-test' }, '/srv/mazemind-test/releases/2c28f26'))
      .toBe('npm run deploy -- --host=vps --root=/srv/mazemind-test --rollback=2c28f26');
  });

  it('is null when there was no previous release', () => {
    expect(rollbackHint({ host: 'vps', root: DEFAULT_ROOT }, '')).toBeNull();
  });
});

describe('the production CSP on the host (runbook section 8, SR-1)', () => {
  it('the deploy reads the policy of the commit it deploys, from that checkout\'s vite.config.js', async () => {
    await expect(expectedCsp(REPO)).resolves.toBe(PROD_CSP);
    // Another checkout with another policy: the script must use that one, not the one next to the script.
    const other = mkdtempSync(path.join(tmpdir(), 'mazemind-csp-'));
    try {
      writeFileSync(path.join(other, 'vite.config.js'),
        "export default { preview: { headers: { 'Content-Security-Policy': \"default-src 'none'\" } } };\n");
      await expect(expectedCsp(other)).resolves.toBe("default-src 'none'");
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it('ops/caddy/mazemind.caddy sends exactly that policy', () => {
    expect(headerBlock()).toContain(`Content-Security-Policy "${PROD_CSP}"`);
  });

  it('sets the security headers up front, so they reach error responses (404) too', () => {
    // A "-" field would make Caddy defer the whole block, and a file_server 404 is written without it.
    const block = headerBlock();
    expect(block.filter((l) => l.startsWith('-'))).toEqual([]);
    for (const name of ['Strict-Transport-Security', 'X-Content-Type-Options', 'Referrer-Policy']) {
      expect(block.some((l) => l.startsWith(`${name} `)), name).toBe(true);
    }
    expect(CADDY).toMatch(/^\theader -Server$/m);
  });

  it('serves the current release as static files, with no listing', () => {
    expect(CADDY).toMatch(/^\troot \* \/srv\/mazemind\/current$/m);
    expect(CADDY).toMatch(/^\tfile_server$/m);
    expect(CADDY).not.toMatch(/browse|reverse_proxy|php_fastcgi/);
  });

  it('caches hashed assets for good only when the file exists, and never caches the page', () => {
    expect(CADDY).toMatch(/@assets \{\n\t\tpath \/assets\/\*\n\t\tfile\n\t\}/);
    expect(CADDY).toContain('header @assets Cache-Control "public, max-age=31536000, immutable"');
    expect(CADDY).not.toMatch(/header \/assets\/\* /);
    expect(CADDY).toContain('header / Cache-Control "no-cache"');
    expect(CADDY).toContain('header /index.html Cache-Control "no-cache"');
  });

  it('keeps no personal data in the access log: IPs masked, request headers removed (SECURITY.md)', () => {
    expect(CADDY).toContain('roll_keep_for 720h');
    expect(CADDY).toMatch(/request>remote_ip ip_mask \{\n\t+ipv4 16\n\t+ipv6 32\n\t+\}/);
    expect(CADDY).toMatch(/request>client_ip ip_mask \{/);
    expect(CADDY).toContain('request>headers delete');
    const security = readFileSync(new URL('../../SECURITY.md', import.meta.url), 'utf8');
    expect(security).toMatch(/access log/i);
    expect(security).not.toMatch(/no server/i);
  });

  it('`npm run deploy` runs the script with Node, so it works on every OS', () => {
    expect(PKG.scripts.deploy).toBe('node scripts/deploy.mjs');
  });
});
