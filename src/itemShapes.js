import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Shapes of the hidden items, put together from simple solids: no model files
// to load. Each stands on the origin, +Y up and its front to +Z, and is one
// geometry whose vertices carry their color (`tint`) and `finish`: opacity,
// shine and glow (1: not shaded, a light by itself).

const { BoxGeometry, ConeGeometry, CylinderGeometry, SphereGeometry } = THREE;
const rad = THREE.MathUtils.degToRad;

// One solid. `color`: one for all, or a function of a triangle's middle.
// `alpha`: likewise, of a corner. `flat`: with hard edges.
function part(geometry, color, options = {}) {
  const { at = [0, 0, 0], turn = [0, 0, 0], stretch = [1, 1, 1], flat = false, alpha = 1, shine = 0, glow = 0 } = options;
  const piece = geometry.index ? geometry.toNonIndexed() : geometry;
  piece.deleteAttribute('uv');
  if (flat) piece.computeVertexNormals();
  const position = piece.getAttribute('position');
  const tint = new Float32Array(position.count * 3);
  const finish = new Float32Array(position.count * 3);
  const corner = new THREE.Vector3();
  const middle = new THREE.Vector3();
  const mixed = new THREE.Color();
  for (let index = 0; index < position.count; index++) {
    if (index % 3 === 0) {
      middle.set(0, 0, 0);
      for (let next = 0; next < 3; next++) {
        middle.addScaledVector(corner.fromBufferAttribute(position, index + next), 1 / 3);
      }
      mixed.set(typeof color === 'function' ? color(middle) : color);
    }
    mixed.toArray(tint, index * 3);
    corner.fromBufferAttribute(position, index);
    finish.set([typeof alpha === 'function' ? alpha(corner) : alpha, shine, glow], index * 3);
  }
  piece.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  piece.setAttribute('finish', new THREE.BufferAttribute(finish, 3));
  return piece.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn.map(rad))),
    new THREE.Vector3(...stretch)
  ));
}

// See-through parts come last: what is behind them has to be drawn already.
const together = parts => mergeGeometries(parts);

// Around the Y axis: [radius, height] from the bottom up.
const turned = (points, segments) =>
  new THREE.LatheGeometry(points.map(point => new THREE.Vector2(...point)), segments);

// An outline ([x, y] points or a THREE.Shape) made `depth` thick, around z = 0.
function slab(outline, depth) {
  const shape = Array.isArray(outline)
    ? new THREE.Shape(outline.map(point => new THREE.Vector2(...point)))
    : outline;
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 16 })
    .translate(0, 0, -depth / 2);
}

function heart(width) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.5);
  shape.bezierCurveTo(-0.28, -0.24, -0.5, -0.02, -0.5, 0.2);
  shape.bezierCurveTo(-0.5, 0.5, -0.1, 0.54, 0, 0.24);
  shape.bezierCurveTo(0.1, 0.54, 0.5, 0.5, 0.5, 0.2);
  shape.bezierCurveTo(0.5, -0.02, 0.28, -0.24, 0, -0.5);
  return slab(shape, 0.2).scale(width, width, 1);
}

export function flag() {
  const cloth = new THREE.PlaneGeometry(0.68, 0.44, 24, 1);
  const position = cloth.getAttribute('position');
  for (let index = 0; index < position.count; index++) {
    position.setZ(index, 0.018 * Math.sin(position.getX(index) * 15));
  }
  cloth.computeVertexNormals();
  return together([
    part(new SphereGeometry(0.14, 16, 8), '#8d8a88', { stretch: [1, 0.35, 1] }),
    part(new CylinderGeometry(0.017, 0.017, 1, 10), '#f0ece6', { at: [0, 0.5, 0], shine: 0.5 }),
    part(new SphereGeometry(0.034, 12, 8), '#ffd27a', { at: [0, 1.01, 0], shine: 0.7 }),
    // The bar that keeps a flag open where there is no wind.
    part(new CylinderGeometry(0.01, 0.01, 0.7, 8), '#f0ece6', { at: [0.35, 0.965, 0], turn: [0, 0, 90], shine: 0.5 }),
    part(cloth, '#e0295a', { at: [0.355, 0.74, 0] }),
    part(heart(0.27), '#fff5f0', { at: [0.36, 0.735, 0], stretch: [1, 1, 0.26] })
  ]);
}

export function sundial() {
  const marks = Array.from({ length: 12 }, (_, hour) => {
    const angle = hour * 30;
    const long = hour % 3 === 0;
    return part(new BoxGeometry(0.028, 0.02, long ? 0.12 : 0.07), '#4a2a10', {
      at: [0.36 * Math.sin(rad(angle)), 0.4, 0.36 * Math.cos(rad(angle))], turn: [0, angle, 0]
    });
  });
  return together([
    part(new CylinderGeometry(0.2, 0.29, 0.1, 8), '#a89c8c', { at: [0, 0.04, 0], flat: true }),
    part(new CylinderGeometry(0.13, 0.17, 0.24, 8), '#cabda9', { at: [0, 0.2, 0], flat: true }),
    part(new CylinderGeometry(0.5, 0.44, 0.09, 40), '#d9cdb9', { at: [0, 0.345, 0] }),
    part(new CylinderGeometry(0.44, 0.44, 0.02, 40), '#dca044', { at: [0, 0.395, 0], shine: 0.6 }),
    ...marks,
    // The blade that throws the shadow.
    part(slab([[-0.3, 0], [0.26, 0], [0.26, 0.42]], 0.035), '#8a4b16', { at: [0, 0.405, 0], turn: [0, 90, 0], flat: true, shine: 0.6 })
  ]);
}

export function balloon() {
  const gores = 12;
  const envelope = turned([
    [0.07, 0.3], [0.13, 0.36], [0.22, 0.46], [0.29, 0.56], [0.33, 0.66],
    [0.335, 0.75], [0.3, 0.85], [0.23, 0.93], [0.12, 0.985], [0, 1]
  ], gores * 3);
  const striped = ({ x, z }) => (Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 1) * gores) % 2 ? '#fff0dc' : '#d8204f');
  const ropes = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) =>
    part(new CylinderGeometry(0.005, 0.005, 0.19, 5), '#5a3b22', { at: [0.055 * x, 0.215, 0.055 * z] }));
  return together([
    part(new CylinderGeometry(0.08, 0.065, 0.11, 10), '#9a6234', { at: [0, 0.06, 0] }),
    part(new CylinderGeometry(0.087, 0.087, 0.025, 10), '#5a3b22', { at: [0, 0.12, 0] }),
    ...ropes,
    part(new SphereGeometry(0.024, 10, 8), '#ffb347', { at: [0, 0.27, 0], stretch: [1, 1.7, 1], glow: 1 }),
    part(envelope, striped, { shine: 0.25 })
  ]);
}

export function rover() {
  const wheels = [-0.29, 0, 0.29].flatMap(x => [-0.27, 0.27].flatMap(z => [
    part(new CylinderGeometry(0.105, 0.105, 0.1, 18), '#2d2a30', { at: [x, 0.105, z], turn: [90, 0, 0] }),
    part(new CylinderGeometry(0.05, 0.05, 0.11, 12), '#c9c4bd', { at: [x, 0.105, z], turn: [90, 0, 0], shine: 0.4 })
  ]));
  const legs = [-0.2, 0.2].flatMap(z => [
    part(new BoxGeometry(0.34, 0.03, 0.03), '#8b878a', { at: [0.14, 0.2, z], turn: [0, 0, -14] }),
    part(new BoxGeometry(0.34, 0.03, 0.03), '#8b878a', { at: [-0.14, 0.2, z], turn: [0, 0, 14] })
  ]);
  const cells = [-0.21, 0, 0.21].flatMap(x => [-0.11, 0.11].map(z =>
    part(new BoxGeometry(0.18, 0.012, 0.19), '#29477e', { at: [x - 0.04, 0.42, z], shine: 0.7 })));
  return together([
    ...wheels,
    ...legs,
    part(new BoxGeometry(0.6, 0.15, 0.36), '#efe9df', { at: [0, 0.31, 0] }),
    part(new BoxGeometry(0.7, 0.025, 0.46), '#d8cfc2', { at: [-0.02, 0.4, 0] }),
    ...cells,
    // Mast with its two camera eyes, looking ahead.
    part(new CylinderGeometry(0.02, 0.024, 0.3, 10), '#efe9df', { at: [0.29, 0.55, 0.1] }),
    part(new BoxGeometry(0.1, 0.1, 0.2), '#fbf7ef', { at: [0.3, 0.73, 0.1] }),
    ...[0.05, 0.15].map(z => part(new CylinderGeometry(0.032, 0.032, 0.03, 14), '#1c2030',
      { at: [0.36, 0.735, z], turn: [0, 0, 90], shine: 1 })),
    // Dish, turned to the sky.
    part(new CylinderGeometry(0.012, 0.012, 0.12, 8), '#8b878a', { at: [-0.24, 0.46, -0.12] }),
    part(new ConeGeometry(0.11, 0.05, 20, 1, true), '#fbf7ef', { at: [-0.24, 0.54, -0.12], turn: [180, 0, 18] }),
    // Arm, folded at the front.
    part(new BoxGeometry(0.24, 0.035, 0.035), '#c9c4bd', { at: [0.42, 0.34, -0.1], turn: [0, 0, 22] }),
    part(new BoxGeometry(0.035, 0.2, 0.035), '#c9c4bd', { at: [0.53, 0.29, -0.1] }),
    part(new BoxGeometry(0.08, 0.06, 0.08), '#e0295a', { at: [0.53, 0.18, -0.1] })
  ]);
}

export function bottle() {
  const glass = turned([
    [0, 0.02], [0.13, 0.01], [0.165, 0.04], [0.17, 0.1], [0.17, 0.52], [0.15, 0.61],
    [0.09, 0.69], [0.064, 0.75], [0.062, 0.92], [0.078, 0.925], [0.078, 0.965], [0.062, 0.97]
  ], 32);
  // Lies on its side, the neck up, half in the clouds.
  return together([
    part(new CylinderGeometry(0.055, 0.052, 0.12, 14), '#b07a45', { at: [0, 0.975, 0] }),
    part(new CylinderGeometry(0.075, 0.075, 0.46, 18), '#fff3d8', { at: [0.01, 0.34, 0], turn: [0, 0, 5] }),
    part(new CylinderGeometry(0.083, 0.083, 0.07, 18), '#e0295a', { at: [0.01, 0.34, 0], turn: [0, 0, 5] }),
    part(glass, '#7fd9c4', { alpha: 0.36, shine: 1 })
  ]).translate(0, -0.45, 0).rotateX(rad(-62)).translate(0, 0.14, 0);
}

export function crystal() {
  // One six-sided column with its point; +Y leans by `tilt` toward `around`.
  const column = (radius, height, tilt, around, color) => {
    const point = radius * 1.7;
    return [
      part(new CylinderGeometry(radius, radius * 0.9, height, 6, 1, true), color, { at: [0, height / 2, 0], flat: true, alpha: 0.93, shine: 0.9, glow: 0.12 }),
      part(new ConeGeometry(radius, point, 6, 1, true), '#f2fbff', { at: [0, height + point / 2, 0], flat: true, alpha: 0.93, shine: 0.9, glow: 0.2 })
    ].map(piece => piece.translate(0, -0.08, 0).rotateZ(rad(-tilt)).rotateY(rad(around)));
  };
  return together([
    ...column(0.15, 0.62, 4, 40, '#a9dcff'),
    ...column(0.1, 0.42, 33, 10, '#86c4f4'),
    ...column(0.11, 0.36, 37, 130, '#bfe6ff'),
    ...column(0.085, 0.46, 29, 235, '#93cdf7'),
    ...column(0.07, 0.26, 52, 300, '#c9ebff'),
    ...column(0.06, 0.24, 55, 75, '#a9dcff')
  ]);
}

export function book() {
  // Height of an open page, from the spine (0) outward.
  const page = x => 0.05 + 0.085 * Math.sin(Math.min(1, x / 0.14) * Math.PI / 2) * (1 - 0.62 * x / 0.46);
  const steps = (from, to) => Array.from({ length: 13 }, (_, step) => from + (to - from) * step / 12);
  // Lies in the x-y plane of the outline and gets its depth along z.
  const strip = (side, from, to, z, depth, color, lift) => {
    const over = steps(from, to).map(x => [side * x, page(x) + lift]);
    const under = steps(from, to).reverse().map(x => [side * x, lift ? page(x) - 0.004 : 0.035]);
    return part(slab(side > 0 ? [...under, ...over] : [...over, ...under], depth), color, { at: [0, 0, z], flat: true });
  };
  const lines = [-1, 1].flatMap(side => Array.from({ length: 8 }, (_, line) =>
    strip(side, 0.09, line === 7 ? 0.27 : 0.4, -0.21 + line * 0.06, 0.014, '#8a7460', 0.004)));
  return together([
    ...[-1, 1].map(side => part(new BoxGeometry(0.5, 0.03, 0.7), '#7d1f3f', { at: [side * 0.25, 0.02, 0], shine: 0.3 })),
    part(new BoxGeometry(0.06, 0.045, 0.7), '#5d1430', { at: [0, 0.02, 0] }),
    strip(-1, 0, 0.46, 0, 0.62, '#fff0d2', 0),
    strip(1, 0, 0.46, 0, 0.62, '#fff0d2', 0),
    ...lines,
    // A pressed heart and the ribbon.
    part(heart(0.14), '#e0295a', { at: [0.33, page(0.33) + 0.006, 0.2], turn: [-90, 9, 0], stretch: [1, 1, 0.12] }),
    part(new BoxGeometry(0.035, 0.012, 0.3), '#e8b64c', { at: [0.02, 0.07, 0.34], turn: [14, 0, 0] })
  ]);
}

export function lighthouse() {
  const bands = 5;
  const radiusAt = height => 0.145 - 0.075 * height;
  const tower = Array.from({ length: bands }, (_, band) => {
    const [low, high] = [band / bands, (band + 1) / bands];
    return part(new CylinderGeometry(radiusAt(high), radiusAt(low), 0.6 / bands, 24, 1, true), band % 2 ? '#fff4ea' : '#d8204f',
      { at: [0, 0.08 + 0.6 * (low + high) / 2, 0] });
  });
  // Light to both sides, fading out.
  const beam = side => part(new ConeGeometry(0.15, 0.62, 20, 1, true), '#ffe59a', {
    at: [side * 0.33, 0.765, 0], turn: [0, 0, side * 90], glow: 1,
    alpha: ({ y }) => (y > 0 ? 0.55 : 0)
  });
  return together([
    part(new THREE.IcosahedronGeometry(0.29, 1), '#66728a', { at: [0, -0.02, 0], stretch: [1, 0.5, 0.9], flat: true }),
    part(new THREE.IcosahedronGeometry(0.13, 0), '#7d899f', { at: [0.22, 0.02, 0.1], flat: true }),
    ...tower,
    part(new BoxGeometry(0.07, 0.11, 0.03), '#4a2a22', { at: [0, 0.16, 0.13] }),
    part(new CylinderGeometry(0.115, 0.1, 0.035, 24), '#2b3246', { at: [0, 0.695, 0] }),
    part(new CylinderGeometry(0.058, 0.058, 0.11, 16), '#fff2b8', { at: [0, 0.765, 0], glow: 1 }),
    ...[0, 60, 120, 180, 240, 300].map(angle => part(new BoxGeometry(0.01, 0.11, 0.01), '#2b3246',
      { at: [0.066 * Math.sin(rad(angle)), 0.765, 0.066 * Math.cos(rad(angle))] })),
    part(new ConeGeometry(0.1, 0.1, 20), '#d8204f', { at: [0, 0.87, 0] }),
    part(new SphereGeometry(0.016, 10, 8), '#ffd27a', { at: [0, 0.93, 0] }),
    beam(-1),
    beam(1)
  ]);
}
