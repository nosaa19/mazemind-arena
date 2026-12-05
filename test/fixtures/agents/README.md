# Agent fixtures

Student scripts that exercise the sandbox contract. Each is a classic script in the form a student would write (API v1, `docs/algorithm-api.md`). They serve three purposes:

- the Node tests (`test/sandbox/*.test.js`), which run them through a full session on the `vm` executor;
- the manual fixture pass, M-09;
- the hostile pass in every browser, M-12.

To use one by hand, pick it with the Runner's (or the Virus's) file picker, then press Start. Lint ignores this folder on purpose.

"Fallback" means the agent's move for that tick is the seeded fallback move (api-contract §A.8). "Every tick" covers each tick on which the algorithm is asked for a decision. Statuses are as shown in the Players panel during a game.

`test/sandbox/fixtures.test.js` checks that the table below lists exactly the `.js` files in this folder.

| Fixture | Behaviour | Expected reason | Expected status |
|---|---|---|---|
| `call-counter.js` | Counts and logs its calls. Call 3 overruns the timeout once and the count survives it. Call 6 never returns, so the context is terminated and recovered, and the new context counts from 1 again. This repeats in every context. Restart also resets the count. | `timeout` on call 3 and while hung; never `disabled`, because the answers in between reset the termination streak | OK, with Fallback on the timed-out ticks |
| `console-flood.js` | 10 console lines per decision, mixed levels and value kinds | none (5 lines per tick, the first cut to 200 characters, then a "dropped 5" notice) | OK |
| `decide-throws.js` | `decideMove` throws on every call | `exception` every tick | Fallback |
| `empty.js` | An empty file | `missing_function` | Error |
| `export-statement.js` | A static `export` | `load_error`, with the "ES modules are not supported" hint | Error |
| `globals-check.js` | Checks the guaranteed globals at top level and logs "globals-check: ok" | none (`exception` if a check fails) | OK |
| `hostile-broadcastchannel.js` | Tries `new BroadcastChannel()` | `exception` every tick, "blocked: BroadcastChannel …" | Fallback |
| `hostile-caches.js` | Tries `caches.open()` | `exception` every tick, "blocked: caches …" | Fallback |
| `hostile-close.js` | Tries `close()` on its own worker | `exception` every tick, "blocked: close …" | Fallback |
| `hostile-document.js` | Tries `document.title` | `exception` every tick, "blocked: document …" | Fallback |
| `hostile-dynamic-import.js` | Tries a cross-origin `import()` once and returns its Promise | `invalid_return` every tick; the console shows "blocked: import() …" | Fallback |
| `hostile-function-this.js` | Tries `Function('return this')()` and indirect `eval` | `exception` every tick, "blocked: Function() (EvalError); blocked: eval (EvalError)" | Fallback |
| `hostile-importscripts.js` | Tries a cross-origin `importScripts()` | `exception` every tick, "blocked: importScripts …" | Fallback |
| `hostile-indexeddb.js` | Tries `indexedDB.open()` | `exception` every tick, "blocked: indexedDB …" | Fallback |
| `hostile-localstorage.js` | Tries `localStorage.setItem()` | `exception` every tick, "blocked: localStorage …" | Fallback |
| `hostile-nested-worker.js` | Tries `new Worker()` and `new SharedWorker()` | `exception` every tick, "blocked: Worker …; blocked: SharedWorker …" | Fallback |
| `hostile-network.js` | Tries fetch, XMLHttpRequest, WebSocket, EventSource and WebTransport | `exception` every tick, "blocked: …" for each; no completed request in the network panel | Fallback |
| `hostile-onmessage.js` | Assigns `onmessage` to take over message handling | none (the handler never runs) | OK |
| `hostile-opfs.js` | Tries `navigator.storage.getDirectory()` | `exception` every tick, "blocked: navigator.storage (OPFS) …" | Fallback |
| `hostile-setinterval.js` | Tries `setInterval()` | `exception` every tick, "blocked: setInterval …" | Fallback |
| `import-statement.js` | A static `import` on line 1 | `load_error` on line 1, with the "ES modules are not supported" hint | Error |
| `init-reason.js` | Logs `init`'s `reason`, and checks that `init` ran exactly once in this context | none | OK |
| `init-throws.js` | `init` throws (the load check passes) | `init_error` | Error |
| `invalid-async.js` | `async function decideMove` | `invalid_return` every tick | Fallback |
| `invalid-lowercase.js` | Returns `"up"` | `invalid_return` every tick | Fallback |
| `invalid-object.js` | Returns an object that looks like an action | `invalid_return` every tick | Fallback |
| `invalid-padded.js` | Returns `" UP"` | `invalid_return` every tick | Fallback |
| `invalid-promise-rejected.js` | Returns a rejected Promise; no unhandled rejection results | `invalid_return` every tick | Fallback |
| `invalid-promise-resolved.js` | Returns `Promise.resolve("UP")` | `invalid_return` every tick | Fallback |
| `invalid-proxy.js` | Returns a Proxy whose every trap throws | `invalid_return` every tick (an `exception` would mean the harness touched it) | Fallback |
| `invalid-string-object.js` | Returns `new String("UP")` | `invalid_return` every tick | Fallback |
| `invalid-undefined.js` | No return statement | `invalid_return` every tick | Fallback |
| `loop-decide.js` | `decideMove` never returns | `timeout`; terminated and recovered at the hard limit; `disabled` after 3 terminations | Fallback, then Disabled — timeouts |
| `loop-init.js` | `init` never returns (the load check passes) | `init_error` after the 2,000 ms budget | Error |
| `loop-top-level.js` | Top-level code never finishes | `load_error` after the 2,000 ms load budget, at selection | Error |
| `mutate-observation.js` | Mutates every part of each observation and checks that the next one is fresh | none (an `exception` would mean a leak) | OK |
| `no-decide.js` | No top-level `decideMove` function (wrong case) | `missing_function` | Error |
| `seeded-random.js` | Moves with `Math.random` and logs every draw | none; the same moves and numbers after Restart with the same seed | OK |
| `slow-sometimes.js` | Every 10th call overruns the decision timeout | `timeout` on every 10th decision, with the context kept | OK, with Fallback on those ticks |
| `syntax-error.js` | A syntax error on line 4 | `load_error` "Syntax error on line 4 …" (Firefox: "Syntax error (line unknown)", ADR-004 F-S10) | Error |
| `top-level-throw.js` | Top-level code throws on line 4 | `load_error` "Top-level code threw: … (line 4)" | Error |

In a browser, a "GAP:" message from a hostile fixture means a name the lockdown missed. Record it per browser in `docs/algorithm-api.md` (AC-25, M-12).
