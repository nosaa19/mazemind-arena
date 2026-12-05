// The deploy tooling (docs/deploy.md): the pure parts of scripts/deploy.mjs, and the Caddy site file in
// ops/caddy/. Nothing here opens a connection: the script only deploys when it is run directly.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import viteConfig from '../../vite.config.js';
import { expectedCsp, parseArgs, remoteCommands } from '../../scripts/deploy.mjs';

const PROD_CSP = viteConfig.preview.headers['Content-Security-Policy'];
const CADDY = readFileSync(new URL('../../ops/caddy/mazemind.caddy', import.meta.url), 'utf8');
const PKG = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

describe('scripts/deploy.mjs options', () => {
  it('needs only a host, and defaults the rest', () => {
    expect(parseArgs(['--host=vps'])).toEqual({
      host: 'vps', url: null, ref: 'origin/main', root: '/srv/mazemind', list: false, rollback: null, dryRun: false, help: false,
    });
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
    [["--host=vps", "--root=/srv/maze mind"], /--root/],
    [['--host=vps', '--ref=main;id'], /--ref/],
    [['--host=vps', '--ref=main..dev'], /--ref/],
    [['--host=vps', '--rollback=current'], /--rollback/],
    [['--host=vps', '--rollback'], /--rollback/],
    [['--host=vps', '--url=http://example.org/'], /https/],
    [['--host=vps', '--url=example.org'], /https/],
    [['--host=vps', '--force'], /unknown option/],
    [['vps'], /unknown argument/],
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

describe('the production CSP on the host (runbook section 8, SR-1)', () => {
  it('the deploy check expects the same policy as `npm run preview`', async () => {
    await expect(expectedCsp()).resolves.toBe(PROD_CSP);
  });

  it('ops/caddy/mazemind.caddy sends exactly that policy on every response', () => {
    const line = CADDY.split('\n').find((l) => l.trim().startsWith('Content-Security-Policy '));
    expect(line, 'a Content-Security-Policy header line').toBeDefined();
    expect(line.trim()).toBe(`Content-Security-Policy "${PROD_CSP}"`);
  });

  it('ops/caddy/mazemind.caddy serves the current release as static files, with no listing and safe caching', () => {
    expect(CADDY).toMatch(/^\troot \* \/srv\/mazemind\/current$/m);
    expect(CADDY).toMatch(/^\tfile_server$/m);
    expect(CADDY).not.toMatch(/browse|reverse_proxy|php_fastcgi/);
    expect(CADDY).toContain('header /assets/* Cache-Control "public, max-age=31536000, immutable"');
    expect(CADDY).toContain('header / Cache-Control "no-cache"');
    expect(CADDY).toContain('header /index.html Cache-Control "no-cache"');
  });

  it('`npm run deploy` runs the script with Node, so it works on every OS', () => {
    expect(PKG.scripts.deploy).toBe('node scripts/deploy.mjs');
  });
});
