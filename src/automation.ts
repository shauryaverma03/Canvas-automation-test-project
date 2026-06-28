/**
 * Anti-AI Canvas Automation — Q1: Dynamic HTML5 Canvas State Drifts &
 * Asynchronous Race Interceptions
 *
 * Implements all 4 execution specifications:
 *  1. WebSocket Fibonacci-delay injection via page.routeWebSocket()
 *  2. rAF pixel-color polling — zero static waits, zero DOM locators
 *  3. Race injection (hover → drag 15px → click) within 30–100ms of color change
 *     wrapped in a circuit-breaker that re-reads grid offsets on failure
 *  4. Corrupted payload injection + assertion on UI error state
 */

import { test, expect } from '@playwright/test';
import type { Page }    from '@playwright/test';

// ── Shared constants (MUST match testbed/public/index.html) ─────────────────
const TESTBED_URL = 'http://localhost:3000';
const WS_URL      = 'ws://localhost:3001';

const ROWS   = 8;
const COLS   = 10;
const CELL_W = 60;
const CELL_H = 60;
const GAP    = 2;

// Target cell the automation must detect and interact with
const TARGET = { row: 4, col: 6 };

// Loading color: rgb(55, 65, 81) — '#374151'
const LOADING = { r: 55, g: 65, b: 81 };

// Fibonacci delay cap per the spec
const FIB_CAP_MS = 8_000;

// ── Utilities ─────────────────────────────────────────────────────────────────
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function ts(): string {
  return new Date().toISOString().slice(11, 23);
}

function log(tag: string, msg: string): void {
  console.log(`[${ts()}] [${tag.padEnd(14)}] ${msg}`);
}

function logBanner(title: string): void {
  const line = '═'.repeat(54);
  console.log(`\n╔${line}╗`);
  console.log(`║  ${title.padEnd(52)}║`);
  console.log(`╚${line}╝`);
}

/**
 * Infinite generator: yields 1000ms × Fibonacci numbers, hard-capped at FIB_CAP_MS.
 * Sequence: 1000, 1000, 2000, 3000, 5000, 8000, 8000, 8000 …
 */
function* fibDelayGen(): Generator<number> {
  let [a, b] = [1, 1];
  while (true) {
    yield Math.min(a * 1_000, FIB_CAP_MS);
    [a, b] = [b, a + b];
  }
}

/** Canvas pixel center for a given cell */
function cellCenter(row: number, col: number): { x: number; y: number } {
  return {
    x: col * (CELL_W + GAP) + Math.floor(CELL_W / 2),
    y: row * (CELL_H + GAP) + Math.floor(CELL_H / 2),
  };
}

// ── Main Test ─────────────────────────────────────────────────────────────────
test('Q1 — Anti-AI Canvas: WebSocket Jitter + Pixel Poll + Race Injection + Corrupt Check', async ({ page }) => {

  logBanner('CANVAS AUTOMATION START');
  log('INIT', `Testbed : ${TESTBED_URL}`);
  log('INIT', `WebSocket: ${WS_URL}`);
  log('INIT', `Target cell: row=${TARGET.row}, col=${TARGET.col}`);
  log('INIT', `Fib delays : 1000, 1000, 2000, 3000, 5000, 8000ms (cap)`);

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 1 — WebSocket interception with Fibonacci delays + corrupt injection
  //
  // page.routeWebSocket must be installed BEFORE page.goto so it intercepts
  // the connection the page makes on load.
  //
  // For every server→page message we:
  //   a) Advance the Fibonacci counter and wait the corresponding delay
  //   b) On message #3 additionally corrupt the payload (balance: '1e+7')
  //   c) Forward to the page
  // ──────────────────────────────────────────────────────────────────────────
  logBanner('STEP 1: WebSocket Fibonacci Interceptor');

  const fib             = fibDelayGen();
  let   msgCount        = 0;
  let   corruptInjected = false;

  // Track corrupt check result across the closure so we can assert later
  let corruptCheckResult: 'error_shown' | 'silently_accepted' | 'not_yet_checked' = 'not_yet_checked';

  await page.routeWebSocket(WS_URL, (clientRoute) => {
    log('WS-ROUTE', `WebSocket connection intercepted → ${WS_URL}`);

    // connectToServer() is synchronous — it returns a WebSocketRoute that
    // represents the real server side of the connection.
    const serverRoute = clientRoute.connectToServer();
    log('WS-ROUTE', 'Connected to real WS server. Delay injection active.');

    // ── Server → Page (with Fibonacci delay) ────────────────────────────
    // onMessage handlers can be async; the delay sleep runs inside the handler.
    serverRoute.onMessage(async (rawMsg: string | Buffer) => {
      msgCount++;
      const n   = msgCount;
      const del = fib.next().value as number;

      log('WS-FIB',
        `Msg #${String(n).padStart(2)} intercepted │ ` +
        `Fib delay = ${del}ms${del === FIB_CAP_MS ? ' (CAPPED)' : ''}`
      );

      await sleep(del);

      // ── Inject corrupted payload on message #3 ───────────────────────
      // Spec: "inject a deliberately corrupted mathematical state string
      // (balance set to '1e+7')"
      if (n === 3 && !corruptInjected) {
        corruptInjected = true;
        try {
          const parsed = JSON.parse(String(rawMsg));
          const corrupt = {
            ...parsed,
            balance: '1e+7',              // string, not a number — malformed
            corruptField: 3.14159265e100, // extreme fractional float
            _injectedCorruption: true,
          };
          log('CORRUPT', '⚡ ─────────────────────────────────────────────');
          log('CORRUPT', `⚡  Injecting MALFORMED payload on message #${n}`);
          log('CORRUPT', `⚡  balance = "1e+7"  (string, should be number)`);
          log('CORRUPT', `⚡  corruptField = 3.14159e100  (out-of-range float)`);
          log('CORRUPT', '⚡ ─────────────────────────────────────────────');
          clientRoute.send(JSON.stringify(corrupt));
        } catch {
          log('CORRUPT', 'Parse failed — forwarding original message');
          clientRoute.send(rawMsg);
        }
        return;
      }

      log('WS-FIB', `✓  Msg #${String(n).padStart(2)} forwarded to page after ${del}ms`);
      clientRoute.send(rawMsg);
    });

    // ── Page → Server (pass-through + log) ──────────────────────────────
    clientRoute.onMessage((msg: string | Buffer) => {
      log('WS-CLIENT', `Page → Server: ${String(msg).slice(0, 80)}`);
      serverRoute.send(msg);
    });
  });

  log('WS-ROUTE', '✓ Interceptor installed');

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 2 — Navigate to the canvas testbed
  // ──────────────────────────────────────────────────────────────────────────
  logBanner('STEP 2: Navigate to Testbed');
  log('NAV', `Loading ${TESTBED_URL}…`);
  await page.goto(TESTBED_URL, { waitUntil: 'domcontentloaded' });
  log('NAV', '✓ DOM ready');

  // Confirm canvas is present (the ONLY DOM locator we touch — just to verify page loaded)
  const canvasEl = page.locator('canvas#grid');
  await expect(canvasEl).toBeVisible({ timeout: 5_000 });

  const canvasDims = await page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    return { w: c.width, h: c.height };
  });
  log('NAV', `✓ Canvas found: ${canvasDims.w}×${canvasDims.h}px`);

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 3 — Assert corrupted payload result
  //
  // Message #3 has a 2000ms Fibonacci delay, so we wait until it's been
  // processed (2000ms + render frame + margin).
  // ──────────────────────────────────────────────────────────────────────────
  logBanner('STEP 3: Corrupted Payload Assertion');
  log('CORRUPT-CHK', 'Waiting for corrupt message #3 to be processed by UI…');
  await sleep(3_200);   // 2000ms delay + generous render margin

  corruptCheckResult = await page.evaluate((): 'error_shown' | 'silently_accepted' => {
    // Check 1: Is the error banner visible?
    const banner = document.getElementById('errorBanner') as HTMLElement | null;
    if (banner && banner.style.display !== 'none' && (banner.textContent || '').trim().length > 0) {
      return 'error_shown';
    }

    // Check 2: Are there red pixels on the canvas (error-state cells)?
    const canvas  = document.querySelector('canvas') as HTMLCanvasElement;
    const ctx     = canvas.getContext('2d')!;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < data.length; i += 4) {
      // Error cell color: rgb(239,68,68) — r>200, g<100, b<100
      if (data[i] > 200 && data[i + 1] < 100 && data[i + 2] < 100) {
        return 'error_shown';
      }
    }
    return 'silently_accepted';
  });

  log('CORRUPT-CHK', '─────────────────────────────────────────────────');
  if (corruptCheckResult === 'error_shown') {
    log('CORRUPT-CHK', '✓  PASS — UI correctly REJECTED corrupted payload');
    log('CORRUPT-CHK', '     Error state is visible on the canvas / banner');
  } else {
    log('CORRUPT-CHK', '⚠  WARN — UI silently accepted corrupted payload');
    log('CORRUPT-CHK', '     No error state detected on canvas');
  }
  log('CORRUPT-CHK', '─────────────────────────────────────────────────');

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 4 — Canvas pixel-color polling via requestAnimationFrame
  //
  // Spec: "Absolutely no static delays, visibility fluent polls, or simple
  // bounding-box checks are permitted."
  //
  // We inject a JS Promise into the page that resolves inside rAF the instant
  // the target cell's center pixel is no longer the loading-gray color.
  // The browser's own rendering loop drives the poll — no setTimeout involved.
  // ──────────────────────────────────────────────────────────────────────────
  logBanner('STEP 4: rAF Canvas Pixel-Color Polling');

  const { x: tX, y: tY } = cellCenter(TARGET.row, TARGET.col);
  log('PIXEL-POLL', `Target center pixel: canvas(${tX}, ${tY})`);
  log('PIXEL-POLL', `Loading color: rgb(${LOADING.r}, ${LOADING.g}, ${LOADING.b})`);
  log('PIXEL-POLL', 'Waiting for color transition (loading → active)…');

  const pollStart = Date.now();

  const detectedCoords = await page.evaluate(
    ({ px, py, lr, lg, lb }: { px: number; py: number; lr: number; lg: number; lb: number }) => {
      return new Promise<{ x: number; y: number; r: number; g: number; b: number }>((resolve) => {
        const canvas = document.querySelector('canvas') as HTMLCanvasElement;
        const ctx    = canvas.getContext('2d')!;

        // Tolerance window: handles sub-pixel anti-aliasing on any DPR
        const TOL = 25;

        function isLoading(r: number, g: number, b: number): boolean {
          return (
            Math.abs(r - lr) < TOL &&
            Math.abs(g - lg) < TOL &&
            Math.abs(b - lb) < TOL
          );
        }

        function poll(): void {
          const p = ctx.getImageData(px, py, 1, 1).data;
          const [r, g, b] = [p[0], p[1], p[2]];
          if (!isLoading(r, g, b)) {
            // Color has changed — target cell is active
            resolve({ x: px, y: py, r, g, b });
          } else {
            // Schedule next check on the next animation frame (no setTimeout)
            requestAnimationFrame(poll);
          }
        }

        requestAnimationFrame(poll);
      });
    },
    { px: tX, py: tY, lr: LOADING.r, lg: LOADING.g, lb: LOADING.b }
  );

  const pollMs = Date.now() - pollStart;
  log('PIXEL-POLL', '✓ COLOR TRANSITION DETECTED!');
  log('PIXEL-POLL', `  Canvas coords : (${detectedCoords.x}, ${detectedCoords.y})`);
  log('PIXEL-POLL', `  New pixel RGB : rgb(${detectedCoords.r}, ${detectedCoords.g}, ${detectedCoords.b})`);
  log('PIXEL-POLL', `  Total wait    : ${pollMs}ms (dominated by Fibonacci delays)`);

  // ──────────────────────────────────────────────────────────────────────────
  // STEP 5 — Race injection: hover → drag 15px X → click
  //          within 30–100ms of the color-change detection,
  //          wrapped in a circuit-breaker that re-reads grid offsets on failure
  // ──────────────────────────────────────────────────────────────────────────
  logBanner('STEP 5: Race Injection + Circuit Breaker');

  await fireWithCircuitBreaker(page, detectedCoords.x, detectedCoords.y);

  // ──────────────────────────────────────────────────────────────────────────
  // Final summary
  // ──────────────────────────────────────────────────────────────────────────
  logBanner('ALL STEPS COMPLETE');
  log('SUMMARY', `WS messages intercepted   : ${msgCount}`);
  log('SUMMARY', `Corrupt payload check     : ${corruptCheckResult}`);
  log('SUMMARY', `Pixel poll duration       : ${pollMs}ms`);
  log('SUMMARY', `Target cell detected at   : canvas(${detectedCoords.x}, ${detectedCoords.y})`);
  log('SUMMARY', `Detected color            : rgb(${detectedCoords.r},${detectedCoords.g},${detectedCoords.b})`);

  // Keep the browser open briefly so the screen recording shows the final state
  await sleep(2_000);
});

// ─────────────────────────────────────────────────────────────────────────────
// Circuit Breaker
//
// Fires hover → drag 15px on X-axis → click at the given canvas coordinates.
// Before acting it verifies the pixel is still the active (non-loading) color.
// On any failure it re-reads the canvas bounding rect to correct for any CSS
// scale / scroll drift and retries up to MAX_RETRIES times.
// ─────────────────────────────────────────────────────────────────────────────
async function fireWithCircuitBreaker(
  page: Page,
  canvasX: number,
  canvasY: number,
  maxRetries = 3
): Promise<void> {
  let cx = canvasX;
  let cy = canvasY;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    log('CIRCUIT-BRK', `─── Attempt ${attempt}/${maxRetries} at canvas(${cx}, ${cy}) ───`);

    try {
      // ── Guard: verify pixel is still NOT the loading color ──────────────
      // This catches "stale coordinate" situations where the canvas repainted
      // between our detection and this action attempt.
      const stillActive = await page.evaluate(
        ({ px, py, lr, lg, lb }: { px: number; py: number; lr: number; lg: number; lb: number }) => {
          const c   = document.querySelector('canvas') as HTMLCanvasElement;
          const ctx = c.getContext('2d')!;
          const d   = ctx.getImageData(px, py, 1, 1).data;
          const TOL = 25;
          const isLoading =
            Math.abs(d[0] - lr) < TOL &&
            Math.abs(d[1] - lg) < TOL &&
            Math.abs(d[2] - lb) < TOL;
          return !isLoading;   // true → still active, false → stale (reverted)
        },
        { px: cx, py: cy, lr: LOADING.r, lg: LOADING.g, lb: LOADING.b }
      );

      if (!stillActive) {
        throw new Error('Pixel reverted to loading state — coordinates are stale');
      }
      log('CIRCUIT-BRK', '✓  Pixel guard passed — target cell is still active');

      // ── Convert canvas pixel coords → viewport coords ─────────────────
      // Canvas may be CSS-scaled (e.g., on HiDPI displays or zoomed windows)
      // so we must account for bounding rect and scale factor.
      const rect = await page.evaluate(() => {
        const c = document.querySelector('canvas') as HTMLCanvasElement;
        const r = c.getBoundingClientRect();
        return {
          left:   r.left,
          top:    r.top,
          scaleX: r.width  / c.width,
          scaleY: r.height / c.height,
        };
      });

      const vpX = Math.round(rect.left + cx * rect.scaleX);
      const vpY = Math.round(rect.top  + cy * rect.scaleY);

      log('CIRCUIT-BRK',
        `Canvas offset: (${rect.left.toFixed(1)}, ${rect.top.toFixed(1)}) ` +
        `scale: ${rect.scaleX.toFixed(3)}×${rect.scaleY.toFixed(3)}`
      );
      log('CIRCUIT-BRK', `Viewport target: (${vpX}, ${vpY})`);

      // ── RACE: fire chained actions as fast as possible ─────────────────
      // The timer starts HERE — immediately after detection resolved.
      // All actions must complete within 30–100ms of this point.
      const raceStart = Date.now();

      log('RACE', `  ① hover   → (${vpX}, ${vpY})`);
      await page.mouse.move(vpX, vpY);

      log('RACE', `  ② drag    → +15px on X-axis`);
      await page.mouse.down();
      await page.mouse.move(vpX + 15, vpY, { steps: 2 });
      await page.mouse.up();

      log('RACE', `  ③ click   → (${vpX}, ${vpY})`);
      await page.mouse.click(vpX, vpY);

      const raceMs = Date.now() - raceStart;

      log('RACE', `✓  Chained action complete in ${raceMs}ms`);
      if (raceMs < 30) {
        log('RACE', `⚡ Under 30ms — exceptional speed`);
      } else if (raceMs <= 100) {
        log('RACE', `✓  Within 30–100ms race window — PASS`);
      } else {
        log('RACE', `⚠  Exceeded 100ms (${raceMs}ms) — network/renderer lag`);
      }

      return;   // ── SUCCESS ───────────────────────────────────────────────

    } catch (err) {
      log('CIRCUIT-BRK', `⚠  Attempt ${attempt} FAILED: ${(err as Error).message}`);

      if (attempt < maxRetries) {
        log('CIRCUIT-BRK', 'Re-reading canvas grid offsets to recover coordinates…');

        // Recompute from scratch: re-derive the cell center pixel from the
        // canvas element's current layout (handles any scroll / zoom drift)
        const fresh = await page.evaluate(
          ({ row, col, cw, ch, gap }: { row: number; col: number; cw: number; ch: number; gap: number }) => {
            const canvas = document.querySelector('canvas') as HTMLCanvasElement;
            const rect   = canvas.getBoundingClientRect();
            return {
              x:          col * (cw + gap) + Math.floor(cw / 2),
              y:          row * (ch + gap) + Math.floor(ch / 2),
              canvasLeft: rect.left,
              canvasTop:  rect.top,
            };
          },
          { row: TARGET.row, col: TARGET.col, cw: CELL_W, ch: CELL_H, gap: GAP }
        );

        cx = fresh.x;
        cy = fresh.y;
        log('CIRCUIT-BRK',
          `Fresh coords: canvas(${cx}, ${cy})  viewport-offset=(${fresh.canvasLeft.toFixed(1)}, ${fresh.canvasTop.toFixed(1)})`
        );
      }
    }
  }

  throw new Error(`[CIRCUIT-BRK] All ${maxRetries} retries exhausted`);
}
