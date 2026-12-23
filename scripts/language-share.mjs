// Spherical-area share of the selected (single) language per country, with
// Antarctica excluded. Reports how much land shows a colonial / lingua franca
// language (en, fr, es, pt, ar, ru), split by the entry's basis.
// Usage: node scripts/language-share.mjs
import fs from 'node:fs';
import { geoArea } from 'd3-geo';
import * as topojson from 'topojson-client';
import { config } from '../src/config.js';
import { selectedLanguages } from '../src/languageSelection.js';
import { countryCodeForFeature } from '../src/polygonClusters.js';

const LINGUA_FRANCA = new Set(['en', 'fr', 'es', 'pt', 'ar', 'ru']);
const world = JSON.parse(fs.readFileSync('public/data/world.json', 'utf8'));
const love = JSON.parse(fs.readFileSync('data/love.json', 'utf8'));
const selected = selectedLanguages(love, config);
const area = new Map();
for (const feature of topojson.feature(world, world.objects.countries).features) {
  const code = countryCodeForFeature(feature);
  if (!code || code === 'AQ') continue;
  area.set(code, (area.get(code) || 0) + geoArea(feature));
}
const total = [...area.values()].reduce((sum, value) => sum + value, 0);
const byBasis = new Map();
let linguaFranca = 0;
const rows = [];
for (const [code, value] of area) {
  const language = selected.get(code)?.[0];
  if (!language || !LINGUA_FRANCA.has(language.code)) continue;
  linguaFranca += value;
  byBasis.set(language.basis, (byBasis.get(language.basis) || 0) + value);
  rows.push({ code, language: language.code, basis: language.basis, share: value / total });
}
const percent = value => `${(value / total * 100).toFixed(2)}%`;
console.log(`Land without AQ: ${(total / (4 * Math.PI) * 100).toFixed(2)}% of the sphere`);
console.log(`Selected language in {${[...LINGUA_FRANCA].join(', ')}}: ${percent(linguaFranca)} of land (AQ excluded)`);
for (const [basis, value] of [...byBasis].sort((a, b) => b[1] - a[1])) {
  console.log(`  basis ${basis}: ${percent(value)}`);
}
const notMajority = rows.filter(row => !['majority-native', 'indigenous'].includes(row.basis));
console.log(`Not majority-native/indigenous (rule exceptions to review): ${notMajority.length}`);
for (const row of notMajority.sort((a, b) => b.share - a.share)) {
  console.log(`  ${row.code} ${row.language} ${row.basis} ${(row.share * 100).toFixed(2)}%`);
}
