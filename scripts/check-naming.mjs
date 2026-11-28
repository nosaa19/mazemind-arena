// SHARED — written by the orchestrator. Spec: docs/features/algorithm-battle-arena/02-planning/adr/005-lint-boundaries.md
// ("Naming check", AC-57).
//
// MazeMind Arena does not use the name of the arcade game that inspired its genre. This check fails if that
// legacy name appears in any file path or text file outside a small allowlist (the recon docs that quote the
// original brief, and this script). It is the only file that may contain the pattern.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

// Joined, hyphenated, spaced, underscored and camel-cased spellings; case-insensitive.
const LEGACY_NAME = new RegExp(['p', 'a', 'c'].join('') + '[-_ ]?' + ['m', 'a', 'n'].join(''), 'i');

const ALLOWLIST = [
  /^docs\/features\/[^/]+\/00-recon\//,
  /^docs\/features\/[^/]+\/state\.json$/,
  /^scripts\/check-naming\.mjs$/,
];

// Tracked files plus untracked, non-ignored ones, so a local run also covers files not yet committed.
const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
const files = [...new Set(listed.split('\0').filter(Boolean))].sort();

const hits = [];
for (const file of files) {
  if (ALLOWLIST.some((re) => re.test(file))) continue;
  if (LEGACY_NAME.test(file)) hits.push(`${file}: (file path)`);
  if (!existsSync(file)) continue; // deleted in the working tree but still tracked

  const buffer = readFileSync(file);
  if (buffer.subarray(0, 8192).includes(0)) continue; // binary: only the path is checked

  const lines = buffer.toString('utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    if (LEGACY_NAME.test(line)) hits.push(`${file}:${i + 1}`);
  });
}

if (hits.length > 0) {
  console.error('Naming check failed: the legacy game name appears in these places.');
  console.error('Use "Runner" for the food-collecting agent and "MazeMind Arena" for the product (AC-57).');
  for (const hit of hits) console.error(`  ${hit}`);
  process.exit(1);
}
console.log(`Naming check passed (${files.length} files scanned).`);
