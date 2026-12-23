import isoCountries from 'i18n-iso-countries';
import { geoContains } from 'd3-geo';

export function countryCodeForFeature(feature) {
  let code = isoCountries.numericToAlpha2(String(feature.id).padStart(3, '0'));
  if (code === 'IL') code = 'PS';
  if (!code) {
    const name = String(feature.properties?.name || '').toLowerCase();
    if (/kosovo/.test(name)) code = 'XK';
    if (/somaliland/.test(name)) code = 'SO';
    // Northern Cyprus is its own area; it has no
    // ISO code, XC is a user-assigned one (config.EXTRA_COUNTRIES).
    if (/n\. cyprus|north cyprus/.test(name)) code = 'XC';
  }
  return code;
}

export function polygonComponents(features) {
  const components = [];
  for (const [featureIndex, feature] of features.entries()) {
    const geometry = feature.geometry;
    if (geometry.type === 'Polygon') {
      components.push(createComponent(feature, featureIndex, 0, geometry.coordinates));
    } else if (geometry.type === 'MultiPolygon') {
      geometry.coordinates.forEach((coordinates, componentIndex) => {
        components.push(createComponent(
          feature,
          featureIndex,
          componentIndex,
          coordinates
        ));
      });
    }
  }
  return components;
}

export function groupPolygonComponents(components, gapDegrees) {
  const byCountry = new Map();
  for (const component of components) {
    if (!component.code) continue;
    if (!byCountry.has(component.code)) byCountry.set(component.code, []);
    byCountry.get(component.code).push(component);
  }

  const groups = new Map();
  for (const [code, countryComponents] of byCountry) {
    const parents = countryComponents.map((_, index) => index);
    const find = index => {
      while (parents[index] !== index) {
        parents[index] = parents[parents[index]];
        index = parents[index];
      }
      return index;
    };
    // Pairwise (at most ~150 parts per country) so that parts on both sides
    // of the antimeridian are compared across it.
    for (let first = 0; first < countryComponents.length; first++) {
      for (let second = first + 1; second < countryComponents.length; second++) {
        if (wrappedBoundsGap(countryComponents[first].bounds,
          countryComponents[second].bounds) <= gapDegrees) {
          const rootFirst = find(first);
          const rootSecond = find(second);
          if (rootFirst !== rootSecond) parents[rootSecond] = rootFirst;
        }
      }
    }

    const clusters = new Map();
    for (const [index, component] of countryComponents.entries()) {
      const root = find(index);
      if (!clusters.has(root)) clusters.set(root, []);
      clusters.get(root).push(component);
    }
    groups.set(code, [...clusters.values()].map(clusterComponents => ({
      code,
      components: clusterComponents,
      bounds: circularClusterBounds(clusterComponents)
    })));
  }
  return groups;
}

export function polylabelForComponent(component, precision = 0.12) {
  return polylabelDetails(component, precision).point;
}

// The pole of inaccessibility and its distance to the nearest edge (degrees
// of latitude; longitudes are scaled by cos(latitude)): the radius of the
// largest circle that fits inside the part.
export function polylabelDetails(component, precision = 0.12) {
  const { point: [lon, lat], distance } = polylabelPlanar(component, precision);
  return { point: [((lon + 540) % 360) - 180, lat], radius: Math.max(0, distance) };
}

function polylabelPlanar(component, precision) {
  const rings = component.planarRings;
  const latitudeCenter = (component.bounds.minLat + component.bounds.maxLat) / 2;
  const longitudeScale = Math.max(
    0.05,
    Math.cos(latitudeCenter * Math.PI / 180)
  );
  const projectedRings = rings.map(ring => ring.map(([lon, lat]) => [
    lon * longitudeScale,
    lat
  ]));
  const bounds = projectedRings.flat().reduce((result, [x, y]) => ({
    minX: Math.min(result.minX, x),
    minY: Math.min(result.minY, y),
    maxX: Math.max(result.maxX, x),
    maxY: Math.max(result.maxY, y)
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  const size = Math.min(width, height);
  if (!(size > 0)) {
    return {
      point: [
        (bounds.minX + bounds.maxX) / (2 * longitudeScale),
        (bounds.minY + bounds.maxY) / 2
      ],
      distance: 0
    };
  }
  const tolerance = Math.min(precision, size / 8);

  const heap = new MaxHeap();
  const half = size / 2;
  for (let x = bounds.minX; x < bounds.maxX; x += size) {
    for (let y = bounds.minY; y < bounds.maxY; y += size) {
      heap.push(makeCell(x + half, y + half, half, projectedRings));
    }
  }
  let best = makeCell(
    (bounds.minX + bounds.maxX) / 2,
    (bounds.minY + bounds.maxY) / 2,
    0,
    projectedRings
  );
  let iterations = 0;
  while (heap.size) {
    const cell = heap.pop();
    if (cell.distance > best.distance) best = cell;
    if (cell.maximum - best.distance <= tolerance) continue;
    const nextHalf = cell.half / 2;
    for (const offsetX of [-nextHalf, nextHalf]) {
      for (const offsetY of [-nextHalf, nextHalf]) {
        heap.push(makeCell(
          cell.x + offsetX,
          cell.y + offsetY,
          nextHalf,
          projectedRings
        ));
      }
    }
    iterations++;
    if (iterations > 200000) {
      throw new Error(`Polylabel did not converge for ${component.code}`);
    }
  }

  return { point: [best.x / longitudeScale, best.y], distance: best.distance };
}

function createComponent(feature, featureIndex, componentIndex, coordinates) {
  // Rings that cross the antimeridian jump by ~360 deg between neighbours;
  // unwrapping them gives a continuous planar ring and a tight bbox
  // (Russia: 19..191 deg instead of -180..180).
  const planarRings = coordinates.map(unwrapRing);
  const shift = normalizingShift(planarRings[0]);
  if (shift) {
    for (const ring of planarRings) {
      for (const point of ring) point[0] += shift;
    }
  }
  const enclosesPole = planarRings.some(ring =>
    Math.abs(ring[ring.length - 1][0] - ring[0][0]) > 180);
  const bounds = planarRings.flat().reduce((result, [lon, lat]) => ({
    minLon: Math.min(result.minLon, lon),
    minLat: Math.min(result.minLat, lat),
    maxLon: Math.max(result.maxLon, lon),
    maxLat: Math.max(result.maxLat, lat)
  }), { minLon: Infinity, minLat: Infinity, maxLon: -Infinity, maxLat: -Infinity });
  const polygonFeature = {
    type: 'Feature',
    id: feature.id,
    properties: feature.properties,
    geometry: { type: 'Polygon', coordinates }
  };
  return {
    code: countryCodeForFeature(feature),
    featureIndex,
    componentIndex,
    feature: polygonFeature,
    geometry: polygonFeature.geometry,
    planarRings,
    enclosesPole,
    bounds,
    // Longitude offset (0 or 360) that places this part inside its cluster's
    // bounds; set by groupPolygonComponents.
    clusterShift: 0
  };
}

function unwrapRing(ring) {
  let offset = 0;
  return ring.map(([lon, lat], index) => {
    if (index > 0) {
      const previous = ring[index - 1][0];
      if (lon - previous > 180) offset -= 360;
      else if (lon - previous < -180) offset += 360;
    }
    return [lon + offset, lat];
  });
}

function normalizingShift(ring) {
  const minimum = Math.min(...ring.map(([lon]) => lon));
  return -360 * Math.floor((minimum + 180) / 360);
}

function wrappedBoundsGap(first, second) {
  return Math.min(...[-360, 0, 360].map(offset => boundsGap(first, {
    ...second,
    minLon: second.minLon + offset,
    maxLon: second.maxLon + offset
  })));
}

// Smallest longitude interval (possibly reaching past 180) that covers every
// part; each part records the 0/360 shift that puts it inside.
function circularClusterBounds(components) {
  let best = null;
  for (const candidate of components) {
    const start = candidate.bounds.minLon;
    let end = -Infinity;
    for (const component of components) {
      const shift = component.bounds.minLon < start ? 360 : 0;
      end = Math.max(end, component.bounds.maxLon + shift);
    }
    if (!best || end - start < best.end - best.start) best = { start, end };
  }
  const bounds = {
    minLon: best.start,
    maxLon: best.end,
    minLat: Math.min(...components.map(component => component.bounds.minLat)),
    maxLat: Math.max(...components.map(component => component.bounds.maxLat))
  };
  for (const component of components) {
    component.clusterShift = component.bounds.minLon < best.start ? 360 : 0;
  }
  return bounds;
}

function boundsGap(first, second) {
  const horizontal = Math.max(
    0,
    first.minLon - second.maxLon,
    second.minLon - first.maxLon
  );
  const vertical = Math.max(
    0,
    first.minLat - second.maxLat,
    second.minLat - first.maxLat
  );
  return Math.hypot(horizontal, vertical);
}

function makeCell(x, y, half, rings) {
  const distance = signedDistance(x, y, rings);
  return { x, y, half, distance, maximum: distance + half * Math.SQRT2 };
}

function signedDistance(x, y, rings) {
  let inside = false;
  let minimumDistanceSquared = Infinity;
  for (const ring of rings) {
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
      const [x1, y1] = ring[index];
      const [x2, y2] = ring[previous];
      if ((y1 > y) !== (y2 > y) &&
          x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) {
        inside = !inside;
      }
      minimumDistanceSquared = Math.min(
        minimumDistanceSquared,
        segmentDistanceSquared(x, y, x1, y1, x2, y2)
      );
    }
  }
  const distance = Math.sqrt(minimumDistanceSquared);
  return inside ? distance : -distance;
}

function segmentDistanceSquared(x, y, x1, y1, x2, y2) {
  const deltaX = x2 - x1;
  const deltaY = y2 - y1;
  if (deltaX || deltaY) {
    const projection = Math.max(0, Math.min(1,
      ((x - x1) * deltaX + (y - y1) * deltaY) / (deltaX * deltaX + deltaY * deltaY)));
    x1 += deltaX * projection;
    y1 += deltaY * projection;
  }
  return (x - x1) ** 2 + (y - y1) ** 2;
}

class MaxHeap {
  constructor() {
    this.cells = [];
  }

  get size() {
    return this.cells.length;
  }

  push(cell) {
    let index = this.cells.push(cell) - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.cells[parent].maximum >= cell.maximum) break;
      this.cells[index] = this.cells[parent];
      index = parent;
    }
    this.cells[index] = cell;
  }

  pop() {
    const first = this.cells[0];
    const last = this.cells.pop();
    if (this.cells.length) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= this.cells.length) break;
        const child = right < this.cells.length &&
          this.cells[right].maximum > this.cells[left].maximum ? right : left;
        if (this.cells[child].maximum <= last.maximum) break;
        this.cells[index] = this.cells[child];
        index = child;
      }
      this.cells[index] = last;
    }
    return first;
  }
}

// Parts keep unwrapped planar rings (continuous across the antimeridian), so
// a point is tried at lon and lon +/- 360. The mask is filled in
// equirectangular (lon/lat-linear) space, so this planar even-odd test
// matches it and is far cheaper than spherical geoContains, which is kept
// only for rings around a pole.
export function componentContains(component, [lon, lat]) {
  const bounds = component.bounds;
  if (lat < bounds.minLat || lat > bounds.maxLat) return false;
  if (component.enclosesPole) return geoContains(component.feature, [lon, lat]);
  for (const candidate of [lon, lon + 360, lon - 360]) {
    if (candidate < bounds.minLon || candidate > bounds.maxLon) continue;
    if (planarContains(component.planarRings, candidate, lat)) return true;
  }
  return false;
}

function planarContains(rings, x, y) {
  let inside = false;
  for (const ring of rings) {
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
      const [x1, y1] = ring[index];
      const [x2, y2] = ring[previous];
      if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) {
        inside = !inside;
      }
    }
  }
  return inside;
}
