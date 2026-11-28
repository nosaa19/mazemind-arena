// SHARED — written by the orchestrator. Spec: docs/features/algorithm-battle-arena/02-planning/architecture.md
// ("Shared file specifications") and adr/004-sandbox-blob-worker.md (CSP policies, verbatim).
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const repositoryUrl = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');

// Dev server (`npm start`): Vite's HMR client needs the ws: entries and injected styles need 'unsafe-inline'.
const DEV_CSP =
  "default-src 'none'; script-src 'self'; worker-src 'self' blob:; " +
  "connect-src 'self' ws://localhost:5173 ws://127.0.0.1:5173; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; " +
  "frame-ancestors 'none'";

// Built app (`npm run preview`): no network at all.
const PROD_CSP =
  "default-src 'none'; script-src 'self'; worker-src 'self' blob:; connect-src 'none'; style-src 'self'; " +
  "img-src 'self' data: blob:; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; " +
  "frame-ancestors 'none'; manifest-src 'none'";

export default defineConfig({
  server: { port: 5173, strictPort: true, headers: { 'Content-Security-Policy': DEV_CSP } },
  preview: { port: 4173, strictPort: true, headers: { 'Content-Security-Policy': PROD_CSP } },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
  define: { __APP_REPOSITORY_URL__: JSON.stringify(repositoryUrl) },
});
