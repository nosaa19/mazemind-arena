# QA run: 2026-12-05 — first deploy of the release (`2c28f26`)

The checks after the first deploy to the live site, <https://mazemind.naufal-sa.id> (see `docs/deploy.md`).

| Field | Value |
|---|---|
| Date | 2026-12-05 |
| Commit | `2c28f26` (`main`, the merge of PR #1) |
| Tester | QA agent (automated), for the owner |
| Method | automated (`npm run qa:browser`) and `curl` |
| Browsers | Chrome 158.0.8127.108 (headless, 2026-12-05); Edge 158.0.4370.61 (headless, 2026-12-05, after the PR #7 review) |
| Viewports | 1280×720 |
| Targets | hosted: <https://mazemind.naufal-sa.id> (Caddy, production CSP as a response header) |
| Catalogue | `docs/qa/test-cases.md` as of `2c28f26` |

## Summary

- **Both hosted checks passed:** QA-SANDBOX-02 (the CSP header and all 14 hostile fixtures) and QA-BOOT-01 (first
  load and a full game).
- **The header is right:** `curl -sI` on `/`, `/index.html` and a hashed asset shows the production policy exactly
  as in `vite.config.js`.
- **The upload is right:** the files on the server are byte-identical to a clean build of `2c28f26`.
- **Edge passed too,** after the PR #7 review pointed out the gap.
- **Firefox and Safari on the hosted URL were waived by the owner** on 2026-12-06, before the README announced the site.
  They are tracked in issue #4.

## Results

| Case | Chrome @ 1280×720 (hosted) | Edge @ 1280×720 (hosted) | Notes |
|---|---|---|---|
| QA-SANDBOX-02 | pass (auto) | pass (auto) | 17 of 17 steps in each. |
| QA-BOOT-01 | pass (auto) | pass (auto) | 8 of 8 steps in each. |

## Evidence

- **HTTPS:** a Let's Encrypt certificate for the host name, valid from 2026-12-05 to 2027-03-05. `http://` answers
  308 with a redirect to `https://`.
- **Headers** on `/`, `/index.html` and `/assets/index-CTGg8XC5.js`, all HTTP/2 200:
  - `content-security-policy`: exactly the production policy (`PROD_CSP` in `vite.config.js`);
  - `strict-transport-security: max-age=31536000`;
  - `cache-control: no-cache` on `/` and `/index.html`, and `public, max-age=31536000, immutable` on the asset.
- **Upload:** the SHA-256 of every file on the server matches the local clean build (`index.html`,
  `assets/index-CTGg8XC5.js`, `assets/index-BR_xLnmd.css`).
- **QA-SANDBOX-02:**
  - The document's policy is exactly the one in test-plan M-12 step 2. A game makes 7 requests, all same-origin or
    `blob:`/`data:`.
  - All 14 hostile fixtures fall back or stay contained, with no "GAP:" row, no completed foreign request, and
    unchanged storage keys. For example, `hostile-network.js` reports `fetch`, `XMLHttpRequest` and `WebSocket` as
    not defined, and `hostile-function-this.js` gets an `EvalError` for `Function()` and `eval`.
- **QA-BOOT-01:**
  - Ready with both agents on "Random (default)", and a validation of "No problems".
  - 16 ticks in 2.0 s at 1×, and the game ran to "Ended — Time limit reached" at tick 3,000.
  - A reload gave a new seed.
  - Back/forward cache: the page was restored while Running, and its controls still worked.

## Human-judgement steps

None in these two cases.

## Findings

None.

## Console errors, exceptions and CSP reports

QA-BOOT-01 had none. QA-SANDBOX-02 had exactly the expected three: the `hostile-dynamic-import` fixture's
cross-origin `import()` was refused by `script-src 'self'`. That gave one report in the Worker, the same report
echoed on the page, and one request that failed with `blocked=csp`. The same happens on `npm run preview`.

Edge had one more entry: a reload of the page itself (`https://mazemind.naufal-sa.id/`, same origin) between two
fixtures timed out once (`net::ERR_TIMED_OUT` after about 38 s). It was not a CSP block or a foreign request, and
the case went on and passed. Treated as a one-off network delay; watch for it in later runs.

## Not run

- Firefox and Safari on the hosted site: waived by the owner on 2026-12-06, tracked in issue #4.
- The rest of the catalogue on the hosted site. It serves the same build that passed on the preview target in the
  2026-12-04 run.

## Review follow-up (2026-12-06)

The PR #7 review found that error responses went out without the security headers (a `-Server` field deferred the
whole header block), that a missing asset's 404 was marked `immutable`, and that the access log kept full IP
addresses and request headers. `ops/caddy/mazemind.caddy` fixes all three; the results after installing it on the
server are recorded below.

Installed on 2026-12-06 (the owner ran the sudo step; the live site file is identical to `ops/caddy/mazemind.caddy`
at `e9c85dc`). `curl -sI` afterwards:

| Path | Status | CSP | `nosniff`, `Referrer-Policy` | `Cache-Control` |
|---|---|---|---|---|
| `/` | 200 | exact | yes | `no-cache` |
| `/index.html` | 200 | exact | yes | `no-cache` |
| `/assets/index-CTGg8XC5.js` | 200 | exact | yes | `public, max-age=31536000, immutable` |
| `/does-not-exist` | 404 | exact | yes | none |
| `/assets/does-not-exist.js` | 404 | exact | yes | none (no longer `immutable`) |

The `Server` header is gone from normal responses. 404s still say `server: Caddy`, because Caddy cannot delete a
header on an error it writes itself; that is harmless. The page itself is unchanged: the live `index.html` is still
byte-identical to the build of `2c28f26`.
