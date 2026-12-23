// Captures the finished globe from fixed viewpoints: border close-ups (words
// cut by the polygon mask), poles, large and small countries.
// Usage: node scripts/capture-views.mjs [name ...]
import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { openWorld } from '../tests/opening.js';

const allViews = [
  { name: 'border-clip', lon: 35, lat: 39, distance: 1.32 },
  { name: 'border-clip-spain', lon: -3.5, lat: 40, distance: 1.32 },
  { name: 'europe-small', lon: 8, lat: 47, distance: 1.25 },
  { name: 'antarctica', lon: 20, lat: -70, distance: 3.15 },
  { name: 'arctic', lon: 60, lat: 75, distance: 3.15 },
  { name: 'australia', lon: 134, lat: -25, distance: 2.2 },
  { name: 'americas', lon: -85, lat: 25, distance: 3.15 },
  { name: 'chukotka-antimeridian', lon: 178, lat: 65, distance: 1.8 }
];
const wanted = process.argv.slice(2);
const views = allViews
  .filter(view => !wanted.length || wanted.includes(view.name))
  .map(view => ({ ...view, file: `tests/screenshots/${view.name}.png` }));
fs.mkdirSync('tests/screenshots', { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader'] });
try {
  await server.listen();
  const { port } = server.httpServer.address();
  for (const view of views) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.route('**/src/config.js*', async route => {
      const response = await route.fetch();
      const body = (await response.text())
        .replace(/START_VIEW:\s*\{[^}]+\}/, `START_VIEW: { lon: ${view.lon}, lat: ${view.lat} }`)
        .replace(/CAMERA_DISTANCE:\s*[\d.]+/, `CAMERA_DISTANCE: ${view.distance}`)
        .replace(/MIN_DISTANCE:\s*[\d.]+/, 'MIN_DISTANCE: 1.1');
      await route.fulfill({ response, body });
    });
    await openWorld(page, `http://127.0.0.1:${port}/`);
    await page.locator('#globe[data-ready="true"]').waitFor({ timeout: 120000 });
    await page.waitForFunction(() => document.querySelector('#globe').dataset.introProgress === '1.000',
      null, { timeout: 150000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: view.file });
    console.log(`Captured ${view.file}`);
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
