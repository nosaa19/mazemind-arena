# Sandbox spike (OW-1): owner confirmations of CHECK rows

Date: 2026-11-22 · Run by: project owner · Page: `http://localhost:5173/spike/sandbox/` (`npm start`, dev CSP)

Raw result files: `spike/sandbox/sandbox-spike-{chrome-157-0-0-0,edge-158-0-0-0,firefox-160-0,safari-26-5}.json`.

## Result table after confirmation

| Check | Chrome 157 | Edge 158 | Firefox 160 | Safari 26.5 |
|---|---|---|---|---|
| S1 connect blocked by CSP | PASS | PASS | PASS (confirmed in console) | PASS (confirmed in console) |
| S2 cross-origin `import()` blocked | PASS | PASS | PASS | PASS (confirmed in console) |
| S3 cross-origin `importScripts` blocked | PASS | PASS | PASS | PASS (confirmed in console) |
| S4–S9, S11, S12 | PASS | PASS | PASS | PASS |
| S10 syntax error message and line | PASS | PASS | **FAIL** (empty message, no line) | PASS |

**ADR-004 outcome:** accepted with fallback **F-S10 (Firefox)**. A student syntax error that the browser reports without a line is shown as "Syntax error (line unknown)" and documented in `docs/algorithm-api.md`.

Why the CHECK rows happened: the spike page treats a CSP block as proven only when a `securitypolicyviolation` event arrives. Firefox doesn't fire that event for `EventSource` inside workers, and Safari doesn't fire it inside workers at all. Both browsers still block the requests and log the CSP refusal to the console, as shown below.

## Firefox 160 console (owner-supplied, verbatim)

```text
[vite] connecting... client:934:9
[vite] connected. client:1043:12
Content-Security-Policy: The page’s settings blocked the loading of a resource (connect-src) at https://example.com/?mazemind-spike=s1-fetch because it violates the following directive: “connect-src 'self' ws://localhost:5173 ws://127.0.0.1:5173” sandbox
Content-Security-Policy: The page’s settings blocked the loading of a resource (connect-src) at wss://example.com/?mazemind-spike=s1-websocket because it violates the following directive: “connect-src 'self' ws://localhost:5173 ws://127.0.0.1:5173” sandbox
Firefox can’t establish a connection to the server at https://example.com/?mazemind-spike=s1-eventsource. 75ad759f-1cdc-4ff3-9894-f367036563a1:83:16
Content-Security-Policy: The page’s settings blocked the loading of a resource (connect-src) at https://example.com/?mazemind-spike=s1-eventsource because it violates the following directive: “connect-src 'self' ws://localhost:5173 ws://127.0.0.1:5173” sandbox
Content-Security-Policy: The page’s settings blocked a script (script-src-elem) at https://example.com/mazemind-spike-s2.js from being executed because it violates the following directive: “script-src 'self'” sandbox
Content-Security-Policy: The page’s settings blocked a script (script-src-elem) at blob:http://localhost:5173/0f19a386-b1ee-4886-b352-191ee505a069 from being executed because it violates the following directive: “script-src 'self'” sandbox
Content-Security-Policy: The page’s settings blocked a script (script-src-elem) at https://example.com/mazemind-spike-s3.js from being executed because it violates the following directive: “script-src 'self'” sandbox
Content-Security-Policy: The page’s settings blocked a JavaScript eval (script-src) from being executed because it violates the following directive: “script-src 'self'” (Missing 'unsafe-eval') b66bac99-1644-451a-812e-1d996b78b4b7:534:42
Content-Security-Policy: The page’s settings blocked a JavaScript eval (script-src) from being executed because it violates the following directive: “script-src 'self'” (Missing 'unsafe-eval') b66bac99-1644-451a-812e-1d996b78b4b7:535:45
Content-Security-Policy: The page’s settings blocked a JavaScript eval (script-src) from being executed because it violates the following directive: “script-src 'self'” (Missing 'unsafe-eval') b66bac99-1644-451a-812e-1d996b78b4b7:536:38
Content-Security-Policy: The page’s settings blocked a JavaScript eval (script-src) from being executed because it violates the following directive: “script-src 'self'” (Missing 'unsafe-eval') b66bac99-1644-451a-812e-1d996b78b4b7:537:55
Content-Security-Policy: The page’s settings blocked a JavaScript eval (script-src) from being executed because it violates the following directive: “script-src 'self'” (Missing 'unsafe-eval') b66bac99-1644-451a-812e-1d996b78b4b7:539:32
```

## Safari 26.5 console (owner-supplied, verbatim)

```text
[Debug] [vite] connecting... (client, line 934)
[Debug] [vite] connected. (client, line 1043)
[Error] Refused to connect to https://example.com/?mazemind-spike=s1-fetch because it does not appear in the connect-src directive of the Content Security Policy.
[Error] Refused to connect to wss://example.com/?mazemind-spike=s1-websocket because it does not appear in the connect-src directive of the Content Security Policy.
[Error] Refused to connect to https://example.com/?mazemind-spike=s1-eventsource because it does not appear in the connect-src directive of the Content Security Policy.
[Error] Refused to load https://example.com/mazemind-spike-s2.js because it does not appear in the script-src directive of the Content Security Policy.
[Error] Refused to load blob:http://localhost:5173/10143440-6944-40ab-851c-8e7b92acdea8 because it does not appear in the script-src directive of the Content Security Policy.
[Error] Refused to load https://example.com/mazemind-spike-s3.js because it does not appear in the script-src directive of the Content Security Policy.
[Error] SyntaxError: Unexpected token ';' (c5c9694b-52ea-4f5e-9d22-cd2053cd2ad9, line 531)
[Error] SyntaxError: Unexpected token '{'. import call expects one or two arguments. (26137306-126e-414d-b0e8-fee0ab1dd247, line 529)
```

The last two Safari lines come from S10's deliberately broken student files (a syntax error, and a static `import`).
