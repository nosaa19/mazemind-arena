# scripts/qa: the browser QA driver

An optional tool that runs the automatable steps of the QA cases in [`docs/qa/test-cases.md`](../../docs/qa/test-cases.md)
in headless Chrome or Edge, over the Chrome DevTools Protocol. It uses only Node's built-in `WebSocket` and `fetch`,
and adds no dependency. It is **not** part of `npm test` or CI.

```bash
npm start                                                          # the app, in another terminal
npm run qa:browser                                                 # lists the cases, launches nothing
npm run qa:browser -- --browser=chrome --launch --cases=QA-BOOT-01,QA-MAP-01
npm run qa:browser -- --browser=edge --launch --viewport=1280x600 --cases=QA-LAYOUT-01
node scripts/qa/report.mjs > summary.md                           # summary of the latest results
```

How and when to run it, every flag, how to record a run and how to add a case: [`docs/qa/README.md`](../../docs/qa/README.md).

| File | Role |
|---|---|
| `run.mjs` | The runner: config, browser launch, case registry, results and events files |
| `report.mjs` | A Markdown summary of the results files |
| `lib/config.mjs` | Flags and `QA_*` environment variables, defaults, and output sanitizing |
| `lib/cdp.mjs` | A minimal DevTools Protocol client: tabs, input events, screenshots, Worker sessions |
| `lib/app.mjs` | App-level helpers: buttons by label, Game Status, Players, Event Log, maze cells, file choosers |
| `cases/*.mjs` | One function per case, exported in `cases` with its ID, legacy ID and title |
