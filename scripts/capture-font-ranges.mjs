import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { openWorld } from '../tests/opening.js';

// Random row-size candidates: they differ in the
// ceiling that large countries reach.
const candidates = {
  A: { min: 0.35, max: 0.6, tinyMin: 0.2 },
  B: { min: 0.35, max: 1, tinyMin: 0.2 },
  C: { min: 0.35, max: 1.5, tinyMin: 0.2 }
};
const scenarios = [
  { name: 'desktop-default', viewport: { width: 1440, height: 900 } },
  {
    name: 'phone-default',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  },
  { name: 'turkey-2.5x', viewport: { width: 1440, height: 900 }, lon: 35, lat: 39 },
  { name: 'europe-2.5x', viewport: { width: 1440, height: 900 }, lon: 15, lat: 50 },
  { name: 'africa-2.5x', viewport: { width: 1440, height: 900 }, lon: 20, lat: 0 }
];
const screenshotDirectory = 'tests/screenshots/font-range';
fs.mkdirSync(screenshotDirectory, { recursive: true });

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader'] });
try {
  await server.listen();
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');
  const reports = {};

  for (const [candidateName, fontRange] of Object.entries(candidates)) {
    reports[candidateName] = {};
    for (const scenario of scenarios) {
      const context = await browser.newContext({
        viewport: scenario.viewport,
        deviceScaleFactor: scenario.deviceScaleFactor || 1,
        isMobile: scenario.isMobile || false,
        hasTouch: scenario.hasTouch || false
      });
      const page = await context.newPage();
      await page.route('**/src/config.js*', async route => {
        const response = await route.fetch();
        let source = await response.text();
        source = source.replace(
          /FONT_RANGE_DEG:\s*\{[^}]+\}/,
          `FONT_RANGE_DEG: { min: ${fontRange.min}, max: ${fontRange.max}, tinyMin: ${fontRange.tinyMin} }`
        );
        if (scenario.lon !== undefined) {
          source = source
            .replace(/START_VIEW:\s*\{[^}]+\}/, `START_VIEW: { lon: ${scenario.lon}, lat: ${scenario.lat} }`)
            .replace(/CAMERA_DISTANCE:\s*[\d.]+/, 'CAMERA_DISTANCE: 1.26')
            .replace(/MIN_DISTANCE:\s*[\d.]+/, 'MIN_DISTANCE: 1');
        }
        if (!source.includes(`min: ${fontRange.min}, max: ${fontRange.max}`)) {
          throw new Error(`Could not apply font candidate ${candidateName}`);
        }
        await route.fulfill({ response, body: source });
      });

      await openWorld(page, `http://127.0.0.1:${address.port}/`);
      await page.locator('#globe').waitFor({ state: 'visible' });
      await page.locator('#globe[data-ready="true"]').waitFor({ timeout: 180000 });
      const report = await page.evaluate(() => window.__LOVE_LAYOUT_REPORT__);
      if (!report) throw new Error(`Runtime report unavailable for ${candidateName}`);
      reports[candidateName][scenario.name] = {
        totalWords: report.totalWords,
        totalCountries: report.totalCountries,
        totalClusters: report.totalClusters,
        totalRows: report.totalRows,
        flightSpriteCount: report.flightSpriteCount,
        textureGeneration: report.textureGeneration,
        meanCoveragePercent: report.countries.reduce(
          (sum, country) => sum + country.coveragePercent,
          0
        ) / Math.max(1, report.countries.length),
        countriesWithoutText: report.countriesWithoutText.length
      };
      await page.locator('#globe[data-intro-stage="done"]').waitFor({ timeout: 150000 });
      const screenshotName = `${candidateName}-${scenario.name}.png`;
      await page.screenshot({
        path: path.join(screenshotDirectory, screenshotName),
        fullPage: true
      });
      console.log(`Captured ${screenshotName}: ${report.totalWords} words`);
      await context.close();
    }
  }

  fs.writeFileSync(
    path.join(screenshotDirectory, 'metrics.json'),
    `${JSON.stringify(reports, null, 2)}\n`
  );
} finally {
  await browser.close();
  await server.close();
}
