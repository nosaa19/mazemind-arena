# Deploying MazeMind Arena

MazeMind Arena is a static site: `npm run build` writes `index.html` and a few files in `assets/` to `dist/`, and
any web server can serve them. The live site, <https://mazemind.naufal-sa.id>, is served by Caddy on a small Linux
server. This page describes that setup; the same rules apply to any other host.

## The one rule: send the Content-Security-Policy header

The student sandbox depends on the Content-Security-Policy (CSP): it is what stops student code from reaching the
network or using `eval`. `npm start` and `npm run preview` send it, but a static host does **not** unless you
configure it. **Never host the app without this header on every response:**

```text
Content-Security-Policy: default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'none'; style-src 'self'; img-src 'self' data: blob:; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; manifest-src 'none'
```

It must match `PROD_CSP` in [`vite.config.js`](../vite.config.js) exactly. `test/qa/deploy.test.js` checks that
[`ops/caddy/mazemind.caddy`](../ops/caddy/mazemind.caddy) does, and `npm run deploy -- --url=…` checks the live
site after every deploy. A host that cannot send response headers (GitHub Pages, for example) is not supported:
see section 8 of the [release runbook](features/algorithm-battle-arena/05-release/runbook.md).

The app must be served from the **root** of its host name (`https://<domain>/`). The build references
`/assets/…`, so a sub-path such as `https://<domain>/mazemind/` would need a Vite `base` setting and a new build.

## How the server is laid out

```text
/srv/mazemind/
├── releases/
│   ├── 2c28f26/          one folder per deployed commit: index.html and assets/
│   └── …
└── current -> releases/2c28f26
```

Caddy serves `/srv/mazemind/current`. A deploy uploads a new release folder and then points `current` at it with a
single rename, so visitors never see a half-uploaded site. Rolling back is pointing `current` at an older folder.
`index.html` is never cached and the files in `assets/` have content hashes in their names, so a switch takes
effect on the next page load.

The server needs only `ssh`, `tar` and a web server: no Node.js and no rsync. Your machine needs Node.js 22.13 or
later, Git, `ssh` and `tar` (all included in current macOS, Linux and Windows).

## One-time setup (needs sudo on the server)

1. **DNS:** an `A` record (and `AAAA`, if the server has IPv6) for the host name, pointing at the server.
2. **Folders,** owned by the account you deploy with, so later deploys need no sudo:
   ```bash
   sudo install -d -o <deploy-user> -g <deploy-user> -m 755 /srv/mazemind /srv/mazemind/releases
   ```
3. **The Caddy site.** Copy [`ops/caddy/mazemind.caddy`](../ops/caddy/mazemind.caddy) to
   `/etc/caddy/sites/mazemind.caddy` (change the host name on its first line if you use another domain), and make
   sure the main `/etc/caddy/Caddyfile` ends with:
   ```caddyfile
   import /etc/caddy/sites/*.caddy
   ```
   If another tool installs that Caddyfile, add the line to that tool's copy too, or its next run removes it.
4. **Validate and reload.** Create the log file as the `caddy` user and validate as that user, so no file is
   created as root; Caddy keeps the old configuration if a reload fails:
   ```bash
   sudo install -o caddy -g caddy -m 640 /dev/null /var/log/caddy/mazemind-access.log
   sudo -u caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   sudo systemctl reload caddy
   ```
   Caddy gets the HTTPS certificate from Let's Encrypt by itself once DNS points at the server.

## Deploy a release

```bash
npm run deploy -- --host=<ssh-host> --url=https://mazemind.naufal-sa.id/
```

`<ssh-host>` is anything `ssh` accepts, typically an alias from `~/.ssh/config`. The script:

1. fetches `origin` and resolves `--ref` (default `origin/main`) to a commit, and stops at once if that release is
   already on the server;
2. checks it out in a temporary git worktree, so uncommitted changes can never be deployed, and runs `npm ci`;
3. with `--url`, compares the live CSP header with **that commit's** `PROD_CSP`, and stops before uploading
   anything if they differ (see [Changing the CSP](#changing-the-csp));
4. runs `npm run verify` (lint, tests, build, naming check);
5. uploads `dist/` into `/srv/mazemind/releases/<commit>` (into a `.partial` folder that is renamed only when the
   upload succeeded);
6. points `current` at the new release;
7. with `--url`, checks that the live page is byte-identical to the build and still carries the commit's CSP.
   If it does not, or the check cannot run, it prints the rollback command (for the same `--root`) and exits
   with an error.

| Option | Environment variable | Default |
|---|---|---|
| `--host` | `DEPLOY_HOST` | (required) |
| `--url` | `DEPLOY_URL` | none: skip the live check |
| `--ref` | `DEPLOY_REF` | `origin/main` |
| `--root` | `DEPLOY_ROOT` | `/srv/mazemind` |
| `--dry-run` | — | resolve the commit and show the current release; build and upload nothing |
| `--list` | — | list the releases on the server and the current one |
| `--rollback=<release>` | — | point `current` at an existing release |

On/off options take no value: `--dry-run=true` is an error, not a deploy. Deploy only what is merged to `main`
with green CI. The script is owner tooling: it is never run by `npm test` or CI.

## Changing the CSP

The commit being deployed is the source of truth for the policy, but the server sends whatever its Caddy site file
says. So when a change touches `PROD_CSP` in `vite.config.js`, it must change `ops/caddy/mazemind.caddy` in the same
commit (`test/qa/deploy.test.js` fails otherwise), and the deploy refuses to go live until the server has it:

1. Install the new site file on the server and reload Caddy (step 3 and 4 of the one-time setup).
2. Then deploy as usual. The pre-upload check now passes.

Between the two steps, the old release runs under the new policy, so a change that loosens or tightens the policy
must work with both.

## Check the live site

After every deploy, run the hosted QA checks from [`docs/qa/`](qa/README.md) in Chrome or Edge:

```bash
curl -sI https://mazemind.naufal-sa.id/ | grep -i content-security-policy
curl -sI https://mazemind.naufal-sa.id/does-not-exist | grep -i -E "^HTTP|content-security-policy"
curl -sI https://mazemind.naufal-sa.id/assets/does-not-exist.js | grep -i -E "^HTTP|cache-control"
npm run qa:browser -- --browser=chrome --launch --base-url=https://mazemind.naufal-sa.id/ --cases=QA-SANDBOX-02,QA-BOOT-01
```

The 404 must carry the CSP too, and a missing asset must not be cached (no `immutable`). QA-SANDBOX-02 checks the
exact CSP header and that all 14 hostile student scripts stay blocked; QA-BOOT-01 plays a game from first load.
Run them in Edge too (`--browser=edge`). Record the run in `docs/qa/runs/`.

The access log (`/var/log/caddy/mazemind-access.log`, 30 days) masks IP addresses and drops request headers, as
`SECURITY.md` promises. Keep it that way when you change the site file.

## Roll back

```bash
npm run deploy -- --host=<ssh-host> --list
npm run deploy -- --host=<ssh-host> --rollback=<release>
```

The switch is instant. To remove old releases, delete their folders under `/srv/mazemind/releases/` on the
server; never the one `current` points at.
