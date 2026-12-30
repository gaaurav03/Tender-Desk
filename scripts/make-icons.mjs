#!/usr/bin/env node
// Draws favicon.ico (16 and 32 px) and apple-icon.png (180 px) from apps/web/src/app/icon.svg, so every icon is
// the same drawing. Uses the browser Playwright already drives (Edge locally). Run after changing icon.svg:
//   node scripts/make-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const APP = new URL('../apps/web/src/app/', import.meta.url);
const svg = readFileSync(new URL('icon.svg', APP), 'utf8');

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'msedge' });
const page = await browser.newPage();
async function png(size, background = 'transparent') {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:${background}">` +
      svg.replace('<svg ', `<svg width="${size}" height="${size}" `) +
      '</body></html>',
  );
  return page.screenshot({ omitBackground: background === 'transparent', type: 'png' });
}

// An .ico file may hold PNG images: a 6-byte header, a 16-byte entry per image, then the images.
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size, 0);
    e.writeUInt8(size, 1);
    e.writeUInt16LE(1, 4); // colour planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

const sizes = [16, 32];
const images = [];
for (const size of sizes) images.push({ size, data: await png(size) });
writeFileSync(new URL('favicon.ico', APP), ico(images));
// iOS draws its own rounded corners and shows transparency as black, so the touch icon is square and filled.
writeFileSync(new URL('apple-icon.png', APP), await png(180, '#1a1a17'));
await browser.close();
console.log('Wrote favicon.ico and apple-icon.png in apps/web/src/app/');
