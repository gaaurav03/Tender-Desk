#!/usr/bin/env node
// Measures how many bytes the app sends to PostgreSQL. A host such as free Render bills outbound traffic, and
// the database is on another provider, so every query the worker sends counts against the monthly allowance.
//
//   node scripts/db-traffic.mjs [seconds=120] [listen=5434] [target=127.0.0.1:5433]
//
// Point a process at the listen port (DATABASE_URL=postgres://tender:tender@127.0.0.1:5434/tender_finder),
// leave it idle, and read the totals: "to database" is what the host would bill.
import net from 'node:net';

const seconds = Number(process.argv[2] ?? 120);
const listen = Number(process.argv[3] ?? 5434);
const [host, port] = (process.argv[4] ?? '127.0.0.1:5433').split(':');

let up = 0; // app -> database (billed as outbound on the host)
let down = 0; // database -> app
let connections = 0;
// TRAFFIC_TOP=1: also group the bytes by SQL statement, to see which queries cost the most.
const top = process.env.TRAFFIC_TOP ? new Map() : null;
const count = (key, n, start) => {
  const t = top.get(key) ?? { bytes: 0, runs: 0 };
  t.bytes += n;
  if (start) t.runs++;
  top.set(key, t);
};
/** Reads PostgreSQL client messages (after the startup message) and credits their bytes to the statement. */
function statements(state, chunk) {
  state.buf = Buffer.concat([state.buf, chunk]);
  for (;;) {
    if (!state.started) {
      if (state.buf.length < 4) return;
      const len = state.buf.readInt32BE(0);
      if (state.buf.length < len) return;
      state.buf = state.buf.subarray(len);
      state.started = true; // no TLS locally, so the next message is a normal one
      continue;
    }
    if (state.buf.length < 5) return;
    const type = String.fromCharCode(state.buf[0]);
    const len = state.buf.readInt32BE(1) + 1;
    if (state.buf.length < len) return;
    const body = state.buf.subarray(5, len);
    if (type === 'Q') state.last = label(body.toString('utf8', 0, Math.min(body.length, 400)));
    if (type === 'P') {
      const nameEnd = body.indexOf(0);
      state.last = label(body.toString('utf8', nameEnd + 1, Math.min(body.length, nameEnd + 401)));
    }
    count(state.last ?? type, len, type === 'Q' || type === 'P');
    state.buf = state.buf.subarray(len);
  }
}
/** The statement's first words, plus the queue name for pg-boss statements. */
const label = (sql) => {
  const flat = sql.replace(/\s+/g, ' ').trim();
  const queue = /name = '([^']+)'/.exec(flat)?.[1] ?? /\.pgboss\.\w+?_v\d+([^']*)'/.exec(flat)?.[1];
  return flat.slice(0, 70) + (queue ? ` [${queue}]` : '');
};
const started = Date.now();

const server = net.createServer((client) => {
  connections++;
  const db = net.connect(Number(port), host);
  const state = { buf: Buffer.alloc(0), started: false, last: null };
  client.on('data', (d) => {
    up += d.length;
    if (top) statements(state, d);
    db.write(d);
  });
  db.on('data', (d) => {
    down += d.length;
    client.write(d);
  });
  const close = () => {
    client.destroy();
    db.destroy();
  };
  client.on('error', close).on('close', close);
  db.on('error', close).on('close', close);
});

const mb = (n) => (n / 1024 / 1024).toFixed(2);
const report = (final) => {
  const s = (Date.now() - started) / 1000;
  const perHour = (up / s) * 3600;
  console.log(
    `${final ? 'total' : 'so far'} after ${s.toFixed(0)} s: to database ${mb(up)} MB, from database ${mb(down)} MB, ` +
      `${connections} connections. To database per hour: ${mb(perHour)} MB, per 30 days: ` +
      `${((perHour * 24 * 30) / 1024 / 1024 / 1024).toFixed(2)} GB`,
  );
};

server.listen(listen, '127.0.0.1', () => console.log(`counting ${listen} -> ${host}:${port} for ${seconds} s`));
const every = setInterval(() => report(false), 30_000);
setTimeout(() => {
  clearInterval(every);
  report(true);
  if (top)
    for (const [k, t] of [...top].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 15))
      console.log(`${(t.bytes / 1024).toFixed(0).padStart(7)} KB ${String(t.runs).padStart(6)}x  ${k}`);
  process.exit(0);
}, seconds * 1000);
