// Measures runtime placement and texture generation in headless Chromium.
// Usage: node scripts/measure-layout.mjs [outDir] [--font=min,max,tinyMin] [--only=phone]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const option = name => args.find(arg => arg.startsWith(`--${name}=`))?.split('=')[1];
const outDir = args.find(arg => !arg.startsWith('--')) || 'tests/measurements';
const fontOverride = option('font')?.split(',').map(Number);
const only = option('only');
fs.mkdirSync(outDir, { recursive: true });
const focus = ['RU', 'CA', 'US', 'BR', 'AU', 'CN', 'TR', 'FR', 'LU', 'MT'];
const profiles = [
  { name: 'desktop', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  {
    name: 'phone',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  }
];

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader'] });
try {
  await server.listen();
  const { port } = server.httpServer.address();
  for (const { name, ...contextOptions } of profiles) {
    if (only && only !== name) continue;
    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();
    if (fontOverride) {
      await page.route('**/src/config.js*', async route => {
        const response = await route.fetch();
        const [min, max, tinyMin] = fontOverride;
        const body = (await response.text()).replace(/FONT_RANGE_DEG:\s*\{[^}]+\}/,
          `FONT_RANGE_DEG: { min: ${min}, max: ${max}, tinyMin: ${tinyMin} }`);
        await route.fulfill({ response, body });
      });
    }
    await page.addInitScript(() => {
      window.__LOVE_LONG_TASKS__ = [];
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          window.__LOVE_LONG_TASKS__.push(Math.round(entry.duration));
        }
      }).observe({ type: 'longtask', buffered: true });
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    const startedAt = Date.now();
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(() => window.__LOVE_LAYOUT_REPORT__, null, { timeout: 120000 });
    const wallMs = Date.now() - startedAt;
    const report = await page.evaluate(() => window.__LOVE_LAYOUT_REPORT__);
    const longTasks = await page.evaluate(() => window.__LOVE_LONG_TASKS__ || null);
    fs.writeFileSync(path.join(outDir, `report-${name}.json`), JSON.stringify(report, null, 2));
    const words = report.countries.map(country => country.wordCount).sort((a, b) => a - b);
    const median = words[Math.floor(words.length / 2)];
    console.log(`\n=== ${name}: wall ${wallMs} ms, errors ${errors.length}`);
    if (errors.length) console.log(errors.slice(0, 5));
    console.log('textureGeneration', JSON.stringify(report.textureGeneration));
    if (report.timings) console.log('timings', JSON.stringify(report.timings));
    if (report.textureUploadMs) console.log('textureUploadMs', JSON.stringify(report.textureUploadMs));
    if (longTasks) console.log(`longTasks (>50 ms): ${longTasks.length}, max ${Math.max(0, ...longTasks)} ms, list ${JSON.stringify(longTasks.sort((a, b) => b - a).slice(0, 12))}`);
    console.log(`totals: countries ${report.totalCountries}, clusters ${report.totalClusters}, rows ${report.totalRows}, words ${report.totalWords}, phrases ${report.totalPhrases}, flights ${report.flightSpriteCount}`);
    console.log(`words per country: min ${words[0]}, median ${median}, max ${words.at(-1)}`);
    console.log('code | clusters | rows | words | maxFontDeg | coverage%');
    for (const code of focus) {
      const country = report.countries.find(item => item.code === code);
      if (!country) { console.log(`${code} | missing`); continue; }
      console.log(`${code} | ${country.clusterCount} | ${country.rowCount} | ${country.wordCount} | ${country.maxFontDeg.toFixed(2)} | ${country.coveragePercent.toFixed(1)}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
