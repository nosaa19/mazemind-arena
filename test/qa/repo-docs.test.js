// QA (Phase 4): the mechanical parts of the public-repo documents (AC-59, AC-60, AC-61, AC-76). Their wording stays
// a PR-review item (AC-91 c); this pins what a machine can check: the verbatim MIT text, a quickstart of at most 3
// commands after `git clone`, and links that point at files that exist.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const exists = (p) => existsSync(new URL(`../../${p}`, import.meta.url));

// The MIT License as published by the Open Source Initiative, with the Q27 copyright line.
const MIT = `MIT License

Copyright (c) 2026 MazeMind Arena contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

/** Relative link targets in a markdown file (no scheme, no anchor-only links). */
function relativeLinks(markdown) {
  return [...markdown.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1])
    .filter((href) => !/^[a-z]+:/i.test(href) && !href.startsWith('#'))
    .map((href) => href.split('#')[0]);
}

describe('LICENSE (AC-59)', () => {
  it('is the MIT licence text verbatim, with the agreed copyright line', () => {
    expect(read('LICENSE').replace(/\r\n/g, '\n')).toBe(MIT);
  });
});

describe('README (AC-60)', () => {
  const readme = read('README.md');

  it('has a quickstart of at most 3 commands after git clone', () => {
    const block = readme.match(/## Quickstart[\s\S]*?```(?:bash|sh)?\n([\s\S]*?)```/);
    expect(block).not.toBeNull();
    const commands = block[1].split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'));
    expect(commands[0]).toMatch(/^git clone /);
    expect(commands.length - 1).toBeLessThanOrEqual(3);
    expect(commands.at(-1)).toBe('npm start');
  });

  it('names the product and both roles, the Node versions, the file:// note and the practice-only sandbox', () => {
    for (const text of ['MazeMind Arena', 'Runner', 'Virus', '22.13', 'Node 26', '.nvmrc', 'file://', 'practice only']) {
      expect(readme, text).toContain(text);
    }
    for (const command of ['npm test', 'npm run lint', 'npm run build']) expect(readme, command).toContain(command);
  });

  it('links the API docs, map format, CONTRIBUTING, SECURITY and LICENSE, and every relative link resolves', () => {
    const links = relativeLinks(readme);
    for (const target of ['docs/algorithm-api.md', 'docs/map-format.md', 'CONTRIBUTING.md', 'SECURITY.md', 'LICENSE']) {
      expect(links, target).toContain(target);
    }
    for (const link of links) expect(exists(link), link).toBe(true);
  });
});

describe('CONTRIBUTING and SECURITY (AC-61, AC-76)', () => {
  it('CONTRIBUTING accepts contributions under MIT with no CLA, and its links resolve', () => {
    const text = read('CONTRIBUTING.md');
    expect(text).toMatch(/MIT License/);
    expect(text).toMatch(/no contributor licence agreement/i);
    for (const link of relativeLinks(text)) expect(exists(link), link).toBe(true);
  });

  it('SECURITY uses private vulnerability reporting and says the sandbox is practice-grade', () => {
    const text = read('SECURITY.md');
    expect(text).toMatch(/private vulnerability reporting/i);
    expect(text).toMatch(/not a security boundary/i);
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
  });
});
