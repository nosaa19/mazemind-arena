# MazeMind Arena

MazeMind Arena is a browser-based maze arena for learning algorithms. Students write two autonomous agents in
plain JavaScript: the **Runner**, which collects food and avoids capture, and the **Virus**, which hunts the Runner as
a team of up to four Viruses (each runs its own copy of the Virus file; they are slower than the Runner and leave
their spawn one at a time).
A **Game Master** runs the match live from a control center: pause, change speed, teleport or freeze agents,
steer them by hand, and redraw the maze while the game is running. Every intervention is logged.

> **Status:** early development. The first slice is in place: the game engine, the practice sandbox and the Game
> Master Control Center, running in the browser. Student accounts, tournaments and server-side matches come later.

**Try it online:** <https://mazemind.naufal-sa.id>. Nothing to install: load the example algorithms, or your own `.js` files.

## Quickstart

Prerequisites: [Node.js](https://nodejs.org/) **22.13 or later** (Node 26 LTS recommended; if you use nvm, run
`nvm use` in the repo to pick up `.nvmrc`) and Git.

```bash
git clone https://github.com/nosaa19/mazemind-arena.git
cd mazemind-arena
npm ci
npm start
```

Then open <http://localhost:5173>.

> Opening `index.html` straight from disk (`file://`) does **not** work: browsers block the module scripts and
> workers the app needs. Always use `npm start` (development) or `npm run build` + `npm run preview`.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Development server on <http://localhost:5173> |
| `npm test` | Unit tests (Vitest, in Node) |
| `npm run lint` | ESLint, including the layer-boundary rules |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build on <http://localhost:4173> |
| `npm run check:naming` | Project naming check (runs in CI) |
| `npm run verify` | Lint, test, build and naming check in one go |
| `npm run qa:browser` | Optional browser QA driver for Chrome and Edge ([`docs/qa/`](docs/qa/README.md)) |
| `npm run deploy` | Owner tooling: deploy a release to the server ([`docs/deploy.md`](docs/deploy.md)) |

## Writing an algorithm

Each role is **one plain JavaScript file** (`runner.js` or `virus.js`) that defines a `decideMove(state)` function
returning `"UP"`, `"DOWN"`, `"LEFT"`, `"RIGHT"` or `"STAY"`. Top-level variables persist for the whole game, and an
optional `init(state)` runs before the first move. No `import`/`require`, at most 256 KB.

- Starter files that move at random, with comments on `decideMove` and `state`:
  [`examples/starter-runner.js`](examples/starter-runner.js) and [`examples/starter-virus.js`](examples/starter-virus.js).
  The app's Players panel offers them as `runner.js` and `virus.js` downloads.
- Student API and observation schema: [`docs/algorithm-api.md`](docs/algorithm-api.md)
- Map file format: [`docs/map-format.md`](docs/map-format.md)

**The in-browser sandbox is for practice only.** It isolates student code well enough for a classroom, but it is not
a security boundary. Official tournament execution (on a server) is planned for a later release.

## Contributing, security and licence

- How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md)
- Reporting a vulnerability: [SECURITY.md](SECURITY.md)
- Art and asset credits: [CREDITS.md](CREDITS.md)
- Licence: [MIT](LICENSE)
