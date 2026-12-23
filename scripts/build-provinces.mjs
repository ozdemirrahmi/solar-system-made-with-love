// Provinces of Turkey for the province map.
//   node scripts/build-provinces.mjs                    builds public/data/provinces-tr.json
//   node scripts/build-provinces.mjs <admin1.geojson>   first refreshes data/provinces-tr.geojson
// The optional file is Natural Earth's ne_10m_admin_1_states_provinces.geojson
// (public domain, 40 MB, github.com/nvkelso/natural-earth-vector); only its 81
// Turkish features are kept in this repository.
import fs from 'node:fs';

const SOURCE = 'data/provinces-tr.geojson';
const OUTPUT = 'public/data/provinces-tr.json';
const COLORS = 5;
// Output coordinates are integers in 1/SCALE degrees (~110 m).
const SCALE = 1000;
// Natural Earth's name_tr, except where the province itself writes it differently.
const NAMES = { 'TR-23': 'Elazığ' };

if (process.argv[2]) {
  const world = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const features = world.features
    .filter(({ properties }) => properties.adm0_a3 === 'TUR')
    .map(({ properties, geometry }) => ({
      type: 'Feature',
      properties: {
        code: properties.iso_3166_2,
        name: NAMES[properties.iso_3166_2] ?? properties.name_tr
      },
      geometry: {
        type: 'MultiPolygon',
        coordinates: (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates)
          .map(polygon => polygon.map(ring => ring.map(point => point.map(value => Number(value.toFixed(4))))))
      }
    }))
    .sort((a, b) => a.properties.code.localeCompare(b.properties.code));
  fs.writeFileSync(SOURCE, `{"type":"FeatureCollection","features":[\n${
    features.map(feature => JSON.stringify(feature)).join(',\n')}\n]}\n`);
}

const { features } = JSON.parse(fs.readFileSync(SOURCE, 'utf8'));
if (features.length !== 81) throw new Error(`Expected 81 provinces, found ${features.length}`);

const provinces = features.map(({ properties, geometry }) => ({
  ...properties,
  polygons: geometry.coordinates.map(polygon => polygon.map(quantize))
}));
const colors = colorNeighbors(provinces);
const output = provinces.map(({ code, name, polygons }, index) => ({
  code,
  name,
  color: colors[index],
  label: labelBox(name, polygons),
  // Each ring: first point, then differences, as a flat list.
  polygons: polygons.map(polygon => polygon.map(ring => ring.flatMap(([x, y], i) =>
    i ? [x - ring[i - 1][0], y - ring[i - 1][1]] : [x, y])))
}));
fs.writeFileSync(OUTPUT, JSON.stringify({ version: 1, scale: SCALE, provinces: output }));
const sizes = output.map(({ name, label }) => [name, label[2]]).sort((a, b) => a[1] - b[1]);
console.log(`Built ${output.length} provinces, ${(fs.statSync(OUTPUT).size / 1024).toFixed(0)} KB;`,
  `smallest labels: ${sizes.slice(0, 6).map(([name, size]) => `${name} ${size}°`).join(', ')}`);

function quantize(ring) {
  const points = [];
  for (const [lon, lat] of ring) {
    const point = [Math.round(lon * SCALE), Math.round(lat * SCALE)];
    const last = points.at(-1);
    if (!last || last[0] !== point[0] || last[1] !== point[1]) points.push(point);
  }
  return points;
}

// Neighbors share border vertices; give them different shades. Provinces
// with the most neighbors pick first, each takes the least used free shade.
function colorNeighbors(list) {
  const owners = new Map();
  list.forEach(({ polygons }, index) => {
    for (const [x, y] of polygons.flat(2)) {
      const key = `${x},${y}`;
      if (!owners.has(key)) owners.set(key, new Set());
      owners.get(key).add(index);
    }
  });
  const neighbors = list.map(() => new Set());
  for (const set of owners.values()) {
    for (const a of set) for (const b of set) if (a !== b) neighbors[a].add(b);
  }
  const result = new Array(list.length).fill(-1);
  const used = new Array(COLORS).fill(0);
  for (const index of list.map((_, i) => i).sort((a, b) => neighbors[b].size - neighbors[a].size)) {
    const taken = new Set([...neighbors[index]].map(other => result[other]));
    const free = used.map((count, color) => [count, color]).filter(([, color]) => !taken.has(color));
    if (!free.length) throw new Error(`No free shade for ${list[index].name}`);
    const [, color] = free.sort((a, b) => a[0] - b[0])[0];
    result[index] = color;
    used[color]++;
  }
  return result;
}

// Largest font size (degrees of latitude) at which the name, set
// horizontally, stays inside the province, and where to center it.
function labelBox(name, polygons) {
  const main = polygons.reduce((best, polygon) => area(polygon[0]) > area(best[0]) ? polygon : best);
  const xs = main[0].map(([x]) => x);
  const ys = main[0].map(([, y]) => y);
  const [west, east, south, north] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Text box in ems, widened because a degree of longitude is shorter.
  const halfWidth = emWidth(name) / 2 / Math.cos((south + north) / 2 / SCALE * Math.PI / 180);
  const halfHeight = 0.46;
  const fits = (cx, cy, size) => {
    for (let step = 0; step <= 12; step++) {
      const t = step / 6 - 1;
      const x = cx + t * halfWidth * size;
      if (!inside(main, x, cy - halfHeight * size) || !inside(main, x, cy + halfHeight * size)) return false;
    }
    return [-1, 1].every(side => inside(main, cx + side * halfWidth * size, cy));
  };
  let best = [(west + east) / 2, (south + north) / 2, 0];
  const search = (x0, x1, y0, y1, count) => {
    for (let i = 0; i <= count; i++) {
      for (let j = 0; j <= count; j++) {
        const x = x0 + (x1 - x0) * i / count;
        const y = y0 + (y1 - y0) * j / count;
        while (fits(x, y, best[2] + 2)) best = [x, y, best[2] + 2];
      }
    }
  };
  search(west, east, south, north, 60);
  const [dx, dy] = [(east - west) / 60, (north - south) / 60];
  search(best[0] - dx, best[0] + dx, best[1] - dy, best[1] + dy, 20);
  return [Number((best[0] / SCALE).toFixed(3)), Number((best[1] / SCALE).toFixed(3)), Number((best[2] / SCALE).toFixed(3))];
}

function emWidth(name) {
  let width = 0;
  for (const letter of name) {
    if (/[ıiljİI]/.test(letter)) width += 0.32;
    else if (/[tfr]/.test(letter)) width += 0.42;
    else if (/m/.test(letter)) width += 0.92;
    else if (/\p{Lu}/u.test(letter)) width += 0.7;
    else width += 0.6;
  }
  return width;
}

function area(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  }
  return Math.abs(sum) / 2;
}

function inside(polygon, x, y) {
  let result = false;
  for (const ring of polygon) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) result = !result;
    }
  }
  return result;
}
