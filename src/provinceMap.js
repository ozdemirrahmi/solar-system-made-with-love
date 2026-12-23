import * as THREE from 'three';

// Provinces are not filled: the flag behind them shows. Borders and the
// hovered province are dark, to be seen on the flag's red and white alike.
const BORDER = 'rgba(74, 0, 12, 0.8)';
const HOVER_SHADE = 'rgba(74, 0, 12, 0.36)';
const HOVER_BORDER = '#3c0009';
const FLAG_RED = '#e30a17';
const VEIL = 'rgba(9, 9, 31, 0.62)';
const FONT = '600 {size}px Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
// Names are drawn as large as their province allows, within these limits
// (CSS px). A name that would need less than MIN appears after zooming in.
const FONT_PX = { min: 8, max: 26, hovered: 17 };
// Names may slightly overlap a border before they are left out.
const FONT_SLACK = 1.12;

const rad = THREE.MathUtils.degToRad;

// Same lon/lat -> sphere mapping as the globe's textures.
export function globePoint(lon, lat, target = new THREE.Vector3()) {
  const [phi, theta] = [rad(lat), rad(lon)];
  return target.set(Math.cos(phi) * Math.cos(theta), Math.sin(phi), -Math.cos(phi) * Math.sin(theta));
}

// data/provinces-tr.json: rings are integers in 1/scale degrees, each point
// after the first stored as the difference from the one before.
export function decodeProvinces({ scale, provinces }) {
  return provinces.map(({ code, name, color, label, polygons }) => {
    const rings = polygons.map(polygon => polygon.map(flat => {
      const ring = [];
      let [x, y] = [0, 0];
      for (let index = 0; index < flat.length; index += 2) {
        x += flat[index];
        y += flat[index + 1];
        ring.push([x / scale, y / scale]);
      }
      return ring;
    }));
    const points = rings.flat(2);
    const lons = points.map(([lon]) => lon);
    const lats = points.map(([, lat]) => lat);
    return {
      code,
      name,
      color,
      label: { lon: label[0], lat: label[1], size: label[2] },
      polygons: rings,
      bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)]
    };
  });
}

export function provinceAt(provinces, lon, lat) {
  return provinces.find(({ bounds, polygons }) =>
    lon >= bounds[0] && lon <= bounds[2] && lat >= bounds[1] && lat <= bounds[3] &&
    polygons.some(polygon => insideRings(polygon, lon, lat))) || null;
}

function insideRings(rings, lon, lat) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

// Provinces drawn as vectors on a 2D canvas over the globe, through the
// globe's own camera: the map lies exactly on the country below and stays
// sharp at any zoom.
export class ProvinceMap {
  constructor(camera, globe, provinces) {
    this.camera = camera;
    this.globe = globe;
    this.provinces = provinces;
    for (const province of provinces) {
      province.rings = province.polygons.flat().map(ring => {
        const points = new Float32Array(ring.length * 3);
        ring.forEach(([lon, lat], index) => globePoint(lon, lat).toArray(points, index * 3));
        return points;
      });
      province.labelPoint = globePoint(province.label.lon, province.label.lat);
      province.labelNorth = globePoint(province.label.lon, province.label.lat + 0.5);
    }
    this.flag = flagShapes(provinces);
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'province-map';
    this.canvas.setAttribute('role', 'img');
    this.canvas.hidden = true;
    this.context = this.canvas.getContext('2d');
    this.matrix = new THREE.Matrix4();
    this.drawn = '';
    document.querySelector('#globe').after(this.canvas);
  }

  // Redraws only when the view or the hovered province changed.
  draw(level, hovered, width, height, pixelRatio) {
    this.canvas.hidden = level <= 0;
    if (level <= 0) {
      this.drawn = '';
      return;
    }
    this.canvas.style.opacity = level;
    this.matrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
      .multiply(this.globe.matrixWorld);
    const key = [hovered?.code, width, height, pixelRatio, ...this.matrix.elements].join();
    if (key === this.drawn) return;
    this.drawn = key;

    const context = this.context;
    const [pixelWidth, pixelHeight] = [Math.round(width * pixelRatio), Math.round(height * pixelRatio)];
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineJoin = 'round';
    const country = new Path2D();
    for (const province of this.provinces) this.trace(province, country, width, height);
    context.fillStyle = FLAG_RED;
    context.fill(country, 'evenodd');
    // The flag only where the country already is, then the veil behind both.
    context.globalCompositeOperation = 'source-atop';
    for (const { shape, color } of this.flag) {
      const path = new Path2D();
      this.trace(shape, path, width, height);
      context.fillStyle = color;
      context.fill(path);
    }
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = VEIL;
    context.fillRect(0, 0, width, height);
    context.globalCompositeOperation = 'source-over';
    context.strokeStyle = BORDER;
    context.lineWidth = 1.2;
    context.stroke(country);
    if (hovered) {
      const path = new Path2D();
      this.trace(hovered, path, width, height);
      context.fillStyle = HOVER_SHADE;
      context.fill(path, 'evenodd');
      context.strokeStyle = HOVER_BORDER;
      context.lineWidth = 2.2;
      context.stroke(path);
    }
    this.drawNames(hovered, width, height);
  }

  // Adds outlines, projected to the screen, to a path.
  trace({ rings }, path, width, height) {
    const e = this.matrix.elements;
    for (const points of rings) {
      for (let index = 0; index < points.length; index += 3) {
        const [x, y, z] = [points[index], points[index + 1], points[index + 2]];
        const w = e[3] * x + e[7] * y + e[11] * z + e[15];
        const screenX = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w + 1) / 2 * width;
        const screenY = (1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w) / 2 * height;
        if (index) path.lineTo(screenX, screenY);
        else path.moveTo(screenX, screenY);
      }
      path.closePath();
    }
  }

  drawNames(hovered, width, height) {
    const context = this.context;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#fff';
    // Solid, so that white names stay readable on the white crescent.
    context.strokeStyle = '#3c0009';
    let shown = 0;
    // The hovered name comes last, on top of its neighbors' names.
    for (const province of [...this.provinces.filter(item => item !== hovered), hovered].filter(Boolean)) {
      const center = this.project(province.labelPoint, width, height);
      const north = this.project(province.labelNorth, width, height);
      const pixelsPerDegree = Math.hypot(north.x - center.x, north.y - center.y) / 0.5;
      let size = Math.min(province.label.size * pixelsPerDegree, FONT_PX.max);
      if (province === hovered) size = Math.max(size * 1.1, FONT_PX.hovered);
      else if (size * FONT_SLACK < FONT_PX.min) continue;
      size = Math.max(size, FONT_PX.min);
      context.font = FONT.replace('{size}', size.toFixed(1));
      context.lineWidth = Math.max(2.5, size * 0.2);
      context.strokeText(province.name, center.x, center.y);
      context.fillText(province.name, center.x, center.y);
      shown++;
    }
    this.canvas.dataset.names = shown;
    this.canvas.dataset.highlighted = hovered?.name ?? '';
  }

  project(point, width, height) {
    const { x, y } = new THREE.Vector3().copy(point).applyMatrix4(this.matrix);
    return { x: (x + 1) / 2 * width, y: (1 - y) / 2 * height };
  }
}

// The flag of Turkey as points on the globe, so that it moves and zooms with
// the country: as wide as the provinces, in its legal proportions (as in
// flag-icons' tr.svg). Only the crescent and the star; the red is the
// country's own fill.
function flagShapes(provinces) {
  const [west, south, east, north] = [0, 1, 2, 3].map(side =>
    Math[side < 2 ? 'min' : 'max'](...provinces.map(({ bounds }) => bounds[side])));
  // Laid out on the plane touching the globe at the country's center.
  const center = globePoint((west + east) / 2, (south + north) / 2);
  const right = globePoint((west + east) / 2 + 90, 0);
  const up = new THREE.Vector3().crossVectors(center, right);
  const point = new THREE.Vector3();
  let [from, to] = [Infinity, -Infinity];
  for (const points of provinces.flatMap(({ rings }) => rings)) {
    for (let index = 0; index < points.length; index += 3) {
      point.fromArray(points, index);
      const across = point.dot(right) / point.dot(center);
      from = Math.min(from, across);
      to = Math.max(to, across);
    }
  }
  const height = (to - from) / 1.5;
  const ring = (x, radius, count, angleAt) => {
    const points = new Float32Array(count * 3);
    for (let index = 0; index < count; index++) {
      const angle = angleAt(index);
      point.copy(center)
        .addScaledVector(right, from + (x + Math.cos(angle) * radius) * height)
        .addScaledVector(up, Math.sin(angle) * radius * height)
        .normalize().toArray(points, index * 3);
    }
    return { rings: [points] };
  };
  const circle = (x, radius) => ring(x, radius, 96, index => index / 48 * Math.PI);
  return [
    { shape: circle(0.5, 0.25), color: '#fff' },
    { shape: circle(0.5625, 0.2), color: FLAG_RED },
    // Five points, one toward the crescent; every second one joined.
    { shape: ring(0.8208, 0.125, 5, index => Math.PI + index * 0.8 * Math.PI), color: '#fff' }
  ];
}
