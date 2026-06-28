'use strict';

const http = require('http');
const fs   = require('fs');
const path = require('path');
const WebSocket = require('ws');

const HTTP_PORT = 3000;
const WS_PORT   = 3001;

// Grid dimensions — must match index.html constants
const ROWS = 8;
const COLS = 10;

// The one cell the automation must find and interact with
const TARGET = { row: 4, col: 6 };

// Activate the target cell at tick 5 so Fibonacci delays (1+1+2+3+5s total) are visible
const TARGET_ACTIVATION_TICK = 5;

// ── HTTP server: serves the canvas page ──────────────────────────────────────
const httpServer = http.createServer((req, res) => {
  const filePath = path.join(__dirname, 'public', 'index.html');
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(500);
      res.end('Could not load index.html');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(data);
  });
});

httpServer.listen(HTTP_PORT, () => {
  console.log('');
  console.log('╔══════════════════════════════════════════════════╗');
  console.log('║        CANVAS AUTOMATION TESTBED — READY         ║');
  console.log('╠══════════════════════════════════════════════════╣');
  console.log(`║  HTTP  →  http://localhost:${HTTP_PORT}                 ║`);
  console.log(`║  WS    →  ws://localhost:${WS_PORT}                  ║`);
  console.log(`║  Grid  →  ${ROWS} rows × ${COLS} cols                        ║`);
  console.log(`║  Target cell: row=${TARGET.row}, col=${TARGET.col}                  ║`);
  console.log('╚══════════════════════════════════════════════════╝');
  console.log('');
});

// ── WebSocket server: streams cell-state updates every 100ms ─────────────────
const wss = new WebSocket.Server({ port: WS_PORT }, () => {
  console.log(`[TESTBED-WS] WebSocket server listening on ws://localhost:${WS_PORT}`);
});

wss.on('connection', (ws, req) => {
  const clientAddr = req.socket.remoteAddress;
  console.log(`\n[TESTBED-WS] ● Client connected from ${clientAddr}`);

  // Per-connection grid state: all cells start as 'loading'
  const gridState = Array.from({ length: ROWS }, () => Array(COLS).fill('loading'));

  let tick = 0;

  const timer = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) {
      clearInterval(timer);
      return;
    }

    tick++;
    const updates = [];

    // Randomly activate 2 non-target cells per tick
    for (let attempt = 0; attempt < 8; attempt++) {
      if (updates.length >= 2) break;
      const r = Math.floor(Math.random() * ROWS);
      const c = Math.floor(Math.random() * COLS);
      // Never activate the target cell ahead of schedule
      if (r === TARGET.row && c === TARGET.col) continue;
      if (gridState[r][c] === 'loading') {
        gridState[r][c] = 'active';
        updates.push({ row: r, col: c, status: 'active' });
      }
    }

    // At the scheduled tick, flip the target cell to active
    if (tick === TARGET_ACTIVATION_TICK && gridState[TARGET.row][TARGET.col] === 'loading') {
      gridState[TARGET.row][TARGET.col] = 'active';
      updates.push({ row: TARGET.row, col: TARGET.col, status: 'active', isTarget: true });
      console.log(`[TESTBED-WS] ★  TARGET CELL (${TARGET.row},${TARGET.col}) ACTIVATED at tick ${tick}`);
    }

    const activeCount = gridState.flat().filter(s => s === 'active').length;
    console.log(
      `[TESTBED-WS] tick=${String(tick).padStart(3)} | updates=${updates.length} | ` +
      `active=${activeCount}/${ROWS * COLS}`
    );

    const payload = JSON.stringify({
      type: 'cell_update',
      tick,
      target: TARGET,
      updates,
      // Full grid snapshot lets the page rebuild state after page reload
      gridState: gridState.map((row, r) =>
        row.map((status, c) => ({ row: r, col: c, status }))
      ).flat(),
    });

    ws.send(payload);
  }, 100);

  ws.on('message', (data) => {
    // Automation may send diagnostic messages back; log them
    console.log(`[TESTBED-WS] ← Client msg: ${data.toString().substring(0, 120)}`);
  });

  ws.on('close', () => {
    console.log('[TESTBED-WS] ○ Client disconnected');
    clearInterval(timer);
  });

  ws.on('error', (err) => {
    console.error('[TESTBED-WS] ✖ Error:', err.message);
    clearInterval(timer);
  });
});

console.log('[TESTBED] Starting up… open a new terminal and run: npm test');
