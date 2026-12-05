# Security policy

## Reporting a vulnerability

Please report security issues **privately** through GitHub's private vulnerability reporting:
open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue for a
vulnerability, and please do not post exploit details publicly before a fix is available.

We aim to acknowledge reports within a week. This is a volunteer-run educational project, so please be patient.

## Scope

- **The in-browser sandbox is practice-grade, not a security boundary.** Student algorithms run in an isolated Web
  Worker with network access blocked by a Content Security Policy and dangerous capabilities removed. It is designed
  to stop accidents and casual tampering during a practice session on your own machine. Known per-browser gaps are
  documented in [`docs/algorithm-api.md`](docs/algorithm-api.md). Reports of new escapes are still welcome.
- Official tournaments with server-side execution are not part of this release.
- The app has no accounts and stores no personal data; maps are saved in your browser's local storage only.
- The hosted site, <https://mazemind.naufal-sa.id>, is static files only: your algorithms and maps never leave your
  browser. Its web server keeps an access log for 30 days to debug problems, with IP addresses masked (IPv4 to /16,
  IPv6 to /32) and request headers such as User-Agent and Referer removed. The configuration is
  [`ops/caddy/mazemind.caddy`](ops/caddy/mazemind.caddy).
