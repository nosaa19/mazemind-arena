# MazeMind Arena algorithm API

**API version:** 2.0.0

This page is for students writing the algorithm that drives an agent in MazeMind Arena. There are two roles, and each is controlled by one JavaScript file:

- the **Runner**, which collects food;
- the **Virus**, which chases the Runner. A game has a team of up to four Viruses (four by default). **Every Virus runs its own copy of your `virus.js`**, and `state.selfIndex` tells each copy which Virus it is driving.

The Viruses are slower than the Runner (75% of its speed by default), and they leave their shared spawn one at a time. See "The Virus team".

A Game Master (GM) runs the match in the Control Center and can edit the maze, freeze agents or take manual control while it plays.

Two complete examples ship with the app and can be picked as built-in examples:

- `examples/runner.js`, a nearest-food seeker;
- `examples/virus.js`, a team chaser: each Virus takes a shortest path to the Runner that avoids its teammates, so the team spreads out.

## Practice only: isolation is best-effort

Your code runs in a browser Worker with a strict Content-Security-Policy. Before your code runs, the harness removes the capabilities listed under "What the sandbox blocks".

This isolation is **best-effort, for practice, and is not a security boundary**. It keeps honest mistakes from breaking a match. It is not built to stop a determined attacker. Official matches are meant to run on a future server, which may expose fewer globals than a browser does.

## Quick start

```js
// runner.js: step towards the first open direction, every tick.
function decideMove(state) {
  return state.availableMoves.length > 0 ? state.availableMoves[0] : "STAY";
}
```

Save this as `runner.js`, pick it with the Runner's file picker in the Players panel, and press Start.

Or start from a starter file: the Players panel's help line downloads a commented `runner.js` and `virus.js` that move at random (`examples/starter-runner.js` and `examples/starter-virus.js` in the repository). Edit `decideMove`, then load the file back with **Load .js…**.

## The file contract

| Rule | Details |
|---|---|
| One classic script per role | By convention `runner.js` and `virus.js`. Both roles follow the same contract and get the same observation; `state.role` tells you which one is deciding. Each Virus runs its own copy of `virus.js`, with its own top-level variables; `state.selfIndex` says which Virus it is. |
| Size | At most 262,144 bytes (256 KB). A larger file is refused before it is read. |
| No modules | No `import`, `export` or `require`. A static `import` or `export` is a syntax error in a classic script; the message adds the hint "ES modules are not supported". `require` is simply undefined. |
| `decideMove(state)` | Required, at the top level: a function declaration, or a top-level `const`, `let` or `var` bound to a function. |
| `init(state)` | Optional, at the top level, in the same forms. See below. |
| Top-level `return` | Allowed: it is not a syntax error, because your file runs as the body of a function. But it ends your top-level code there, *before* the step that picks up your top-level `decideMove` and `init`. The agent then uses the `decideMove` and `init` properties of the object you return. A bare `return;`, or a returned value without a `decideMove` function, gives `missing_function`. A `return` that does not run (for example inside an `if` that is false) changes nothing. |
| Read once | `decideMove` and `init` are picked up when your top-level code finishes. Assigning a new function to `decideMove` later has no effect. |
| Reserved names | `decideMove`, `init` and `Arena`. `Arena` is `undefined` (there is no helper library yet). Any platform global added later will be a configurable property. |

### Loading a file

When you pick a file, the app runs a throwaway **load check**. It evaluates your top-level code only and never calls `init` or `decideMove`. Its console output is discarded; the Event Log gets only the result: `loaded`, or the load error. While the check runs, the agent shows "Loading" and Start waits.

If the check fails, the agent shows Error for every game until you pick a file again. A check fails when:

- the file has a syntax error;
- top-level code throws;
- there is no `decideMove`;
- top-level code runs past the 2,000 ms load budget.

## init(state)

If you define `init`, it is called once **each time a context is created for a game**:

- at Start;
- at Restart;
- after picking the file again (at the next Start or Restart);
- when a context is replaced after a termination (see "Timing").

Its argument is the observation for the upcoming tick, plus one extra field, `reason`: `"start"` for Start and Restart, `"recovered"` for a replacement context. Its return value is ignored.

Your top-level code and `init` share one **load budget of 2,000 ms** (`state.limits.initTimeoutMs`). The first `decideMove` call happens only after `init` returns. If `init` throws or the budget runs out, the agent uses the fallback `init_error` for the rest of the game.

## Actions

`decideMove` must **synchronously return** exactly one of these five strings:

| Action | Effect |
|---|---|
| `"UP"` | `y − 1` |
| `"DOWN"` | `y + 1` |
| `"LEFT"` | `x − 1` |
| `"RIGHT"` | `x + 1` |
| `"STAY"` | no move |

Matching is exact and case-sensitive. Anything else is the fallback reason `invalid_return`, and the move is chosen for you that tick. That includes:

- `"up"` and `" UP"`;
- `undefined` (a missing `return`) and numbers;
- objects, `new String("UP")` and Proxies;
- Promises, resolved or rejected, and so `async` functions too.

A well-formed move into a Wall or off the grid is **not** a fallback. The agent stays where it is, an `invalid_move` event is logged, and your invalid-move count goes up. `availableMoves` lists the directions that are open.

## The observation

`decideMove(state)` receives a fresh copy of the observation each tick. It is plain JSON data, so `JSON.parse(JSON.stringify(state))` equals `state`. Changing it affects nothing outside your own code: not the game, not the other agent, and not the next tick's observation. The fields appear in this order:

| Field | Type | Meaning |
|---|---|---|
| `apiVersion` | string | `"2.0.0"` |
| `role` | `"runner"` or `"virus"` | The role that is deciding. |
| `tick` | integer ≥ 0 | Ticks completed before this decision. The first decision has `0`. |
| `maxTicks` | integer or `null` | The tick limit, or `null` when there is none. |
| `width` | integer | Map width; fixed for the game. |
| `height` | integer | Map height; fixed for the game. |
| `map` | `string[height][width]` | `map[y][x]` is `"WALL"`, `"PATH"`, `"FOOD"` or `"POWER"`. Terrain only; the agents are not drawn in it. |
| `self` | `{x, y}` | The deciding agent's position. |
| `selfIndex` | integer or `null` | For a Virus, its index in `viruses` (0 for Virus 1, 1 for Virus 2, …). `null` for the Runner. *(2.0.0)* |
| `runner` | `{x, y}` | The Runner's position. |
| `viruses` | `Array<{x, y, vulnerable, releaseInTicks, movesThisTick}>` | One entry per Virus, in index order. `vulnerable` is a boolean. `releaseInTicks` is how many ticks until that Virus may leave the spawn (0 once it has been released). `movesThisTick` is `false` when that Virus cannot move on this tick: it has not been released yet, or it is resting because of its speed. *(`releaseInTicks` and `movesThisTick`: 2.0.0)* |
| `spawns` | `{runner: {x, y}, viruses: Array<{x, y}>}` | The current spawn cells, one Virus entry per Virus. The Viruses share one spawn cell, so every Virus entry is the same. |
| `availableMoves` | `string[]` | The open directions for `self`, always in the order `UP`, `DOWN`, `LEFT`, `RIGHT`. A direction is blocked by a Wall or the grid edge, never by another agent. `STAY` is never listed and is always allowed. |
| `score` | integer | The Runner's score. |
| `remainingLives` | integer | The Runner's lives. |
| `foodRemaining` | integer | Food plus Power Pellet cells left. |
| `power` | `{enabled, vulnerableTicksRemaining}` | Whether power pellets are on, and how many ticks of vulnerability are left (0 when no Virus is vulnerable). |
| `speed` | `{runnerPercent, virusPercent, virusReleaseTicks}` | The share of ticks on which each role moves (the Runner always 100), and the ticks between one Virus leaving the spawn and the next. For example 100, 75 and 8. *(2.0.0)* |
| `limits` | `{decisionTimeoutMs, initTimeoutMs}` | For example 50 and 2,000. |
| `lastAction` | `{action, source}` or `null` | Your own resolved action on the previous tick, with its source (`"algorithm"`, `"fallback"`, `"manual"`, `"frozen"` or `"resting"`); `null` on tick 0. After a tick on which a Virus could not move, this is `STAY` from `"resting"`, not its last real move; keep that in a top-level variable if you need it. |
| `reason` | `"start"` or `"recovered"` | **Only** in the object passed to `init`. |

Example: the Runner's observation at tick 0 on a 7×5 map, with the default settings. All four Viruses are still on their spawn, and none moves on tick 0: at 75% speed, tick 0 is a resting tick.

```json
{
  "apiVersion": "2.0.0", "role": "runner", "tick": 0, "maxTicks": 3000, "width": 7, "height": 5,
  "map": [
    ["WALL","WALL","WALL","WALL","WALL","WALL","WALL"],
    ["WALL","FOOD","FOOD","POWER","FOOD","FOOD","WALL"],
    ["WALL","PATH","WALL","WALL","WALL","PATH","WALL"],
    ["WALL","FOOD","FOOD","PATH","FOOD","FOOD","WALL"],
    ["WALL","WALL","WALL","WALL","WALL","WALL","WALL"]
  ],
  "self": {"x": 1, "y": 1}, "selfIndex": null, "runner": {"x": 1, "y": 1},
  "viruses": [
    {"x": 5, "y": 3, "vulnerable": false, "releaseInTicks": 0, "movesThisTick": false},
    {"x": 5, "y": 3, "vulnerable": false, "releaseInTicks": 8, "movesThisTick": false},
    {"x": 5, "y": 3, "vulnerable": false, "releaseInTicks": 16, "movesThisTick": false},
    {"x": 5, "y": 3, "vulnerable": false, "releaseInTicks": 24, "movesThisTick": false}
  ],
  "spawns": {"runner": {"x": 1, "y": 1}, "viruses": [{"x": 5, "y": 3}, {"x": 5, "y": 3}, {"x": 5, "y": 3}, {"x": 5, "y": 3}]},
  "availableMoves": ["DOWN", "RIGHT"],
  "score": 0, "remainingLives": 3, "foodRemaining": 9,
  "power": {"enabled": true, "vulnerableTicksRemaining": 0},
  "speed": {"runnerPercent": 100, "virusPercent": 75, "virusReleaseTicks": 8},
  "limits": {"decisionTimeoutMs": 50, "initTimeoutMs": 2000},
  "lastAction": null
}
```

## Coordinates

`x` is the column and `y` is the row, both counted from 0 at the top-left corner. `x` grows to the right and `y` grows downwards, so `"UP"` decreases `y`. Read a cell as `state.map[y][x]`. There is no wrap-around at the edges.

## How a tick is resolved

The game advances in ticks, 8 per second at 1× speed. Every agent decides on the same observation of the same moment, and all moves happen at the same time. **Boundary N** comes after N completed ticks; steps 1 and 2 happen there. For each tick:

1. **GM interventions** queued since the last boundary are applied in the order they were issued: maze edits, spawn moves, teleports, freezes and manual control. Each one is checked against the state at that moment.
2. **Observations** are built from the resulting state.
3. **Actions are gathered.** A frozen agent does `STAY` (source `frozen`). A Virus that cannot move on this tick (not released yet, or resting for its speed) does `STAY` (source `resting`), and **its `decideMove` is not called**. An agent under GM manual control does the GM's direction (source `manual`). Otherwise the action comes from your algorithm (source `algorithm`) or the fallback (source `fallback`).
4. **Every agent moves at the same time.** A blocked move leaves the agent in place. Viruses never block each other: several Viruses can share a cell.
5. **Captures are checked**, and only here. A Virus and the Runner meet when they end on the same cell, or when they swapped cells.
   - If any Virus that meets the Runner is not vulnerable, the Runner is captured: it loses a life, every agent returns to its spawn, any vulnerability ends, and the Viruses are released one at a time again.
   - Otherwise every Virus that meets the Runner is vulnerable, and each of them is captured: the Runner scores the capture points for each, only those Viruses return to the spawn, and they stop being vulnerable.
6. **Food is collected.** If the Runner was not captured, it eats the Food or Power Pellet on its cell.
7. **The power timer** counts down; then a pellet eaten this tick starts it again (see "Power pellets").
8. **The tick counter** goes up by one.
9. **End conditions** are checked in this order:
   - the Runner has no lives left (`runner_out_of_lives`);
   - the last food was eaten (`all_food_collected`);
   - the tick limit was reached (`time_limit`).
   The GM can also stop the game (`stopped_by_gm`). Erasing the last food with the editor does not end the game.

Some consequences of these rules:

- Moves are simultaneous, so walking into a Virus's old cell while it walks into yours is a swap, and counts as a capture.
- A frozen agent can still capture and be captured. So can a Virus that is resting or waiting to be released.

### The Virus team

- **How many:** the GM sets the number of Viruses, from 1 to 4 (4 by default). They are numbered from Virus 1 (`selfIndex` 0).
- **One program, one copy each:** every Virus runs its own copy of the Virus file, with its own top-level variables, its own `init`, its own time budget and its own random stream. The copies run in parallel and cannot talk to each other; to work as a team, give each Virus a different job based on `state.selfIndex`.
- **Release:** all Viruses start on the map's one Virus spawn. Virus 1 may move at once; each next Virus waits `speed.virusReleaseTicks` more ticks (8 by default, one second at 1×). After the Runner is captured, the release starts again from the next tick. `viruses[i].releaseInTicks` counts down to 0.
- **Speed:** a Virus moves on `speed.virusPercent` of the ticks (75 by default); the Runner moves on every tick. The moves are spread evenly: tick `t` is a moving tick when `floor((t + 1) × p / 100) > floor(t × p / 100)`. At 75 the Viruses rest on ticks 0, 4, 8, … and move on the other three of every four. All Viruses rest on the same ticks.
- **Resting ticks:** on a tick when a Virus cannot move, its `decideMove` is not called, so it also does not see that tick's observation. The Runner can see which Viruses will move this tick in `viruses[i].movesThisTick`.
- **GM controls** (teleport, freeze, manual control) act on one Virus at a time. Only one agent is under manual control at a time. A Virus under manual control still moves only on its moving ticks. A steered agent remembers the GM's last direction: it keeps going and turns at the first opening.

### When an agent is moved for you

An agent is moved to the **nearest free cell** in two cases:

- the GM draws a Wall onto its cell;
- it must return to a spawn that the other agent occupies.

"Nearest free cell" means:

- the non-Wall cell with the smallest Manhattan distance, skipping the cells of the agents it may not share a cell with (the Runner skips every Virus; a Virus skips the Runner);
- ties go to the lowest `y`, then the lowest `x`;
- the Runner is placed first, then the Viruses in index order.

The distance **ignores walls**, so an agent can land in a sealed pocket that it cannot leave. This is allowed. If there is no free cell at all, the edit to that agent's cell is rejected.

## Power pellets

Power pellets are **on by default** (since 2.0.0); the GM can turn them off in Settings.

- **Off:** a Power Pellet is ordinary Food and scores the food points.
- **On:** eating a pellet scores the pellet points and makes **every** Virus vulnerable for the configured number of ticks (40 by default). Eating another pellet resets the timer to the full duration and makes every Virus vulnerable again.
- **Catching a vulnerable Virus** scores the capture points and costs the Runner no life. Only that Virus returns to the spawn, and it is no longer vulnerable; the others stay vulnerable until the timer runs out. Once no Virus is vulnerable, the power ends.
- **Being caught by a Virus that is not vulnerable** (for example one that was caught and came back) costs the Runner a life as usual, and ends the power for every Virus.
- **A pellet eaten in the same tick as a capture** makes every Virus vulnerable again at once.

## Action sources and fallback reasons

Every resolved action has exactly one source: `algorithm`, `fallback`, `manual`, `frozen` or `resting` (a Virus that cannot move this tick; *2.0.0*). Only `algorithm` actions count towards your metrics (decisions, decision time and invalid moves). GM manual moves are counted separately. Frozen and resting ticks count nowhere. The Virus metrics in the Players panel add up all the Viruses, since they all run your one file.

When your algorithm cannot provide a move, the **fallback** chooses one: a seeded random choice among `availableMoves` (`STAY` if none is open). It is recorded with one of these reasons. The list is complete.

| Reason | When | Status shown | Logged |
|---|---|---|---|
| `none` | No algorithm is selected ("Random (default)") | Random (default) | never |
| `missing_function` | Empty file, or no top-level `decideMove` function | Error | once, at onset |
| `load_error` | Over 256 KB, a syntax error, a top-level throw, or top-level code past the load budget | Error | once, at onset |
| `init_error` | `init` threw or ran past the load budget (for the rest of the game) | Error | once, at onset |
| `invalid_return` | `decideMove` returned something other than one of the five actions | Fallback | every time |
| `exception` | `decideMove` threw, including by calling a removed or blocked capability | Fallback | every time |
| `crashed` | The context died unexpectedly; a fresh one is created for the next tick. If that fails, it applies for the rest of the game. | Fallback; Error once final | every time; once more when final |
| `timeout` | The decision was not on time, or the context was still busy or starting | Fallback | every time |
| `disabled` | 3 consecutive terminations (for the rest of the game) | Disabled — timeouts | once, at onset |
| `sandbox_unavailable` | No isolated context could be created | Sandbox unavailable | once, at onset |

Exceptions and invalid returns never disable an agent.

## Timing: timeouts, termination and recovery

| Rule | Value |
|---|---|
| Decision timeout `T` | 50 ms by default; the GM can set 10 to 1,000 ms. It is `state.limits.decisionTimeoutMs`. |
| How it is measured | Inside the sandbox, around your `decideMove` call only, with a timer captured before your code loads. |
| On time | The measured time is at most `T`, **and** the reply reaches the host within `T + 25 ms` of the request (the 25 ms reply allowance). |
| Host stalls | If the host's own timer fires more than 20 ms late (a busy page or a background tab), only your measured time counts, and a `host_stall` event is logged. A stall is never charged to you. |
| Late | The tick uses the fallback `timeout`. The late reply is thrown away when it arrives. Your context is **kept**, with its top-level variables. |
| Busy | While your code is still working on an earlier request, no new request is sent; each such tick is `timeout` at once. |
| Hard limit | A request still unanswered after max(1,000 ms, 10 × `T`) of wall-clock time, including time spent Paused, gets its context **terminated**. Its state is lost and a `terminated` event is logged. |
| Recovery | At the next tick boundary a fresh context is created, seeded anew (see "Randomness"). `init` is called with `reason: "recovered"`, and a `recovered` event is logged once it has booted. Ticks are `timeout` until then. |
| Disabling | After **3 consecutive terminations** the agent is disabled for the rest of the game: fallback `disabled`, status "Disabled — timeouts". Only ticks where your algorithm was called count towards the streak. Any answer that is not a timeout resets it. Frozen and manual ticks leave it unchanged. Restart, or picking the file again, re-enables the agent. |
| Memory | There is **no memory limit**. A context that the browser kills (for example for using too much memory) counts as `crashed`. |

## Top-level variables

Your file's **top-level variables** keep their values between calls for the whole game, including across ticks that time out. Use them for anything you want to remember: a plan, a visit count, the previous positions. Each Virus has its own copy of them: Virus 2 never sees what Virus 1 stored.

They reset whenever a new context is created:

- on Start and Restart;
- after picking the file again;
- when a context is terminated and recovered.

```js
let calls = 0;            // a top-level variable
function decideMove(state) {
  calls += 1;             // 1, 2, 3, … for the whole game
  return "STAY";
}
```

## Randomness

`Math.random()`, `crypto.getRandomValues()` and `crypto.randomUUID()` are seeded. With the same game seed, your algorithm makes the same moves after Restart, as long as no decision times out in either run (a timed-out tick uses the fallback, which changes the game).

- **The generator** is `mulberry32-ctr/fmix32@1`: counter-indexed mulberry32 over keys mixed with the murmur3 `fmix32` finalizer. It is part of rules version 2.0.0. It uses only 32-bit integer operations, and turns a uint32 into [0, 1) by dividing by 2^32.
- **One stream per context:** `runner.student` for the Runner; `virus.student` for Virus 1, and `virus2.student`, `virus3.student` and `virus4.student` for the others. It is seeded from three things:
  - the game seed;
  - your agent (the Runner, or which Virus);
  - the number of contexts already created for that agent in this game.

  The first context of a game is number 0, a recovered context is number 1, then 2, and so on.
- **Draws** are taken in the order your code makes them, starting with your top-level code:
  - `Math.random()` takes one 32-bit value `u` and returns `u / 4294967296`.
  - `crypto.getRandomValues(array)` accepts integer typed arrays only: `Int8Array`, `Uint8Array`, `Uint8ClampedArray`, `Int16Array`, `Uint16Array`, `Int32Array`, `Uint32Array`, `BigInt64Array` and `BigUint64Array`. Anything else throws a `TypeError`.
    - It throws an Error named `QuotaExceededError` above 65,536 bytes.
    - It fills the array in index order. 8-, 16- and 32-bit elements take one value each, keeping its low bits.
    - 64-bit elements take two values, high word first.
    - It returns the same array.
  - `crypto.randomUUID()` takes four values and returns a version-4 UUID in lowercase hex.
- **The only members of `crypto`** are `getRandomValues` and `randomUUID`. There is no `crypto.subtle`.
- **Before your code is handed over**, these three functions are placeholders that throw "… is not available until the agent has booted". In a normal file you never see this, because your top-level code runs after the seeded versions are installed.

The fallback has its own streams (`runner.fallback`, `virus.fallback` for Virus 1, then `virus2.fallback`, `virus3.fallback` and `virus4.fallback`). Each fallback value depends only on the seed, the agent and the tick, so your own draws never shift the fallback's.

## Time and performance.now()

`Date` and `performance` are the browser's own and are **not deterministic**. You can use them for a time budget (for example "search until 30 ms have passed"), but the results then depend on the machine.

The resolution of `performance.now()` inside the sandbox depends on the browser. It was measured in the spike:

- about 0.1 ms in Chrome and Edge;
- 1 ms in Firefox and Safari.

It can be 1 ms or coarser outside Chrome. Your decision times in the Players panel are measured with the same timer, so in those browsers they are rounded to whole milliseconds.

## Console output

`console.log`, `console.info`, `console.warn`, `console.error` and `console.debug` lines are sent to the Event Log as they are produced, so output from a decision that later times out is still shown.

- **Limits:** 5 lines per agent per tick, and 200 characters per line. Each Virus is an agent of its own, and its lines are labelled with its number in the Event Log. A cut line is marked as truncated, and the number of dropped lines is reported once per tick.
- **Formatting:** arguments are joined with spaces.
  - Strings are shown as they are.
  - Other primitives use `String(value)`.
  - Functions show as `[Function name]`.
  - Objects use `JSON.stringify`, and fall back to `[object Object]` (for example for a cycle).
- **Top-level output** from your file appears once per game context. Output from the load check at file-pick time is not shown.

## Globals

| Kind | Names |
|---|---|
| **Guaranteed** | The ECMAScript built-ins (`Math`, `JSON`, `Array`, `Map`, `Set`, `Promise` and so on); `console`; the seeded `Math.random`; the seeded `crypto.getRandomValues` and `crypto.randomUUID`; `Date` and `performance` (native, not deterministic). |
| **Removed before your code runs** | `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval`, `queueMicrotask`, `MessageChannel`, `MessagePort` |
| **Not guaranteed** | Everything else the browser happens to expose. It may be missing on the future server, so do not rely on it. |

## What the sandbox blocks

These names are deleted from the global scope and from every object on its prototype chain before your code runs:

`postMessage`, `close`, `importScripts`, `fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `EventSource`, `WebTransport`, `Worker`, `SharedWorker`, `BroadcastChannel`, `indexedDB`, `caches`, `navigator` (and so `navigator.storage` and the origin private file system), `requestAnimationFrame`, `cancelAnimationFrame`, `onmessage`, `onmessageerror`.

Calling one of them throws, usually a `ReferenceError`, so that tick is `exception`. Assigning `onmessage` only creates a plain variable; it never receives messages. On top of the deletions, the page's Content-Security-Policy covers the Worker:

- `eval` and `Function(...)` throw an `EvalError`;
- scripts and connections to other origins are refused, so `import("https://…")` rejects and a request never leaves the browser;
- `document` and `localStorage` do not exist in a Worker at all.

Other things worth knowing:

- **`addEventListener` stays available.** You can add your own `message` listener and read the messages the host sends your agent, which are your own observations. You cannot reply, because `postMessage` is gone. Only `decideMove`'s return value counts.
- **Text that escapes the factory.** Your file runs inside a function, so text such as `}, …, function () {` closes that function early. Code written that way still runs only after the lockdown, and it can only break your own agent's context. A `throw` from such code is reported as "Syntax error on line N: Uncaught …", because the browser reports it the way it reports a broken script.
- **Unhandled promise rejections** inside the sandbox are contained, and do not show up on the page.

## Known per-browser gaps

These were found by the sandbox spike in Chrome 157, Edge 158, Firefox 160 and Safari 26.5 (all on macOS), first in November 2026 and again with the current harness in December 2026. Every blocked name above was unreachable in all four browsers. The re-run also confirmed that the browser's own `crypto` can no longer be reached around the seeded one. What differs:

| Browser | Gap | What you see |
|---|---|---|
| Firefox | A syntax error in your file, including a static `import` or `export`, is reported without a message or a line number. | "Syntax error (line unknown)". The "ES modules are not supported" hint is still added when your file contains `import` or `export`. Open the file in an editor, or load it in another browser, to find the line. |
| All | A Worker script that fails to load at all also arrives with no message and no line, so it looks the same as the Firefox case above. With this app's policy (`worker-src 'self' blob:`) that only happens on a misconfigured server. | "Syntax error (line unknown)" |
| Firefox, Safari | Firefox does not raise a CSP violation event for `EventSource` inside a Worker, and Safari raises none inside Workers. The requests are still refused, as the browser console shows. | Nothing (this only affects how the spike gathers evidence). |
| Firefox, Safari | `performance.now()` resolution is 1 ms (see above). | Decision times in whole milliseconds. |

## Limits and roadmap

- There is one Runner and a team of **one to four Viruses** that share one spawn cell. Separate spawn cells per Virus would need a new map format. Multiple Runners would be a new major version of the API.
- Line numbers in error messages are your file's own line numbers. An error the browser reports after the end of your file, typically a missing `}`, is shown on your last line.
- The future server may expose fewer globals than a browser. Use only the guaranteed ones.

## Error messages

| Situation | Message |
|---|---|
| Syntax error | `Syntax error on line N: …` with the browser's own text; `Syntax error (line unknown)` in Firefox |
| `import` or `export` | The syntax error message, then `. ES modules are not supported: remove import and export statements and define decideMove at the top level.` |
| Top-level throw | `Top-level code threw: Error: … (line N)` |
| Top-level code too slow | `Top-level code ran past the 2,000 ms load budget.` |
| `init` too slow | `Top-level code and init ran past the 2,000 ms load budget.` |
| `init` throws | `init threw: Error: … (line N)` |
| No `decideMove` | `No top-level decideMove function was found. Define function decideMove(state) at the top level of the file.` |
| `decideMove` throws | `decideMove threw: TypeError: …` |
| Invalid return | `decideMove returned …; expected one of "UP", "DOWN", "LEFT", "RIGHT", "STAY"`, where … says what came back, for example `the string "up", which is not an action (actions are case-sensitive)` or `a Promise (decideMove must return synchronously; async functions are not supported)` |

Messages are cut to 500 characters.

## Versioning

The API follows semantic versioning. The version above is also in every observation as `apiVersion`.

- **Major:** removing or renaming a field, or changing what a rule means: the tick resolution, timing or the random generator.
- **Minor:** adding a field, a fallback reason or an optional global.
- **Patch:** documentation only.

## Changelog

- 2.0.0 — the Virus team (rules 2.0.0): up to four Viruses, slower than the Runner and released one at a time, each running its own copy of the Virus file. Power pellets are on by default. New fields `selfIndex`, `viruses[i].releaseInTicks`, `viruses[i].movesThisTick` and `speed`; new action source `resting`. This is a major version because a file written for 1.0.0 still loads, but may play wrongly. Check it for these:
  - **A Virus reading itself as `state.viruses[0]`.** That is now Virus 1, whichever Virus is deciding. Use `state.viruses[state.selfIndex]`, above all for `vulnerable`: otherwise Viruses 2 to 4 follow Virus 1's flag, and can chase the Runner when they should run away.
  - **A Runner that looks at `state.viruses[0]` only.** Loop over `state.viruses`: every Virus can catch you.
  - **Counting ticks by counting calls.** `decideMove` is not called on a Virus's resting ticks. Use `state.tick`.
  - **Keeping a direction with `state.lastAction`.** After a resting tick it is `STAY` from `"resting"`. Store your last move in a top-level variable instead.
- 1.0.0 — initial version
