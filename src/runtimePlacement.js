import { geoArea, geoCentroid, geoPath as createGeoPath } from 'd3-geo';
import { config } from './config.js';
import {
  componentContains,
  countryCodeForFeature,
  groupPolygonComponents,
  polygonComponents
} from './polygonClusters.js';

const MAX_FLIGHT_SPRITES = 3000;
// Flight candidates are reservoir-sampled (more than needed, since some fail
// the fully-inside check made at the end) from the hemisphere seen at start.
const FLIGHT_RESERVOIR = 4500;
const FLIGHT_VISIBLE_DEGREES = 80;
// Work is split into slices; the main thread yields once a slice exceeds this
// budget, so no task blocks much longer than this (target < 50 ms).
const SLICE_BUDGET_MS = 20;
// Reveal value for text pixels no word rect covers (glyph overhang, partial
// cells): they fade in at the end of the intro instead of showing at t=0.
export const REVEAL_BACKGROUND_ORDER = Math.floor(0.97 * 65535);
// Intro timing, in intro progress (0..1): words of a country start landing
// at WORD_DELAY_START + wave * WAVE_SPAN (wave: 0 at Turkey, 1 at 90 deg or
// more) and spread over WORD_STAGGER; the country's land fades in around
// LAND_REVEAL_START + wave * WAVE_SPAN, i.e. while its words arrive.
const WORD_DELAY_START = 0.2;
const WAVE_SPAN = 0.1;
const WORD_STAGGER = 0.5;
export const LAND_REVEAL_START = 0.5;
const REVEAL_PAD = 0.06;
// Stamps are white; after masking, each cluster's glyphs are filled with its
// flag (or, for FLAG_EXCLUDE codes, its palette color).
const TEXT_COLOR = '#fff';
const REPORT_WORDS = new Intl.Segmenter(undefined, { granularity: 'word' });
// The flag is fitted to the box of the cluster's main parts (area at least
// this share of the largest part), so far or small parts (Azores, Galapagos,
// Alaska) do not stretch it; they take the flag stretched over the whole
// cluster.
const FLAG_MAIN_PART_SHARE = 0.25;

export async function createRuntimePlacement({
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
  featureColors,
  flags
}) {
  const grouped = groupPolygonComponents(
    polygonComponents(features),
    config.CLUSTER_GAP_DEG
  );
  const countries = [];
  const geoPath = createGeoPath(projection);
  const pixelAreaPerSteradian = width * height / (2 * Math.PI * Math.PI);
  const pixelsPerDegree = height / 180;
  const minimumReadableDeg = config.MIN_FONT_PX / pixelsPerDegree;
  const tinyReadableDeg = config.TINY_MIN_FONT_PX / pixelsPerDegree;
  const countryAreaByCode = new Map();
  for (const feature of features) {
    const code = countryCodeForFeature(feature);
    if (!code || code === 'AQ') continue;
    countryAreaByCode.set(code,
      (countryAreaByCode.get(code) || 0) + geoArea(feature) * pixelAreaPerSteradian);
  }

  // One reusable bbox-sized scratch canvas for the text layer, sized once to
  // the largest cluster instead of being reallocated per cluster. The reveal
  // layer is drawn straight into its texture under a polygon clip: it is
  // sampled with NearestFilter, so it needs no soft mask edge.
  let scratchWidth = 1;
  let scratchHeight = 1;
  for (const [code, clusters] of grouped) {
    if (code === 'AQ') continue;
    for (const cluster of clusters) {
      const bounds = projectBounds(cluster.bounds, width, height);
      scratchWidth = Math.max(scratchWidth, bounds.right - bounds.left);
      scratchHeight = Math.max(scratchHeight, bounds.bottom - bounds.top);
    }
  }
  const scratchText = document.createElement('canvas');
  scratchText.width = scratchWidth;
  scratchText.height = scratchHeight;
  const scratchTextContext = scratchText.getContext('2d');
  const stamps = new Map();
  const timings = {
    stampsMs: 0,
    rowsMs: 0,
    maskMs: 0,
    compositeMs: 0,
    flightsMs: 0,
    yieldWaitMs: 0,
    yieldCount: 0,
    longestSliceMs: 0,
    longestSliceAt: null,
    stampCount: 0,
    drawnPhrases: 0,
    scratchCanvas: [scratchWidth, scratchHeight]
  };
  const slice = createSlicer(timings);
  const flightSampler = createReservoir(FLIGHT_RESERVOIR, seededRandom('flights'));
  let totalWords = 0;
  let totalPhrases = 0;

  for (const [code, clusters] of grouped) {
    if (code === 'AQ') continue;
    slice.label = code;
    const country = love[code];
    const language = selected.get(code) || fallbackLanguage();
    const phrase = language.text || '♥';
    const script = language.script || 'Latn';
    const atlasKey = `${script}:${language.code || 'heart'}:${phrase}`;
    const phraseWords = countWords(phrase);
    const ink = inkRatios(phrase, script);
    const flagRect = flags?.rects.get(code) || null;
    const flag = flagRect ? { image: flags.image, rect: flagRect, atlas: flags } : null;
    const countryMetrics = {
      code,
      name: country?.name || code,
      language: language.code || null,
      clusterCount: clusters.length,
      rowCount: 0,
      wordCount: 0,
      phraseCount: 0,
      flightSpriteCount: 0,
      flag: Boolean(flag),
      maxFontDeg: 0,
      coveragePercent: 0,
      clusters: []
    };
    const areaSum = countryAreaByCode.get(code) || 0;
    let textArea = 0;
    let baseFontTotal = 0;
    for (const [clusterIndex, cluster] of clusters.entries()) {
      const clusterAnchor = anchors?.countries?.[code]?.[clusterIndex];
      if (!clusterAnchor) {
        throw new Error(`Missing build-time anchor for ${code} cluster ${clusterIndex}`);
      }
      const anchorComponent = cluster.components.find(component =>
        component.featureIndex === clusterAnchor.component[0] &&
        component.componentIndex === clusterAnchor.component[1]);
      if (!anchorComponent) {
        throw new Error(`Anchor component mismatch for ${code} cluster ${clusterIndex}`);
      }
      const bounds = projectBounds(cluster.bounds, width, height);
      if (bounds.right <= bounds.left || bounds.bottom <= bounds.top) continue;
      const textColor = config.TEXT_PALETTE[
        featureColors[cluster.components[0].featureIndex] % config.TEXT_PALETTE.length];

      const latitudeCenter = (cluster.bounds.minLat + cluster.bounds.maxLat) / 2;
      const boxShortEdgeDegrees = Math.min(
        (cluster.bounds.maxLon - cluster.bounds.minLon) *
          Math.max(0.05, Math.cos(latitudeCenter * Math.PI / 180)),
        cluster.bounds.maxLat - cluster.bounds.minLat
      );
      // The bbox overstates thin or scattered clusters (archipelagos), so the short edge is also capped by the
      // diameter of the largest circle inside the main part (polylabel).
      const shortEdgeDegrees = Number.isFinite(clusterAnchor.radius)
        ? Math.min(boxShortEdgeDegrees, Math.max(0.02, 2 * clusterAnchor.radius))
        : boxShortEdgeDegrees;
      // Tiny clusters may go below the readable size, so that they show
      // several (cut) words in their flag's colors instead of one word.
      const tiny = shortEdgeDegrees < config.TINY_CLUSTER_DEG;
      const floorFontDeg = Math.max(
        tiny ? tinyReadableDeg : minimumReadableDeg,
        shortEdgeDegrees < config.FONT_RANGE_DEG.min || tiny
          ? config.FONT_RANGE_DEG.tinyMin
          : config.FONT_RANGE_DEG.min);
      const wordMinVisible = tiny ? config.TINY_WORD_MIN_VISIBLE : config.WORD_MIN_VISIBLE;
      const ceilingFontDeg = clamp(
        shortEdgeDegrees * config.FONT_MAX_SHORT_EDGE_FRACTION,
        floorFontDeg,
        Math.max(floorFontDeg, config.FONT_RANGE_DEG.max)
      );
      baseFontTotal += ceilingFontDeg;
      // The seam is capped for tiny clusters, which it would otherwise erase.
      const gapPx = Math.min(config.BORDER_GAP_DEG, shortEdgeDegrees * 0.08) * pixelsPerDegree;

      const boxWidth = bounds.right - bounds.left;
      const boxHeight = bounds.bottom - bounds.top;
      scratchTextContext.clearRect(0, 0, boxWidth, boxHeight);
      scratchTextContext.save();
      scratchTextContext.translate(-bounds.left, -bounds.top);
      scratchTextContext.direction = textDirection(script);
      scratchTextContext.textAlign = 'center';
      scratchTextContext.textBaseline = 'middle';
      scratchTextContext.fillStyle = TEXT_COLOR;
      const wave = countryWave(cluster);
      // Land is hidden at the start and fades in per country while its words
      // land (blue channel, see landRevealValue). Drawn before the clip, with
      // a stroke, so the fill texture's anti-aliased coastline is covered;
      // red/green keep the background order, so only blue blends at edges.
      const landBlue = landRevealValue(LAND_REVEAL_START + wave * WAVE_SPAN);
      revealContext.fillStyle = revealContext.strokeStyle =
        revealColor(REVEAL_BACKGROUND_ORDER, landBlue);
      revealContext.lineWidth = 3;
      revealContext.beginPath();
      for (const component of cluster.components) {
        geoPath.context(revealContext)(component.feature);
      }
      revealContext.fill('evenodd');
      revealContext.stroke();
      revealContext.save();
      clipToCluster(revealContext, cluster, geoPath);

      const random = seededRandom(`${code}:${clusterIndex}`);
      let anchorX = projection(clusterAnchor.anchor)[0];
      if (anchorX < bounds.left) anchorX += width;
      const anchorY = projection(clusterAnchor.anchor)[1];
      const rows = createRows(bounds, anchorY, floorFontDeg, ceilingFontDeg, height, ink,
        random);

      let stageStartedAt = performance.now();
      const largestRowPx = Math.max(...rows.map(row => row.fontDeg)) * pixelsPerDegree;
      const stamp = getStamp(stamps, phrase, script,
        Math.ceil(largestRowPx * (1 + config.FONT_JITTER)));
      timings.stampsMs += performance.now() - stageStartedAt;
      timings.stampCount = stamps.size;

      const partAreas = cluster.components.map(component =>
        geoArea(component.feature) * pixelAreaPerSteradian);
      const clusterArea = partAreas.reduce((sum, area) => sum + area, 0);
      const clusterFlag = flag && {
        ...flag,
        box: flagBox(cluster, partAreas, bounds, width, height)
      };
      const clusterMetrics = {
        cluster: clusterIndex,
        rowCount: rows.length,
        wordCount: 0,
        phraseCount: 0,
        fontRangeDeg: [floorFontDeg, ceilingFontDeg],
        shortEdgeDeg: Number(shortEdgeDegrees.toFixed(3)),
        tiny,
        coveragePercent: 0
      };
      let clusterTextArea = 0;

      for (const row of rows) {
        const rowStartedAt = performance.now();
        const rowResult = await drawRow({
          row,
          code,
          cluster,
          anchorComponent,
          anchorX,
          bounds,
          phrase,
          phraseWords,
          script,
          stamp,
          atlasKey,
          language,
          projection,
          width,
          height,
          textContext: scratchTextContext,
          revealContext,
          textColor,
          landBlue,
          flag: clusterFlag,
          gapPx,
          wordMinVisible,
          random,
          countryWave: wave,
          flightSampler,
          slice,
          timings
        });
        clusterMetrics.phraseCount += rowResult.visiblePhrases;
        clusterMetrics.wordCount += rowResult.visibleWords;
        clusterTextArea += rowResult.textArea;
        timings.rowsMs += performance.now() - rowStartedAt;
        await slice.check();
      }

      stageStartedAt = performance.now();
      applyPolygonMask(scratchTextContext, cluster, geoPath, boxWidth, boxHeight,
        bounds.right > width ? width : 0, gapPx, textColor, clusterFlag, bounds);
      timings.maskMs += performance.now() - stageStartedAt;
      stageStartedAt = performance.now();
      scratchTextContext.restore();
      revealContext.restore();
      compositeCluster(textContext, scratchText, bounds, width);
      timings.compositeMs += performance.now() - stageStartedAt;

      clusterMetrics.coveragePercent = clusterArea
        ? Math.min(100, clusterTextArea / clusterArea * 100)
        : 0;
      countryMetrics.rowCount += clusterMetrics.rowCount;
      countryMetrics.wordCount += clusterMetrics.wordCount;
      countryMetrics.phraseCount += clusterMetrics.phraseCount;
      textArea += clusterTextArea;
      countryMetrics.clusters.push(clusterMetrics);
      await slice.check();
    }

    countryMetrics.maxFontDeg = clusters.length
      ? baseFontTotal / clusters.length
      : 0;
    countryMetrics.coveragePercent = areaSum
      ? Math.min(100, textArea / areaSum * 100)
      : 0;
    totalWords += countryMetrics.wordCount;
    totalPhrases += countryMetrics.phraseCount;
    countries.push(countryMetrics);
  }

  slice.label = 'flights';
  const flightsStartedAt = performance.now();
  const flights = await selectFlights(flightSampler.items, {
    projection, width, height, atlasUvs, atlasMetrics, slice
  });
  timings.flightsMs = performance.now() - flightsStartedAt;
  const flightsByCode = new Map();
  for (const flight of flights) {
    flightsByCode.set(flight.code, (flightsByCode.get(flight.code) || 0) + 1);
  }
  for (const country of countries) {
    country.flightSpriteCount = flightsByCode.get(country.code) || 0;
  }
  slice.finish();
  scratchText.width = scratchText.height = 0;

  const byWordCount = [...countries].sort((a, b) =>
    b.wordCount - a.wordCount || a.code.localeCompare(b.code));
  const report = {
    version: 5,
    placement: 'Runtime bbox clusters masked by country polygons (random row sizes, stamped, ' +
      'tight rows, flag-filled)',
    excludedCountries: ['AQ'],
    clusterGapDegrees: config.CLUSTER_GAP_DEG,
    fontRangeDegrees: { ...config.FONT_RANGE_DEG },
    fontMaxShortEdgeFraction: config.FONT_MAX_SHORT_EDGE_FRACTION,
    minimumReadableDegrees: Number(minimumReadableDeg.toFixed(3)),
    tinyClusterDegrees: config.TINY_CLUSTER_DEG,
    tinyReadableDegrees: Number(tinyReadableDeg.toFixed(3)),
    rowGapEm: config.ROW_GAP_EM,
    wordGapEm: config.WORD_GAP_EM,
    fontJitter: config.FONT_JITTER,
    flagCountries: countries.filter(country => country.flag).length,
    flagExcluded: [...(config.FLAG_EXCLUDE || [])],
    totalCountries: countries.length,
    totalClusters: countries.reduce((sum, item) => sum + item.clusterCount, 0),
    totalRows: countries.reduce((sum, item) => sum + item.rowCount, 0),
    totalWords,
    totalPhrases,
    flightSpriteCount: flights.length,
    flightCandidatesSeen: flightSampler.seen,
    countriesWithoutText: countries
      .filter(country => country.wordCount === 0)
      .map(({ code, name }) => ({ code, name })),
    countries,
    top15ByWordCount: byWordCount.slice(0, 15),
    least15ByWordCount: byWordCount.slice(-15).reverse()
  };
  report.timings = roundTimings(timings);
  return { flights, report, grouped };
}

async function drawRow({
  row,
  code,
  cluster,
  anchorComponent,
  anchorX,
  bounds,
  phrase,
  phraseWords,
  script,
  stamp,
  atlasKey,
  language,
  projection,
  width,
  height,
  textContext,
  revealContext,
  textColor,
  landBlue,
  flag,
  gapPx,
  wordMinVisible,
  random,
  countryWave: wave,
  flightSampler,
  slice,
  timings
}) {
  const rowLat = yToLat(row.y, height);
  const latStretch = Math.min(config.MAX_LAT_STRETCH,
    1 / Math.max(0.2, Math.cos(rowLat * Math.PI / 180)));
  const fontPx = row.fontDeg * height / 180;
  const wordGap = fontPx * config.WORD_GAP_EM;
  const rowScale = fontPx / stamp.fontPx;
  const phraseWidth = stamp.width * rowScale;
  const phraseHeight = stamp.inkHeight * rowScale;
  // Generous (a full em each way): only used to pick the parts near this row.
  const rowLatTop = yToLat(row.y - fontPx, height);
  const rowLatBottom = yToLat(row.y + fontPx, height);
  const rowComponents = cluster.components.filter(component =>
    component.bounds.maxLat >= rowLatBottom && component.bounds.minLat <= rowLatTop);
  const wraps = bounds.right > width;
  // Polygon crossings along SHARE_ROWS latitudes of this row, computed once,
  // so each word's visible share costs only binary searches.
  const scanlines = [];
  for (let sample = 0; sample < SHARE_ROWS; sample++) {
    scanlines.push(scanlineCrossings(rowComponents,
      yToLat(row.y + ((sample + 0.5) / SHARE_ROWS - 0.5) * phraseHeight, height)));
  }

  // Words are laid side by side with their real (jittered) widths, so the
  // gap between two words is always WORD_GAP_EM. The anchor row starts at
  // the anchor word, the other rows at a random, alternating offset. Every
  // word that overlaps the bbox is laid out, not only those whose center is
  // inside it; otherwise the bbox edges stay empty after masking.
  const nominalAdvance = (phraseWidth + wordGap) * latStretch;
  let anchor = null;
  if (row.anchor) {
    // The anchor word is shrunk until it is fully inside: at least one
    // whole word per cluster. It is the only text shaped per draw.
    const text = anchorWord(phrase);
    const fontDeg = fitAnchorFont(text, row.fontDeg, anchorComponent,
      anchorX, row.y, latStretch, height, script, gapPx);
    textContext.font = canvasFont(script, fontDeg * height / 180);
    const metrics = textContext.measureText(text);
    anchor = {
      text,
      font: textContext.font,
      width: metrics.width,
      height: Math.max(1, metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent)
    };
  }
  const originX = row.anchor
    ? anchorX
    : anchorX + modulo(random() * nominalAdvance +
      (row.index % 2 ? nominalAdvance / 2 : 0), nominalAdvance);
  const jitter = () => 1 + (random() * 2 - 1) * config.FONT_JITTER;
  const firstScale = anchor ? 1 : jitter();
  const first = {
    x: originX,
    scale: firstScale,
    width: anchor ? anchor.width : phraseWidth * firstScale,
    stagger: random(),
    isAnchor: Boolean(anchor)
  };
  const slots = [first];
  for (const direction of [1, -1]) {
    let previous = first;
    while (true) {
      const scale = jitter();
      const wordWidth = phraseWidth * scale;
      const x = previous.x + direction *
        (previous.width / 2 + wordGap + wordWidth / 2) * latStretch;
      if (direction > 0 && x - wordWidth / 2 * latStretch > bounds.right) break;
      if (direction < 0 && x + wordWidth / 2 * latStretch < bounds.left) break;
      previous = { x, scale, width: wordWidth, stagger: random(), isAnchor: false };
      slots.push(previous);
    }
  }

  let placements = 0;
  let visiblePhrases = 0;
  let visibleWords = 0;
  let textArea = 0;

  for (const slot of slots) {
    const { x, isAnchor, stagger } = slot;
    const inlineScale = slot.scale;
    if (!isAnchor && !cellTouchesComponents(rowComponents, x,
      (slot.width + wordGap) * latStretch, width)) {
      continue;
    }
    let drawText = phrase;
    let drawWidth = slot.width;
    let drawHeight = phraseHeight * inlineScale;
    const geographicCenter = [xToLon(x, width), rowLat];
    const centerComponent = findContainingComponent(cluster, geographicCenter);
    if (!isAnchor && visibleShare(scanlines, x, drawWidth * latStretch, width) <
        wordMinVisible) {
      continue;
    }
    if (isAnchor) {
      drawText = anchor.text;
      drawHeight = anchor.height;
      textContext.font = anchor.font;
      textContext.setTransform(latStretch, 0, 0, 1, x - bounds.left, row.y - bounds.top);
      textContext.fillText(drawText, 0, 0);
    } else {
      // Pre-rendered phrase, scaled per word: no text shaping per word.
      const scale = rowScale * inlineScale;
      textContext.setTransform(latStretch * scale, 0, 0, scale,
        x - bounds.left, row.y - bounds.top);
      textContext.drawImage(stamp.canvas, -stamp.originX, -stamp.originY);
    }
    timings.drawnPhrases++;

    const delay = WORD_DELAY_START + wave * WAVE_SPAN + stagger * WORD_STAGGER;
    const duration = 0.18;
    const revealProgress = Math.min(0.99, delay + duration + 0.015);
    const revealOrder = Math.min(65535, Math.floor(revealProgress * 65535));
    revealContext.fillStyle = revealColor(revealOrder, landBlue);
    const revealWidth = drawWidth * latStretch * (1 + REVEAL_PAD);
    const revealHeight = drawHeight * (1 + 2 * REVEAL_PAD);
    revealContext.fillRect(x - revealWidth / 2, row.y - revealHeight / 2,
      revealWidth, revealHeight);
    if (wraps) {
      revealContext.fillRect(x - width - revealWidth / 2, row.y - revealHeight / 2,
        revealWidth, revealHeight);
    }

    if (centerComponent) {
      visiblePhrases++;
      visibleWords += isAnchor ? 1 : phraseWords;
      textArea += drawWidth * drawHeight * latStretch *
        Math.max(0.05, Math.cos(rowLat * Math.PI / 180));
      if (!isAnchor && angularDistance(geographicCenter, config.START_VIEW) <
          FLIGHT_VISIBLE_DEGREES) {
        flightSampler.offer({
          code,
          component: centerComponent,
          x,
          y: row.y,
          lon: geographicCenter[0],
          lat: rowLat,
          text: drawText,
          language: language.code,
          script,
          atlasKey,
          color: textColor,
          flag,
          bounds,
          gapPx,
          delay,
          duration,
          latStretch,
          widthPx: drawWidth * latStretch,
          heightPx: drawHeight
        });
      }
    }
    placements++;
    if (placements % 16 === 0) await slice.check();
  }

  // Back to the cluster's bbox translation, which the polygon mask relies on.
  textContext.setTransform(1, 0, 0, 1, -bounds.left, -bounds.top);
  return { placements, visiblePhrases, visibleWords, textArea };
}

// The phrase is shaped once per (phrase, script, pixel size) into a small
// canvas; cells then draw it with drawImage, which is far cheaper than
// fillText for thousands of complex-script phrases.
function getStamp(stamps, phrase, script, fontPx) {
  const key = `${script}\u0000${phrase}\u0000${fontPx}`;
  let stamp = stamps.get(key);
  if (stamp) return stamp;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  const font = canvasFont(script, fontPx);
  context.font = font;
  context.direction = textDirection(script);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const metrics = context.measureText(phrase);
  const pad = Math.ceil(fontPx * 0.15) + 2;
  const left = Math.ceil(Math.max(metrics.actualBoundingBoxLeft, metrics.width / 2)) + pad;
  const right = Math.ceil(Math.max(metrics.actualBoundingBoxRight, metrics.width / 2)) + pad;
  const up = Math.ceil(metrics.actualBoundingBoxAscent) + pad;
  const down = Math.ceil(metrics.actualBoundingBoxDescent) + pad;
  canvas.width = left + right;
  canvas.height = up + down;
  context.font = font;
  context.direction = textDirection(script);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = TEXT_COLOR;
  context.fillText(phrase, left, up);
  stamp = {
    canvas,
    fontPx,
    originX: left,
    originY: up,
    width: metrics.width,
    inkHeight: Math.max(1, metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent)
  };
  stamps.set(key, stamp);
  return stamp;
}

function createReservoir(size, random) {
  const items = [];
  return {
    items,
    seen: 0,
    offer(item) {
      this.seen++;
      if (items.length < size) {
        items.push(item);
        return;
      }
      const index = Math.floor(random() * this.seen);
      if (index < size) items[index] = item;
    }
  };
}

async function selectFlights(candidates, { projection, width, height, atlasUvs, atlasMetrics, slice }) {
  const flights = [];
  for (const [index, candidate] of candidates.entries()) {
    if (flights.length >= MAX_FLIGHT_SPRITES) break;
    if (isFullyInside(candidate.component, candidate.x, candidate.y,
      candidate.widthPx + 2 * candidate.gapPx, candidate.heightPx + 2 * candidate.gapPx,
      width, height)) {
      const metrics = atlasMetrics.get(candidate.atlasKey);
      flights.push({
        ...flagUvs(candidate, metrics),
        code: candidate.code,
        text: candidate.text,
        language: candidate.language,
        script: candidate.script,
        atlasKey: candidate.atlasKey,
        atlasUv: atlasUvs.get(candidate.atlasKey),
        color: candidate.color,
        lat: candidate.lat,
        lon: candidate.lon,
        delay: candidate.delay,
        duration: candidate.duration,
        angle: 0,
        latStretch: candidate.latStretch,
        widthPx: candidate.widthPx,
        heightPx: candidate.heightPx,
        textureWidth: width,
        textureHeight: height,
        atlasTextWidth: metrics.width,
        atlasTextHeight: metrics.height
      });
    }
    if (index % 64 === 0) await slice.check();
  }
  return flights;
}

// The sprite quad (sized like flightSprites.js: the atlas cell scaled to the
// word) is mapped onto the same part of the cluster's flag that fills the
// word in the texture, so a sprite lands in the colors it will become.
// flagCell clamps sampling to this flag's cell of the atlas.
const SPRITE_CELL = [448, 128];

function flagUvs(candidate, metrics) {
  const { flag } = candidate;
  if (!flag) return { flagUv: [0, 0, 0, 0], flagCell: [-1, -1, -1, -1] };
  const { rect, atlas, box } = flag;
  // Same box the texture used for this word (see applyPolygonMask).
  const bounds = candidate.x >= box.left && candidate.x <= box.right &&
    candidate.y >= box.top && candidate.y <= box.bottom
    ? box
    : candidate.bounds;
  const quadWidth = candidate.widthPx * SPRITE_CELL[0] / metrics.width;
  const quadHeight = candidate.heightPx * SPRITE_CELL[1] / metrics.height;
  const boxWidth = bounds.right - bounds.left;
  const boxHeight = bounds.bottom - bounds.top;
  const left = (candidate.x - quadWidth / 2 - bounds.left) / boxWidth;
  const top = (candidate.y - quadHeight / 2 - bounds.top) / boxHeight;
  return {
    flagUv: [
      (rect.x + left * rect.width) / atlas.width,
      (rect.y + top * rect.height) / atlas.height,
      quadWidth / boxWidth * rect.width / atlas.width,
      quadHeight / boxHeight * rect.height / atlas.height
    ],
    flagCell: [
      (rect.x + 0.5) / atlas.width,
      (rect.y + 0.5) / atlas.height,
      (rect.x + rect.width - 0.5) / atlas.width,
      (rect.y + rect.height - 0.5) / atlas.height
    ]
  };
}

// Rows are stacked outward from the anchor row, each with its own random
// size. Rows are centered on the 'middle' baseline, so the step between two
// rows is the lower row's ascent plus the upper row's descent (measured ink,
// with room for the per-word size jitter) plus ROW_GAP_EM: tight, never
// overlapping.
function createRows(bounds, anchorY, floorFontDeg, ceilingFontDeg, height, ink, random) {
  const rows = [];
  const randomFont = () => floorFontDeg + random() * (ceilingFontDeg - floorFontDeg);
  const anchorFontDeg = randomFont();
  rows.push({ y: anchorY, fontDeg: anchorFontDeg, index: 0, anchor: true });

  for (const direction of [-1, 1]) {
    let y = anchorY;
    let previousFontDeg = anchorFontDeg;
    let index = 1;
    while (true) {
      const fontDeg = randomFont();
      const grow = 1 + config.FONT_JITTER;
      const [previousSide, side] = direction > 0
        ? [ink.descent, ink.ascent]
        : [ink.ascent, ink.descent];
      y += direction * height / 180 * ((previousFontDeg * previousSide + fontDeg * side) * grow +
        (previousFontDeg + fontDeg) / 2 * config.ROW_GAP_EM);
      previousFontDeg = fontDeg;
      const halfRow = fontDeg * height / 180 * Math.max(ink.ascent, ink.descent) * grow;
      if (y < bounds.top - halfRow || y > bounds.bottom + halfRow) break;
      rows.push({ y, fontDeg, index, anchor: false });
      index++;
    }
  }
  return rows.sort((a, b) => a.y - b.y);
}

// Box (texture px, in the cluster's unwrapped frame) of the cluster's main
// parts, clamped to the cluster box.
function flagBox(cluster, partAreas, bounds, width, height) {
  const largest = Math.max(...partAreas);
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  cluster.components.forEach((component, index) => {
    if (partAreas[index] < largest * FLAG_MAIN_PART_SHARE) return;
    const shift = component.clusterShift;
    minLon = Math.min(minLon, component.bounds.minLon + shift);
    maxLon = Math.max(maxLon, component.bounds.maxLon + shift);
    minLat = Math.min(minLat, component.bounds.minLat);
    maxLat = Math.max(maxLat, component.bounds.maxLat);
  });
  return {
    left: clamp(lonToX(minLon, width), bounds.left, bounds.right),
    right: clamp(lonToX(maxLon, width), bounds.left, bounds.right),
    top: clamp(latToY(maxLat, height), bounds.top, bounds.bottom),
    bottom: clamp(latToY(minLat, height), bounds.top, bounds.bottom)
  };
}

// wrapOffset > 0 when the cluster's box runs past the texture's right edge
// (antimeridian): d3 draws the eastern part at the left edge, so the path is
// added a second time one texture width to the right. After the mask, a
// stroke along every edge clears the border seam and the remaining glyph
// pixels are tinted with the country color.
function applyPolygonMask(context, cluster, geoPath, boxWidth, boxHeight, wrapOffset,
  gapPx, color, flag, bounds) {
  // destination-in touches every pixel inside the clip, so limit it to this
  // cluster's box instead of the whole (largest-cluster sized) scratch canvas.
  const transform = context.getTransform();
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.beginPath();
  context.rect(0, 0, boxWidth, boxHeight);
  context.clip();
  context.globalCompositeOperation = 'destination-in';
  context.fillStyle = '#fff';
  context.beginPath();
  for (const offset of wrapOffset ? [0, wrapOffset] : [0]) {
    context.setTransform(transform.translate(offset, 0));
    for (const component of cluster.components) {
      geoPath.context(context)(component.feature);
    }
  }
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fill('evenodd');
  if (gapPx > 0) {
    context.globalCompositeOperation = 'destination-out';
    context.lineWidth = gapPx * 2;
    context.lineJoin = 'round';
    context.strokeStyle = '#fff';
    context.stroke();
  }
  // The glyphs are the mask: source-atop recolors only what survived the
  // polygon mask and seam, keeping its (anti-aliased) alpha. The flag is
  // drawn over the whole cluster box first, then over its main parts' box.
  if (flag) {
    const { rect, box } = flag;
    context.globalCompositeOperation = 'source-atop';
    context.drawImage(flag.image, rect.x, rect.y, rect.width, rect.height,
      0, 0, boxWidth, boxHeight);
    if (box.left > bounds.left || box.top > bounds.top ||
        box.right < bounds.right || box.bottom < bounds.bottom) {
      context.drawImage(flag.image, rect.x, rect.y, rect.width, rect.height,
        box.left - bounds.left, box.top - bounds.top,
        box.right - box.left, box.bottom - box.top);
    }
  } else {
    context.globalCompositeOperation = 'source-in';
    context.fillStyle = color;
    context.fillRect(0, 0, boxWidth, boxHeight);
  }
  context.restore();
}

function compositeCluster(target, scratch, bounds, width) {
  const boxWidth = bounds.right - bounds.left;
  const boxHeight = bounds.bottom - bounds.top;
  const eastWidth = Math.min(boxWidth, width - bounds.left);
  target.drawImage(scratch, 0, 0, eastWidth, boxHeight,
    bounds.left, bounds.top, eastWidth, boxHeight);
  if (boxWidth > eastWidth) {
    target.drawImage(scratch, eastWidth, 0, boxWidth - eastWidth, boxHeight,
      0, bounds.top, boxWidth - eastWidth, boxHeight);
  }
}

function clipToCluster(context, cluster, geoPath) {
  context.beginPath();
  for (const component of cluster.components) {
    geoPath.context(context)(component.feature);
  }
  context.clip('evenodd');
}

// Linear equirectangular mapping. Unlike projection(), it does not wrap
// longitudes, so a cluster crossing the antimeridian (maxLon > 180) gets a
// box that runs past the right edge instead of spanning the whole texture.
function projectBounds(bounds, width, height) {
  return {
    left: Math.floor(Math.max(0, lonToX(bounds.minLon, width))),
    top: Math.floor(clamp(latToY(bounds.maxLat, height), 0, height)),
    right: Math.ceil(Math.min(2 * width, lonToX(bounds.maxLon, width))),
    bottom: Math.ceil(clamp(latToY(bounds.minLat, height), 0, height))
  };
}

function lonToX(lon, width) {
  return (lon + 180) / 360 * width;
}

function latToY(lat, height) {
  return (90 - lat) / 180 * height;
}

function xToLon(x, width) {
  return x / width * 360 - 180;
}

function yToLat(y, height) {
  return 90 - y / height * 180;
}

let measureContext = null;

// Ink extent above and below the 'middle' baseline, per em.
function inkRatios(text, script) {
  measureContext ||= document.createElement('canvas').getContext('2d');
  measureContext.font = canvasFont(script, 100);
  measureContext.textBaseline = 'middle';
  const metrics = measureContext.measureText(text);
  measureContext.textBaseline = 'alphabetic';
  return {
    ascent: Math.max(0.3, metrics.actualBoundingBoxAscent / 100),
    descent: Math.max(0.3, metrics.actualBoundingBoxDescent / 100)
  };
}

function fitAnchorFont(text, rowFontDeg, component, x, y, stretch, height, script, gapPx) {
  measureContext ||= document.createElement('canvas').getContext('2d');
  const context = measureContext;
  const width = height * 2;
  // Text extents scale linearly with the font size, so measure once and scale.
  context.font = canvasFont(script, rowFontDeg * height / 180);
  const metrics = context.measureText(text);
  const baseWidth = metrics.width * stretch;
  const baseHeight = Math.max(1, metrics.actualBoundingBoxAscent +
    metrics.actualBoundingBoxDescent);
  for (let fontDeg = rowFontDeg; fontDeg >= 0.15; fontDeg *= 0.9) {
    const scale = fontDeg / rowFontDeg;
    // Inflated by the seam, so the anchor word is not clipped by it either.
    if (isFullyInside(component, x, y, baseWidth * scale + 2 * gapPx,
      baseHeight * scale + 2 * gapPx, width, height)) {
      return fontDeg;
    }
  }
  return 0.15;
}

function isFullyInside(component, x, y, boxWidth, boxHeight, width, height) {
  const halfWidth = boxWidth / 2;
  const halfHeight = boxHeight / 2;
  return [
    [x - halfWidth, y - halfHeight],
    [x + halfWidth, y - halfHeight],
    [x - halfWidth, y + halfHeight],
    [x + halfWidth, y + halfHeight]
  ].every(([pointX, pointY]) =>
    componentContains(component, [xToLon(pointX, width), yToLat(pointY, height)]));
}

// Cells whose longitude span misses every polygon part crossing this row
// would be masked away entirely, so they are not drawn at all.
function cellTouchesComponents(components, x, cellWidth, width) {
  if (!components.length) return false;
  const west = xToLon(x - cellWidth / 2, width);
  const east = xToLon(x + cellWidth / 2, width);
  return components.some(component =>
    component.bounds.maxLon + component.clusterShift >= west &&
    component.bounds.minLon + component.clusterShift <= east);
}

const SHARE_COLUMNS = 5;
const SHARE_ROWS = 3;

function visibleShare(scanlines, x, boxWidth, width) {
  let inside = 0;
  for (const crossings of scanlines) {
    if (!crossings.length) continue;
    for (let column = 0; column < SHARE_COLUMNS; column++) {
      const lon = xToLon(x + ((column + 0.5) / SHARE_COLUMNS - 0.5) * boxWidth, width);
      if (insideScanline(crossings, lon)) inside++;
    }
  }
  return inside / (SHARE_COLUMNS * SHARE_ROWS);
}

// Sorted longitudes (in the cluster's frame) where a latitude line crosses
// the parts' rings; same even-odd rule as planarContains.
function scanlineCrossings(components, lat) {
  const crossings = [];
  for (const component of components) {
    if (lat < component.bounds.minLat || lat > component.bounds.maxLat) continue;
    const shift = component.clusterShift;
    for (const ring of component.planarRings) {
      for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
        const [x1, y1] = ring[index];
        const [x2, y2] = ring[previous];
        if ((y1 > lat) !== (y2 > lat)) {
          crossings.push((x2 - x1) * (lat - y1) / (y2 - y1) + x1 + shift);
        }
      }
    }
  }
  return Float64Array.from(crossings).sort();
}

function insideScanline(crossings, lon) {
  let low = 0;
  let high = crossings.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (crossings[middle] < lon) low = middle + 1;
    else high = middle;
  }
  return (low & 1) === 1;
}

function findContainingComponent(cluster, point) {
  return cluster.components.find(component => componentContains(component, point)) || null;
}

function anchorWord(phrase) {
  return phrase.trim().split(/\s+/u)[0] || phrase;
}

function canvasFont(script, fontPx) {
  return `600 ${fontPx}px "Love-${script}", "Love-Latn-Vi", "Noto Sans", sans-serif`;
}

function textDirection(script) {
  return script === 'Arab' || script === 'Hebr' || script === 'Thaa' ? 'rtl' : 'ltr';
}

function countWords(text) {
  let count = 0;
  for (const segment of REPORT_WORDS.segment(text)) {
    if (segment.isWordLike) count++;
  }
  return count || (text.trim() ? 1 : 0);
}

function angularDistance([lonA, latA], { lon: lonB, lat: latB }) {
  const radians = Math.PI / 180;
  const deltaPhi = (latB - latA) * radians;
  const deltaLambda = (((lonB - lonA + 540) % 360) - 180) * radians;
  const haversine = Math.sin(deltaPhi / 2) ** 2 +
    Math.cos(latA * radians) * Math.cos(latB * radians) * Math.sin(deltaLambda / 2) ** 2;
  return 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)) / radians;
}

// 0 at the start view (Turkey), 1 at 90 degrees or more away.
function countryWave(cluster) {
  const center = geoCentroid(cluster.components[0].feature);
  return Math.min(1, angularDistance(center, config.START_VIEW) / 90);
}

function fallbackLanguage() {
  return { code: null, script: 'Latn', text: '♥' };
}

function seededRandom(value) {
  let seed = 0x811c9dc5;
  for (const character of value) {
    seed = Math.imul(seed ^ character.charCodeAt(0), 0x01000193);
  }
  return () => {
    seed += 0x6d2b79f5;
    let result = seed;
    result = Math.imul(result ^ result >>> 15, result | 1);
    result ^= result + Math.imul(result ^ result >>> 7, result | 61);
    return ((result ^ result >>> 14) >>> 0) / 4294967296;
  };
}

// Red/green: 16-bit word reveal order. Blue: 0 = no land (ocean), 128..255
// = land that fades in at progress (blue - 128) / 127; values in between
// only occur at the anti-aliased outer edge of a land stroke, over ocean.
export function revealColor(order, landBlue = 0) {
  return `rgb(${Math.floor(order / 256)},${order % 256},${landBlue})`;
}

export function landRevealValue(progress) {
  return 128 + Math.round(clamp(progress, 0, 1) * 127);
}

function modulo(value, divisor) {
  return ((value % divisor) + divisor) % divisor;
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function createSlicer(timings) {
  let startedAt = performance.now();
  const close = () => {
    const duration = performance.now() - startedAt;
    if (duration > timings.longestSliceMs) {
      timings.longestSliceMs = duration;
      timings.longestSliceAt = slicer.label;
    }
  };
  const slicer = {
    label: null,
    async check() {
      if (performance.now() - startedAt < SLICE_BUDGET_MS) return;
      close();
      const waitStartedAt = performance.now();
      await yieldToEventLoop();
      timings.yieldWaitMs += performance.now() - waitStartedAt;
      timings.yieldCount++;
      startedAt = performance.now();
    },
    finish: close
  };
  return slicer;
}

function roundTimings(timings) {
  return Object.fromEntries(Object.entries(timings).map(([key, value]) =>
    [key, typeof value === 'number' ? Number(value.toFixed(1)) : value]));
}

// A macrotask yield lets the browser render a frame and handle input without
// waiting a full animation frame when nothing needs painting.
export function yieldToEventLoop() {
  if (globalThis.scheduler?.yield) return globalThis.scheduler.yield();
  return new Promise(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });
}
