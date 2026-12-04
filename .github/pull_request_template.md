## What this changes

<!-- One or two sentences. Link the issue if there is one. -->

## Checklist

- [ ] CI is green (`npm run lint`, `npm test`, `npm run build`, `npm run check:naming`).
- [ ] Layer rules respected: no edits to `eslint.config.js` to get around a boundary.
- [ ] No `alert`, `confirm` or `prompt`; confirmations use `<dialog>`.
- [ ] Any new art, sprite, icon or maze styling is original to this project and listed in `CREDITS.md` (AC-56).
- [ ] Naming: the food-collecting agent is the **Runner** and the product is **MazeMind Arena** (AC-57).
- [ ] If the observation, rules or PRNG changed: `docs/algorithm-api.md`, its changelog and the version constant are updated (AC-32).
- [ ] If the map file shape changed: `formatVersion` and `docs/map-format.md` are updated (AC-43).
- [ ] If behaviour or the UI changed: the cases in `docs/qa/test-cases.md` are updated (see `docs/qa/README.md`).
- [ ] I agree my contribution is licensed under the MIT License (AC-59).

## Reviewer checklist (AC-91 c)

- [ ] AC-25 sandbox capability gaps documented · AC-32 API versioning · AC-43 map format version · AC-44 map docs
- [ ] AC-56 original art + credits · AC-59 licence · AC-60 README quickstart · AC-61 CONTRIBUTING
- [ ] AC-63 cross-platform scripts · AC-64 locked recipe only · AC-76 SECURITY.md
- [ ] AC-78 PRNG documented · AC-82 shared harness core · AC-85 CSP headers
