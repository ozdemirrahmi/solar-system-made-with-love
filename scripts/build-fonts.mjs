import fs from 'node:fs';
import path from 'node:path';
import subsetFont from 'subset-font';
import * as fontkit from 'fontkit';
import { config } from '../src/config.js';
import { selectedLanguages } from '../src/languageSelection.js';

const love = JSON.parse(fs.readFileSync('data/love.json', 'utf8'));
const scripts = JSON.parse(fs.readFileSync('data/scripts.json', 'utf8'));
const selected = selectedLanguages(love, config);
const outDir = 'public/fonts';
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync('public/data', { recursive: true });
fs.copyFileSync('data/love.json', 'public/data/love.json');

const scriptLanguages = new Map();
for (const [countryCode, languages] of selected) {
  const country = love[countryCode];
  for (const language of languages.slice(0, config.LANGS_PER_COUNTRY)) {
    if (!scriptLanguages.has(language.script)) scriptLanguages.set(language.script, []);
    scriptLanguages.get(language.script).push({ countryCode, country, language });
  }
}
if (!scriptLanguages.has('Latn')) scriptLanguages.set('Latn', []);

function packageSource(packageName) {
  return path.join('node_modules', '@fontsource', packageName, 'files');
}

function chooseSource(packageName, script, subset) {
  const dir = packageSource(packageName);
  if (!fs.existsSync(dir)) throw new Error(`Font package missing: ${packageName}`);
  const files = fs.readdirSync(dir).filter(name => name.endsWith('-400-normal.woff2'));
  if (!files.length) throw new Error(`400 weight not found: ${packageName}`);
  const preferences = {
    Latn: 'latin', 'Latn-Vi': 'vietnamese', Cyrl: 'cyrillic', Grek: 'greek',
    Arab: 'arabic', Hebr: 'hebrew', Deva: 'devanagari',
    Beng: 'bengali', Gujr: 'gujarati', Guru: 'gurmukhi',
    Taml: 'tamil', Telu: 'telugu', Knda: 'kannada', Mlym: 'malayalam',
    Sinh: 'sinhala', Thai: 'thai', Laoo: 'lao', Khmr: 'khmer',
    Mymr: 'myanmar', Geor: 'georgian', Armn: 'armenian', Ethi: 'ethiopic', Ethio: 'ethiopic',
    Thaa: 'thaana', Tibt: 'tibetan', Hans: 'chinese-simplified',
    Hant: 'chinese-traditional', Jpan: 'japanese', Kore: 'korean'
  };
  const prefix = subset || preferences[script];
  const match = prefix ? files.find(name => name.includes(`-${prefix}-400-normal.woff2`)) : null;
  if (!match) throw new Error(`Font subset ${prefix || 'default'} not found: ${packageName}`);
  const source = path.join(dir, match);
  return { source, subset: prefix, font: fontkit.create(fs.readFileSync(source)), chars: new Set() };
}

function chooseHeartSource() {
  const dir = packageSource('noto-sans-jp');
  const files = fs.readdirSync(dir).filter(name => name.endsWith('-400-normal.woff2'));
  for (const file of files) {
    const source = path.join(dir, file);
    const font = fontkit.create(fs.readFileSync(source));
    if (font.glyphForCodePoint('♥'.codePointAt(0)).id !== 0) {
      return { source, subset: 'symbols', font, chars: new Set() };
    }
  }
  throw new Error('No installed OFL font contains required fallback glyph ♥');
}

function unicodeRange(chars) {
  const points = [...chars].map(character => character.codePointAt(0)).sort((a, b) => a - b);
  const ranges = [];
  for (let index = 0; index < points.length;) {
    let end = index;
    while (end + 1 < points.length && points[end + 1] === points[end] + 1) end++;
    const startPoint = points[index].toString(16).toUpperCase();
    const endPoint = points[end].toString(16).toUpperCase();
    ranges.push(`U+${startPoint}${startPoint === endPoint ? '' : `-${endPoint}`}`);
    index = end + 1;
  }
  return ranges.join(',');
}

function contextFor(entry, character) {
  const point = character.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
  return `Missing glyph ${entry.language.script}: U+${point} "${character}" — ${entry.countryCode} ${entry.country.name} (${entry.language.code})`;
}

let totalBytes = 0;
const css = [];
for (const [script, entries] of scriptLanguages) {
  const packageName = scripts[script];
  if (!packageName) throw new Error(`No font mapping for script ${script}`);
  const sourceSubsets = {
    Latn: ['latin', 'latin-ext', 'vietnamese'],
    Cyrl: ['cyrillic', 'cyrillic-ext'],
    Grek: ['greek', 'greek-ext']
  }[script];
  const primarySources = sourceSubsets
    ? sourceSubsets.map(subset => chooseSource(packageName, script, subset))
    : [chooseSource(packageName, script)];
  const latinFallbackSources = script === 'Latn'
    ? []
    : ['latin', 'latin-ext', 'vietnamese'].map(subset => chooseSource('noto-sans', 'Latn', subset));
  const sources = [
    ...primarySources,
    ...latinFallbackSources,
    ...(script === 'Latn' ? [chooseHeartSource()] : [])
  ];

  for (const entry of entries) {
    const text = `${entry.language.text || ''} ${entry.language.short || ''}`;
    let previousSource = null;
    for (const character of [...text]) {
      if (character === ' ' || character === '♥') {
        previousSource = null;
        continue;
      }
      const codePoint = character.codePointAt(0);
      if (script !== 'Latn' && script !== 'Latn-Vi' && codePoint < 128) continue;

      const isMark = /\p{M}/u.test(character);
      const candidates = sources.filter(source => source.font.glyphForCodePoint(codePoint).id !== 0);
      const source = isMark && previousSource && candidates.includes(previousSource)
        ? previousSource
        : candidates[0];
      if (!source) throw new Error(contextFor(entry, character));
      source.chars.add(character);
      if (!isMark) previousSource = source;
    }
  }

  if (script === 'Latn') {
    const heartSource = sources.find(source => source.subset === 'symbols');
    heartSource.chars.add('♥');
  }

  const nonEmptySources = sources.filter(source => source.chars.size);
  for (const [index, source] of nonEmptySources.entries()) {
    const subsetText = [...source.chars].join('');
    const subsetBuffer = await subsetFont(fs.readFileSync(source.source), subsetText, {
      targetFormat: 'woff2',
      noHinting: true
    });
    const subsetFontFace = fontkit.create(subsetBuffer);
    for (const character of source.chars) {
      if (subsetFontFace.glyphForCodePoint(character.codePointAt(0)).id === 0) {
        throw new Error(`Subset lost glyph ${script}: U+${character.codePointAt(0).toString(16).toUpperCase()} "${character}"`);
      }
    }

    const suffix = nonEmptySources.length === 1 ? '' : `-${source.subset || index}`;
    const outputName = `${script}${suffix}.woff2`;
    fs.writeFileSync(path.join(outDir, outputName), subsetBuffer);
    totalBytes += subsetBuffer.length;
    css.push(`@font-face { font-family: "Love-${script}"; src: url("./${outputName}") format("woff2"); font-style: normal; font-weight: 400 700; font-display: swap; unicode-range: ${unicodeRange(source.chars)}; }`);
  }
}

fs.writeFileSync(path.join(outDir, 'fonts.css'), css.join('\n'));
if (totalBytes > 600 * 1024) {
  throw new Error(`Font budget exceeded: ${totalBytes} bytes`);
}

const lowConfidence = [];
for (const [code, languages] of selected) {
  const country = love[code];
  if (country.confidence === 'low') {
    for (const lang of languages) {
      lowConfidence.push(`- ${code} ${country.name}: ${lang.code} — "${lang.text}" — fallback or unverified language mapping`);
    }
  }
}
fs.writeFileSync('REVIEW.md', `# Translation Review\n\nThe entries below need confirmation from a native speaker.\n\n${lowConfidence.join('\n')}\n`);
console.log(`Built ${scriptLanguages.size} script subsets: ${totalBytes} bytes`);
