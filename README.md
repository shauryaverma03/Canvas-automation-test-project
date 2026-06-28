# Q1 — Dynamic HTML5 Canvas State Drifts & Asynchronous Race Interceptions

**Stack:** Node.js · TypeScript · Playwright  
**Assignment:** Frugal Testing × BuildNexTech AI-Native Software Engineer Intern

---

## What This Demonstrates

Four "anti-AI" automation techniques that cannot be solved with static DOM locators:

| # | Specification | Implementation |
|---|---|---|
| 1 | WebSocket Fibonacci delay injection | `page.routeWebSocket()` intercepts every server→page message and sleeps `1000ms × fib(n)`, capped at 8000ms |
| 2 | Canvas pixel-color polling (no DOM, no static waits) | `page.evaluate()` injects a `requestAnimationFrame` loop that reads raw pixel data from `canvas.getContext('2d').getImageData()` |
| 3 | Race injection within 30–100ms of color change | Hover → drag 15px X → click fires immediately after the rAF poll resolves; wrapped in a circuit-breaker that re-reads canvas bounding rect on failure |
| 4 | Corrupted payload check | On message #3 the interceptor mutates `balance` to `"1e+7"` (string); the automation then scans canvas pixels for red error cells and logs whether the UI rejected or accepted the corruption |

---

## Project Structure

```
canvas-automation-challenge/
├── testbed/
│   ├── server.js            ← HTTP (port 3000) + WebSocket (port 3001) server
│   └── public/
│       └── index.html       ← Canvas page: 8×10 grid, cells start gray → turn active
├── src/
│   └── automation.ts        ← Playwright TypeScript test (all 4 specs)
├── playwright.config.ts
├── tsconfig.json
├── package.json
└── README.md
```

---

## Quick Start

### 1. Install dependencies

```bash
cd canvas-automation-challenge
npm install
npx playwright install chromium
```

### 2. Start the testbed (Terminal 1)

```bash
npm run testbed
```

Expected output:
```
╔══════════════════════════════════════════════════╗
║        CANVAS AUTOMATION TESTBED — READY         ║
╠══════════════════════════════════════════════════╣
║  HTTP  →  http://localhost:3000                  ║
║  WS    →  ws://localhost:3001                    ║
║  Grid  →  8 rows × 10 cols                       ║
║  Target cell: row=4, col=6                       ║
╚══════════════════════════════════════════════════╝
```

Open `http://localhost:3000` in a browser to see the canvas testbed live.

### 3. Run the automation (Terminal 2)

```bash
npm test
```

Or with the browser visible (recommended for screen recording):

```bash
npm run test:headed
```

---

## What You'll See in the Console

```
╔══════════════════════════════════════════════════════╗
║  CANVAS AUTOMATION START                             ║
╚══════════════════════════════════════════════════════╝
[WS-ROUTE      ] WebSocket connection intercepted → ws://localhost:3001
[WS-FIB        ] Msg  #1 intercepted │ Fib delay = 1000ms
[WS-FIB        ] Msg  #2 intercepted │ Fib delay = 1000ms
[CORRUPT       ] ⚡ Injecting MALFORMED payload on message #3
[CORRUPT       ] ⚡   balance = "1e+7"  (string, should be number)
[CORRUPT-CHK   ] ✓  PASS — UI correctly REJECTED corrupted payload
[PIXEL-POLL    ] Waiting for color transition (loading → active)…
[PIXEL-POLL    ] ✓ COLOR TRANSITION DETECTED!
[PIXEL-POLL    ]   Canvas coords : (389, 269)
[PIXEL-POLL    ]   New pixel RGB : rgb(99, 102, 241)
[RACE          ]   ① hover   → (viewport coords)
[RACE          ]   ② drag    → +15px on X-axis
[RACE          ]   ③ click   → (viewport coords)
[RACE          ] ✓  Chained action complete in 47ms
[SUMMARY       ] Corrupt payload check     : error_shown
```

---

## Canvas Color Reference

| State | Color | RGB |
|---|---|---|
| Loading (gray) | `#374151` | rgb(55, 65, 81) |
| Active (regular cells) | `#22c55e` | rgb(34, 197, 94) |
| **Target cell (active)** | `#6366f1` | rgb(99, 102, 241) |
| Error (corrupt rejected) | `#ef4444` | rgb(239, 68, 68) |

The automation detects the target cell at `row=4, col=6` transitioning from `#374151` → `#6366f1` using raw pixel sampling, with no reference to any DOM element or CSS class.

---

## Fibonacci Delay Schedule

| Message # | Fib number | Delay |
|---|---|---|
| 1 | 1 | 1000ms |
| 2 | 1 | 1000ms |
| 3 | 2 | 2000ms ← **corrupted** |
| 4 | 3 | 3000ms |
| 5 | 5 | 5000ms ← **target activates** |
| 6+ | 8+ | 8000ms (capped) |

Target cell activates at server tick 5 (t=500ms server-side). With the Fibonacci delay on message #5, the page sees the activation at approximately **t=5500ms**.
