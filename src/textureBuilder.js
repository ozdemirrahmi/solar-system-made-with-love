import * as THREE from 'three';
import { geoEquirectangular, geoPath } from 'd3-geo';
import * as topojson from 'topojson-client';
import { config } from './config.js';
import { selectedLanguages } from './languageSelection.js';
import { withExtraCountries } from './extraCountries.js';
import { countryCodeForFeature } from './polygonClusters.js';
import {
  createRuntimePlacement,
  LAND_REVEAL_START,
  landRevealValue,
  REVEAL_BACKGROUND_ORDER,
  revealColor,
  yieldToEventLoop
} from './runtimePlacement.js';

const ATLAS_CELL = [448, 128];
const ATLAS_COLUMNS = 8;
// Everything south of here is Antarctica and its islands.
const ICE_BELOW_LAT = -60;

export async function createGlobeTexture() {
  const loadStartedAt = performance.now();
  if (!document.querySelector('link[data-love-fonts]')) {
    await new Promise((resolve, reject) => {
      const fontStyles = document.createElement('link');
      fontStyles.rel = 'stylesheet';
      fontStyles.dataset.loveFonts = 'true';
      fontStyles.href = './fonts/fonts.css';
      fontStyles.onload = resolve;
      fontStyles.onerror = () => reject(new Error('Could not load generated font stylesheet'));
      document.head.appendChild(fontStyles);
    });
  }

  const width = useDesktopTexture()
    ? config.DESKTOP_TEXTURE[0]
    : config.MOBILE_TEXTURE[0];
  const height = width / 2;
  const [world, loveData, anchors, flags] = await Promise.all([
    fetch('./data/world.json').then(checkResponse).then(response => response.json()),
    fetch('./data/love.json').then(checkResponse).then(response => response.json()),
    fetch('./data/anchors.json').then(checkResponse).then(response => response.json()),
    loadFlagAtlas()
  ]);
  const love = withExtraCountries(loveData, config);
  const features = topojson.feature(world, world.objects.countries).features;
  const neighbors = topojson.neighbors(world.objects.countries.geometries);
  const colors = greedyCountryColors(features, neighbors);
  const selected = new Map([...selectedLanguages(love, config)]
    .map(([code, languages]) => [code, languages[0]]));
  const projection = geoEquirectangular()
    .scale(width / (2 * Math.PI))
    .translate([width / 2, height / 2]);
  const countryPath = geoPath(projection);
  const scripts = new Set([...selected.values()].map(language => language.script));
  scripts.add('Latn');
  for (const script of scripts) {
    const family = `Love-${script}`;
    const faces = [...document.fonts].filter(face => face.family === family);
    if (!faces.length) throw new Error(`No generated font face for script ${script}`);
    await Promise.all(faces.map(face => face.load()));
    if (!faces.some(face => face.status === 'loaded')) {
      throw new Error(`No generated font loaded for script ${script}`);
    }
  }
  await document.fonts.ready;
  const dataAndFontsMs = performance.now() - loadStartedAt;

  const atlasItems = new Map();
  for (const language of selected.values()) {
    const item = {
      code: language.code,
      script: language.script,
      text: language.text || '♥'
    };
    atlasItems.set(atlasKey(item), item);
  }
  const fallback = { code: 'heart', script: 'Latn', text: '♥' };
  atlasItems.set(atlasKey(fallback), fallback);
  const generationStartedAt = performance.now();
  const atlasCanvas = document.createElement('canvas');
  const atlasKeys = [...atlasItems.keys()];
  atlasCanvas.width = ATLAS_CELL[0] * ATLAS_COLUMNS;
  atlasCanvas.height = ATLAS_CELL[1] * Math.max(1, Math.ceil(atlasKeys.length / ATLAS_COLUMNS));
  const atlasContext = atlasCanvas.getContext('2d');
  const atlasUvs = new Map();
  const atlasMetrics = new Map();
  for (const [index, key] of atlasKeys.entries()) {
    const item = atlasItems.get(key);
    const column = index % ATLAS_COLUMNS;
    const row = Math.floor(index / ATLAS_COLUMNS);
    const x = column * ATLAS_CELL[0];
    const y = row * ATLAS_CELL[1];
    atlasContext.direction = textDirection(item.script);
    atlasContext.textAlign = 'center';
    atlasContext.textBaseline = 'middle';
    // White, tinted per sprite with its country's text color.
    atlasContext.fillStyle = '#fff';
    let fontSize = 64;
    atlasContext.font = canvasFont(item.script, fontSize);
    const initialWidth = atlasContext.measureText(item.text).width;
    if (initialWidth > ATLAS_CELL[0] - 24) {
      fontSize = Math.max(18, fontSize * (ATLAS_CELL[0] - 24) / initialWidth);
      atlasContext.font = canvasFont(item.script, fontSize);
    }
    atlasContext.fillText(item.text, x + ATLAS_CELL[0] / 2, y + ATLAS_CELL[1] / 2);
    const metrics = atlasContext.measureText(item.text);
    atlasMetrics.set(key, {
      width: metrics.width,
      height: (metrics.actualBoundingBoxAscent || fontSize * 0.8) +
        (metrics.actualBoundingBoxDescent || fontSize * 0.2)
    });
    atlasUvs.set(key, [
      (x + 4) / atlasCanvas.width,
      (y + 4) / atlasCanvas.height,
      (ATLAS_CELL[0] - 8) / atlasCanvas.width,
      (ATLAS_CELL[1] - 8) / atlasCanvas.height
    ]);
  }

  const atlasMs = performance.now() - generationStartedAt;
  const fillStartedAt = performance.now();
  // What is where, not its color: red = land, green = ice, black = sea. The
  // globe's shader colors it and finds the shallow water near the coasts in
  // the small mipmaps. Drawn from the outline of all land, so that no sea
  // shows through along the borders between countries.
  const groundCanvas = createCanvas(width, height);
  const ground = groundCanvas.getContext('2d');
  ground.fillStyle = '#000';
  ground.fillRect(0, 0, width, height);
  let sliceStartedAt = performance.now();
  for (const coordinates of landPolygons(world)) {
    ground.beginPath();
    countryPath.context(ground)({ type: 'Polygon', coordinates });
    ground.fillStyle = coordinates[0].every(([, lat]) => lat < ICE_BELOW_LAT) ? '#0f0' : '#f00';
    ground.fill();
    if (performance.now() - sliceStartedAt >= 20) {
      await yieldToEventLoop();
      sliceStartedAt = performance.now();
    }
  }
  const fillMs = performance.now() - fillStartedAt;

  const textCanvas = createCanvas(width, height);
  const revealCanvas = createCanvas(width, height);
  const textContext = textCanvas.getContext('2d');
  const revealContext = revealCanvas.getContext('2d');
  revealContext.fillStyle = revealColor(REVEAL_BACKGROUND_ORDER);
  revealContext.fillRect(0, 0, width, height);
  const placementStartedAt = performance.now();
  const placement = await createRuntimePlacement({
    features,
    love,
    anchors,
    selected,
    width,
    height,
    projection,
    textContext,
    revealContext,
    atlasUvs,
    atlasMetrics,
    featureColors: colors,
    flags
  });
  const placementMs = performance.now() - placementStartedAt;
  // Antarctica has no words; its ice fades in with the far countries.
  revealContext.fillStyle = revealContext.strokeStyle =
    revealColor(REVEAL_BACKGROUND_ORDER, landRevealValue(LAND_REVEAL_START + 0.1));
  revealContext.lineWidth = 3;
  for (const feature of features.filter(isAntarctica)) {
    revealContext.beginPath();
    countryPath.context(revealContext)(feature);
    revealContext.fill();
    revealContext.stroke();
  }
  const textures = {
    ground: groundTexture(groundCanvas),
    text: canvasTexture(textCanvas),
    reveal: canvasTexture(revealCanvas, false),
    atlas: canvasTexture(atlasCanvas),
    flags: flagTexture(flags.image),
    flights: placement.flights,
    report: placement.report,
    // For hover/tap: hit testing, highlight mask and the country card.
    countries: {
      grouped: placement.grouped,
      features: features.map(feature => ({ code: countryCodeForFeature(feature), feature })),
      selected,
      love,
      flags
    }
  };
  const tier = width === config.DESKTOP_TEXTURE[0] ? 'desktop' : 'mobile';
  placement.report.textureGeneration = {
    [tier]: {
      durationMs: Number((performance.now() - generationStartedAt).toFixed(1)),
      pageTimeAtStartMs: Number(loadStartedAt.toFixed(1)),
      pageTimeAtEndMs: Number(performance.now().toFixed(1)),
      dataAndFontsMs: Number(dataAndFontsMs.toFixed(1)),
      atlasMs: Number(atlasMs.toFixed(1)),
      fillMs: Number(fillMs.toFixed(1)),
      placementMs: Number(placementMs.toFixed(1)),
      width,
      height,
      pixels: width * height
    }
  };

  return textures;
}

// 8192x4096 only on wide, non-touch screens. Touch devices (phones, tablets,
// iPadOS, which reports itself as a Mac) always get 4096x2048: iOS Safari's
// canvas area limit (~16.7 M pixels) rejects 8192x4096, whatever the width.
function useDesktopTexture() {
  const touch = navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches;
  return !touch && window.innerWidth >= 1180;
}

// Flags of all polygon countries in one small WebP grid (scripts/build-flags.mjs).
async function loadFlagAtlas() {
  const image = new Image();
  image.src = './data/flags.webp';
  const [meta] = await Promise.all([
    fetch('./data/flags.json').then(checkResponse).then(response => response.json()),
    image.decode().catch(() => {
      throw new Error('Could not load ./data/flags.webp');
    })
  ]);
  const pitch = [meta.cell[0] + 2 * meta.gutter, meta.cell[1] + 2 * meta.gutter];
  const excluded = new Set(config.FLAG_EXCLUDE || []);
  const rects = new Map();
  meta.codes.forEach((code, index) => {
    if (excluded.has(code)) return;
    rects.set(code, {
      x: (index % meta.columns) * pitch[0] + meta.gutter,
      y: Math.floor(index / meta.columns) * pitch[1] + meta.gutter,
      width: meta.cell[0],
      height: meta.cell[1]
    });
  });
  return { image, rects, width: image.naturalWidth, height: image.naturalHeight };
}

// Flight sprites sample it with top-left based UVs, hence no flipY.
function flagTexture(image) {
  const texture = new THREE.Texture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function checkResponse(response) {
  if (!response.ok) throw new Error(`Could not load ${response.url}: ${response.status}`);
  return response;
}

function canvasFont(script, fontPx) {
  return `600 ${fontPx}px "Love-${script}", "Love-Latn-Vi", "Noto Sans", sans-serif`;
}

function textDirection(script) {
  return script === 'Arab' || script === 'Hebr' || script === 'Thaa' ? 'rtl' : 'ltr';
}

function atlasKey(item) {
  return `${item.script}:${item.code}:${item.text}`;
}

function isAntarctica(feature) {
  return String(feature.id).padStart(3, '0') === '010' ||
    feature.properties?.name === 'Antarctica';
}

function landPolygons(world) {
  return topojson.feature(world, world.objects.land).features.flatMap(({ geometry }) =>
    (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates));
}

function greedyCountryColors(features, neighbors) {
  return features.map((_, index) => {
    const used = new Set(neighbors[index]
      ?.map(neighbor => features[neighbor]?.__color)
      .filter(color => Number.isInteger(color)));
    let color = 0;
    while (used.has(color)) color++;
    features[index].__color = color;
    return color;
  });
}

function groundTexture(canvas) {
  const texture = canvasTexture(canvas);
  // Shares, not colors; the shallow water continues across 180 degrees.
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

function canvasTexture(canvas, mipmap = true) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = mipmap ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 4;
  texture.minFilter = mipmap ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter;
  texture.magFilter = mipmap ? THREE.LinearFilter : THREE.NearestFilter;
  if (!mipmap) texture.generateMipmaps = false;
  return texture;
}
