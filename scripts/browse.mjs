#!/usr/bin/env node
// Drives headless Edge through the DevTools protocol for screenshots that need a click first, such as the guest
// view. No browser library: Node 22's built-in WebSocket talks to Edge directly.
//
//   node scripts/browse.mjs <out-dir> <width> <step> [<step> ...]
//   steps:  go:/path   click:<button text>   fill:<field label or placeholder>=<value>   wait:<ms>   shot:<name>
//   e.g.    node scripts/browse.mjs var/shots 1440 go:/login "click:Look around as a guest" wait:3000 shot:home
//
// The throwaway profile lives under var/ (git-ignored) because the C: drive is nearly full.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [outDir, width, ...steps] = process.argv.slice(2);
if (!outDir || !width || !steps.length) {
  console.error('usage: node scripts/browse.mjs <out-dir> <width> <step> [<step> ...]');
  process.exit(2);
}
const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const EDGE = process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9300 + Math.floor(Math.random() * 500);
mkdirSync(outDir, { recursive: true });
mkdirSync('var/tmp', { recursive: true });
const profile = resolve(mkdtempSync('var/tmp/edge-'));
const height = Number(width) < 600 ? 860 : 1000;

const edge = spawn(
  EDGE,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${PORT}`,
    `--window-size=${width},${height}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

/** Runs in the page with `this` = document: clicks the first button or link whose text contains `text`. */
const CLICK_BY_TEXT = `function (text) {
  const el = [...this.querySelectorAll('button, a')].find((b) => b.textContent.trim().includes(text));
  if (!el) return false;
  el.click();
  return true;
}`;
// Finds a visible field by its label, aria-label or placeholder and types into it the way React expects (the native
// value setter, then an input event). Label and value come in as arguments, like the click text.
const FILL_BY_LABEL = `function (label, value) {
  const visible = (el) => el.offsetParent !== null;
  const fields = [...this.querySelectorAll('input, textarea')].filter(visible);
  const byLabel = [...this.querySelectorAll('label')].filter(visible).find((l) => l.textContent.trim().includes(label));
  const el =
    (byLabel && (byLabel.control ?? byLabel.parentElement.querySelector('input, textarea'))) ??
    fields.find((f) => (f.getAttribute('aria-label') ?? '').includes(label) || (f.placeholder ?? '').includes(label));
  if (!el) return false;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function pageSocket() {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error('Edge did not open its DevTools port');
}

const ws = new WebSocket(await pageSocket());
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: Number(width),
  height,
  deviceScaleFactor: 1,
  mobile: Number(width) < 600,
});

try {
  for (const step of steps) {
    const [kind, ...rest] = step.split(':');
    const arg = rest.join(':');
    if (kind === 'go') {
      await send('Page.navigate', { url: BASE + arg });
      await sleep(2500);
    } else if (kind === 'click') {
      // The button text goes in as an argument, never into the code, so no text can change what runs.
      const { result: doc } = await send('Runtime.evaluate', { expression: 'document' });
      const r = await send('Runtime.callFunctionOn', {
        objectId: doc.objectId,
        functionDeclaration: CLICK_BY_TEXT,
        arguments: [{ value: arg }],
        returnByValue: true,
      });
      if (!r.result.value) throw new Error(`no button or link with the text "${arg}"`);
    } else if (kind === 'fill') {
      const at = arg.indexOf('=');
      const { result: doc } = await send('Runtime.evaluate', { expression: 'document' });
      const r = await send('Runtime.callFunctionOn', {
        objectId: doc.objectId,
        functionDeclaration: FILL_BY_LABEL,
        arguments: [{ value: arg.slice(0, at) }, { value: arg.slice(at + 1) }],
        returnByValue: true,
      });
      if (!r.result.value) throw new Error(`no field labelled "${arg.slice(0, at)}"`);
    } else if (kind === 'wait') {
      await sleep(Number(arg));
    } else if (kind === 'shot') {
      const { cssContentSize } = await send('Page.getLayoutMetrics');
      const full = {
        x: 0,
        y: 0,
        width: Number(width),
        height: Math.min(Math.ceil(cssContentSize.height), 6000),
        scale: 1,
      };
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: full });
      const file = join(outDir, `${arg}-${width}.png`);
      writeFileSync(file, Buffer.from(data, 'base64'));
      console.log(file);
    } else {
      throw new Error(`unknown step ${step}`);
    }
  }
} finally {
  ws.close();
  edge.kill();
  await sleep(1500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
