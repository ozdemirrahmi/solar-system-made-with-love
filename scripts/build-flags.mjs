import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';

// Rasterizes the flags of every polygon country (flag-icons, MIT) into one
// small WebP atlas. At runtime each cluster's masked words are filled with
// its flag stretched over the cluster's box, so the words read as the flag.
// Flags are rendered here, at build time, so the page makes no extra
// requests per country and needs no SVG decoding.
const CELL = [128, 80];
// Each flag also covers a gutter around its cell, so bilinear sampling at a
// cell edge never picks up the neighboring flag.
const GUTTER = 2;
const COLUMNS = 16;
// Text sits on dark land, so flag colors darker than this HSL lightness are
// lifted to it: black stripes read as gray, navy as a mid blue.
const MIN_LIGHTNESS = 0.42;

const require = createRequire(import.meta.url);
const flagDirectory = path.join(path.dirname(require.resolve('flag-icons/package.json')),
  'flags', '4x3');
const anchors = JSON.parse(fs.readFileSync('public/data/anchors.json', 'utf8'));
const codes = Object.keys(anchors.countries).filter(code => code !== 'AQ').sort();
// Project-drawn flags (areas flag-icons does not have, e.g. XC) win.
const localFlagDirectory = 'data/flags';
const flagFile = code => [localFlagDirectory, flagDirectory]
  .map(directory => path.join(directory, `${code.toLowerCase()}.svg`))
  .find(file => fs.existsSync(file));
const missing = codes.filter(code => !flagFile(code));
if (missing.length) throw new Error(`No flag SVG for: ${missing.join(', ')}`);

const pitch = [CELL[0] + 2 * GUTTER, CELL[1] + 2 * GUTTER];
const rows = Math.ceil(codes.length / COLUMNS);
const flags = codes.map(code => ({
  code,
  svg: fs.readFileSync(flagFile(code), 'utf8')
}));

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const dataUrl = await page.evaluate(async ({ flags, CELL, GUTTER, COLUMNS, pitch, rows,
    MIN_LIGHTNESS }) => {
    const canvas = document.createElement('canvas');
    canvas.width = pitch[0] * COLUMNS;
    canvas.height = pitch[1] * rows;
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    for (const [index, flag] of flags.entries()) {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(flag.svg)}`;
      await image.decode();
      const x = (index % COLUMNS) * pitch[0];
      const y = Math.floor(index / COLUMNS) * pitch[1];
      context.drawImage(image, x, y, pitch[0], pitch[1]);
      context.drawImage(image, x + GUTTER, y + GUTTER, CELL[0], CELL[1]);
    }
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const data = pixels.data;
    for (let offset = 0; offset < data.length; offset += 4) {
      const r = data[offset] / 255;
      const g = data[offset + 1] / 255;
      const b = data[offset + 2] / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const lightness = (max + min) / 2;
      if (lightness >= MIN_LIGHTNESS) continue;
      // Every channel is shifted up by the same amount: the chroma (max -
      // min) stays as it was, so near-black (#000001) becomes gray, not a
      // saturated blue, and navy becomes a muted mid blue.
      const shift = MIN_LIGHTNESS - lightness;
      data[offset] = Math.round(Math.min(1, r + shift) * 255);
      data[offset + 1] = Math.round(Math.min(1, g + shift) * 255);
      data[offset + 2] = Math.round(Math.min(1, b + shift) * 255);
      data[offset + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL('image/webp', 0.8);
  }, { flags, CELL, GUTTER, COLUMNS, pitch, rows, MIN_LIGHTNESS });

  const bytes = Buffer.from(dataUrl.split(',')[1], 'base64');
  fs.mkdirSync('public/data', { recursive: true });
  fs.writeFileSync('public/data/flags.webp', bytes);
  fs.writeFileSync('public/data/flags.json', JSON.stringify({
    version: 1,
    source: 'flag-icons (MIT), 4x3',
    cell: CELL,
    gutter: GUTTER,
    columns: COLUMNS,
    minLightness: MIN_LIGHTNESS,
    codes
  }));
  console.log(`Built flag atlas: ${codes.length} flags, ${(bytes.length / 1024).toFixed(1)} KB`);
} finally {
  await browser.close();
}
