# Contributing to MazeMind Arena

Thanks for helping. MazeMind Arena is used by teachers and students, so we favour code that is simple to read and
rules that are tested.

## Setup

1. Install [Node.js](https://nodejs.org/) **22.13 or later**. The project is developed on Node 26 LTS; with nvm,
   run `nvm use` in the repo (it reads `.nvmrc`).
2. `npm ci` to install exactly the locked dependencies.
3. `npm start` and open <http://localhost:5173>.

There are no runtime dependencies. The five development dependencies are Vite, Vitest, ESLint, `@eslint/js` and
`globals`.

## The checks (the only ones)

Every pull request must pass these, locally and in CI on Linux, Windows and macOS:

```bash
npm run lint          # ESLint, including the layer-boundary rules
npm test              # Vitest unit tests, run in Node
npm run build         # production build
npm run check:naming  # project naming check
```

`npm run verify` runs all four. Please do not add another test framework (no Playwright, jsdom, happy-dom or
Vitest browser mode): behaviour that only a real browser can show is covered by the QA checklist in
[`docs/qa/`](docs/qa/README.md) instead.
Scripts must work on Windows too, so no `rm -rf` or `VAR=value command` in `package.json`.

## How the code is organised

The code is split into layers. ESLint enforces what each layer may use and import, and
`test/lint/boundaries.test.js` proves each rule works.

| Layer | What lives there | Rules |
|---|---|---|
| `engine/` | Game rules, map model, seeded PRNG, match-record replay | Pure and synchronous. No `Math.random`, `Date`, `performance`, timers, Promises, DOM, Node APIs or `console`. Imports stay inside `engine/` and end in `.js`. Must run in a plain `node` process. |
| `runtime/` | The tick loop, agent host, timeouts, metrics, event log, session commands | Uses only the clock, scheduler and executor it is given. No browser globals, no Promises (callbacks only). Imports the engine only through `engine/index.js` and `engine/contract/`. |
| `browser/` | Adapters for Workers, storage, files and the real clock | Browser globals allowed. |
| `ui/model/` | UI decisions without the DOM: control availability, keyboard mapping, layout maths, log store | No DOM, no `window`, no storage. Tested in Node. |
| `ui/dom/` (the DOM half of the browser layer) | Views, canvas renderer, dialogs | Reaches the backend only through `runtime/index.js`. |

Two rules apply everywhere:

- **No `alert`, `confirm` or `prompt`.** They block the page and would charge students for timeouts. Use `<dialog>`.
- **Don't edit `eslint.config.js` to get around a boundary.** If a layer genuinely needs a new import edge, open an
  issue and explain why; boundary changes are reviewed as contract changes.

## Adding a map

Maps are JSON files in the v1 format described in [`docs/map-format.md`](docs/map-format.md). Put bundled maps in
`maps/`, keep them between 5×5 and 31×31, and make sure they validate (both spawns present, reachable food).

## Adding an example algorithm

Examples live in `examples/` and are listed in `examples/catalog.json`. An example is an ordinary student file: one
classic script, `decideMove(state)` plus an optional `init(state)`, no `import`, only the guaranteed globals. Add a
test under `test/examples/` that plays it against the random fallback.

## Changing the student API

The observation, the rules and the PRNG are a public contract that student files depend on.

- Any change updates [`docs/algorithm-api.md`](docs/algorithm-api.md) and its changelog.
- Bump `API_VERSION` or `RULES_VERSION` in `engine/contract/constants.js`: a minor version for additions, a major
  version for anything that could break an existing student file.
- The global names `decideMove`, `init` and `Arena` are reserved.

## Originality and naming

MazeMind Arena is an original game in the maze-chase genre. Please:

- contribute only **original** art, sprites, icons and maze styling, or assets under an MIT-compatible licence, and
  list them in [`CREDITS.md`](CREDITS.md);
- don't use the name, characters, art, sounds or maze look of any existing commercial game;
- call the food-collecting agent the **Runner** and the product **MazeMind Arena**. `npm run check:naming` enforces
  this in CI.

## Licence

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE), the same licence as
the project. There is no contributor licence agreement.

## Browser QA

The QA cases in [`docs/qa/test-cases.md`](docs/qa/test-cases.md) are the checks a person runs in a real browser.
Run the ones your change touches before you ask for review, and update the cases when behaviour or the UI changes.
Before a release, the whole list is run in Chrome, Edge, Firefox and Safari, and recorded in `docs/qa/runs/`.

`npm run qa:browser` is an optional helper that drives headless Chrome or Edge through many of these cases. It uses
only Node, needs no extra packages, and is not part of `npm test` or CI. See [`docs/qa/README.md`](docs/qa/README.md).

## Pull requests

- Keep pull requests focused, and fill in the checklist in the PR template.
- A pull request can be merged only when CI is green.
- Report security issues privately, as described in [SECURITY.md](SECURITY.md), not in a public issue.
