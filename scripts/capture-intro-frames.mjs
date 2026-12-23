import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { openWorld } from '../tests/opening.js';

const profiles = [
  {
    name: 'desktop',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1
  },
  {
    name: 'phone',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  }
];
const times = [1, 3, 5, 8, 12];
const directory = 'tests/screenshots';
fs.mkdirSync(directory, { recursive: true });

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader'] });
try {
  await server.listen();
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');

  for (const profile of profiles) {
    for (const seconds of times) {
      const { name, ...contextOptions } = profile;
      const context = await browser.newContext(contextOptions);
      const page = await context.newPage();
      await openWorld(page, `http://127.0.0.1:${address.port}/`);
      const globe = page.locator('#globe');
      await globe.waitFor({ state: 'visible' });
      await page.locator('#globe[data-ready="true"]').waitFor({ timeout: 90000 });
      const targetProgress = Math.min(1, seconds / 9);
      await page.waitForFunction(
        target => Number(document.querySelector('#globe').dataset.introProgress) >= target,
        targetProgress,
        { timeout: 120000 }
      );
      const progress = await globe.getAttribute('data-intro-progress');
      const screenshotPath = path.join(directory, `${name}-${seconds}s.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true });
      console.log(`Captured ${screenshotPath} at progress ${progress}`);
      await context.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
