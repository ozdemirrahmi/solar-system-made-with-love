import * as THREE from 'three';
import { HiddenItem } from './hiddenItem.js';
import { ITEMS } from './items.js';
import { MOON, PLANETS, SUN } from './planets.js';

// The globe (radius 1) stays at the origin and turns in place; the camera
// orbits it to look around. The solar system is laid out around it, far
// behind. Everything lies in one plane through the Earth, with the Sun
// EARTH_ORBIT away and each planet on its own orbit around the Sun. Orbit
// radii are compressed (square root of the real distance), so the order and
// the feel of near and far are kept while all eight orbits fit in the view
// distance.
const EARTH_ORBIT = 60;
const ORBIT_EXPONENT = 0.5;
// One year of the Earth. Slow enough to follow a planet by looking around.
const EARTH_YEAR_SECONDS = 360;
const NEARNESS = 0.35;
// The Moon circles the globe itself. The real one is 60 globe radii away and
// 0.27 wide in the same measure; here it is close enough to be seen beside
// the globe, and smaller so that it does not crowd it.
export const MOON_ORBIT = 1.7;
export const MOON_RADIUS = 0.15;
export const MOON_SECONDS = 150;
// It fades out as the camera comes this close to it (and its orbit line as
// the camera comes this close to the globe), so neither covers the words
// being read.
const MOON_FADE = { from: 1.4, to: 2.2 };
const MOON_ORBIT_FADE = { from: 2, to: 2.9 };
// The planets stop (over this time) while a card about one is open.
const PAUSE_EASE_MS = 400;
// A visited body turns once in 80 seconds; planets.js has the direction.
const SPIN_PER_SECOND = 2 * Math.PI / 80;
// Where a body's item is when the camera arrives: this many degrees past the
// middle of the disc, just carried out of sight. The body turns by itself, so
// it takes half a minute to come around.
const ITEM_BEHIND = 145;
// A body the user has turned goes back to how it stood once the camera leaves.
const TURN_BACK_SECONDS = 0.6;
// A longer frame (hidden tab) must not make them jump.
const MAX_STEP_MS = 250;
export const SOLAR_FAR = 700;

const FOV_TAN = Math.tan(THREE.MathUtils.degToRad(19));
const ORBIT_SEGMENTS = 256;
const ORBIT_OPACITY = 0.17;
const ORBIT_HOVER_OPACITY = 0.6;
// Seen from another planet the globe is drawn at least this large (radius per
// distance; about 15 px on a desktop), or it could not be found from Neptune.
const GLOBE_MIN_SIZE = 0.012;
// Pointer slop (CSS px): small planets are easier to hit than they look.
const HIT_RADIUS = { mouse: 14, touch: 24 };
const HOVER_EASE_MS = 160;
// Drawn before the globe's own transparent parts (atmosphere, grid). Orbits
// come after the bodies, so no line shows through one while it fades in.
const RENDER_ORDER = { glow: -8, body: -7, ring: -6, orbit: -5 };

const rad = THREE.MathUtils.degToRad;

// Radius of the globe as it is drawn for a camera this far away.
export function globeRadius(distance) {
  return Math.max(1, GLOBE_MIN_SIZE * distance);
}

export function orbitRadius(au) {
  return EARTH_ORBIT * au ** ORBIT_EXPONENT;
}

// Seconds a planet takes around the Sun. By Kepler's third law a year grows
// with au^1.5; compressed by the same square root as the distances, inner
// planets still overtake outer ones but even Neptune visibly moves.
export function orbitSeconds(au) {
  return EARTH_YEAR_SECONDS * (au ** 1.5) ** ORBIT_EXPONENT;
}

// Place and radius of a planet, `seconds` after the start. The Earth stays at
// the origin and the Sun where it is; the planets circle the Sun, counter-
// clockwise seen from the plane's north like the real ones.
export function planetAt({ au, start, size }, basis, seconds) {
  const orbit = orbitRadius(au);
  const angle = rad(start) + 2 * Math.PI * seconds / orbitSeconds(au);
  const position = new THREE.Vector3()
    .addScaledVector(basis.toSun, EARTH_ORBIT + Math.cos(angle) * orbit)
    .addScaledVector(basis.left, Math.sin(angle) * orbit);
  // Nearer planets look bigger, but far less than they should: with these
  // sizes Venus and Mars would otherwise loom over the Sun as they pass.
  const distance = position.length();
  const apparent = size * (Math.hypot(EARTH_ORBIT, orbit) / distance) ** NEARNESS;
  return { position, radius: Math.sin(rad(apparent / 2)) * distance };
}

// Where the Sun appears in the start view, in units of tan(angle) from the
// screen center (half the screen height is FOV_TAN), plus a second point the
// orbital plane passes through. The globe covers a disc of radius 0.335:
// wide screens have room beside it, tall ones only in the top corners.
const isTall = aspect => aspect < 1.3;

function startComposition(aspect) {
  const halfWidth = FOV_TAN * aspect;
  return !isTall(aspect)
    ? {
        sun: [Math.min(0.8 * halfWidth, 0.46), 0.13], through: [-0.42, 0.2],
        moon: [-0.4, -0.08], moonFrom: [0, 0.3]
      }
    : {
        sun: [0.72 * halfWidth, 0.3], through: [-0.15, 0.2],
        moon: [-0.8 * halfWidth, 0.31], moonFrom: [-0.85 * halfWidth, 0.1]
      };
}

// Where the sight line through a screen point of the start view (same units)
// leaves the sphere of radius `distance` around the globe.
function startSight(cameraPosition) {
  const forward = cameraPosition.clone().normalize().negate();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward);
  const pointAt = ([x, y], distance) => {
    const direction = forward.clone().addScaledVector(right, x).addScaledVector(up, y).normalize();
    const along = cameraPosition.dot(direction);
    const t = -along + Math.sqrt(along ** 2 - cameraPosition.lengthSq() + distance ** 2);
    return cameraPosition.clone().addScaledVector(direction, t);
  };
  return { up, pointAt };
}

// Basis of the ecliptic in world space, for a camera starting at
// `cameraPosition` and looking at the origin: X toward the Sun, Y the
// plane's normal (up in the start view), Z to the left of the Sun.
export function eclipticBasis(cameraPosition, aspect) {
  const { up, pointAt } = startSight(cameraPosition);
  const { sun, through } = startComposition(aspect);
  const toSun = pointAt(sun, EARTH_ORBIT).normalize();
  const normal = new THREE.Vector3().crossVectors(pointAt(through, EARTH_ORBIT), toSun).normalize();
  if (normal.dot(up) < 0) normal.negate();
  return { toSun, normal, left: new THREE.Vector3().crossVectors(normal, toSun) };
}

// The Moon's orbit: where it starts, where it is a quarter of the way on, and
// the plane's normal. It comes out from behind the globe and leaves the start
// view at the side; its near half stays outside that view, so the Moon never
// crosses the words there. Much steeper than the real orbit for that reason.
export function moonOrbit(cameraPosition, aspect) {
  const { pointAt } = startSight(cameraPosition);
  const { moon, moonFrom } = startComposition(aspect);
  const start = pointAt(moon, MOON_ORBIT).normalize();
  const normal = new THREE.Vector3().crossVectors(pointAt(moonFrom, MOON_ORBIT), start).normalize();
  return { start, normal, ahead: new THREE.Vector3().crossVectors(normal, start) };
}

export function moonAt({ start, ahead }, seconds) {
  const angle = 2 * Math.PI * seconds / MOON_SECONDS;
  const position = new THREE.Vector3()
    .addScaledVector(start, Math.cos(angle) * MOON_ORBIT)
    .addScaledVector(ahead, Math.sin(angle) * MOON_ORBIT);
  return { position, radius: MOON_RADIUS };
}

// World position, radius and data of the Sun, the Moon and every planet,
// `seconds` after the start.
export function solarLayout(cameraPosition, aspect, seconds = 0) {
  const basis = eclipticBasis(cameraPosition, aspect);
  const sun = {
    data: SUN,
    position: basis.toSun.clone().multiplyScalar(EARTH_ORBIT),
    radius: Math.sin(rad(SUN.size / 2)) * EARTH_ORBIT
  };
  const planets = PLANETS.map(data => ({ data, ...planetAt(data, basis, seconds) }));
  const orbit = moonOrbit(cameraPosition, aspect);
  const moon = { data: MOON, orbit, ...moonAt(orbit, seconds) };
  return { basis, sun, planets, moon };
}

export class SolarSystem {
  constructor(camera, aspect) {
    this.camera = camera;
    this.group = new THREE.Group();
    this.opacity = 0;
    this.seconds = 0;
    this.pace = 1;
    this.visited = null;
    this.left = null;
    this.moonHold = 0;
    // Hidden items by body; each is made when its body is first visited.
    this.items = new Map();
    this.itemLit = false;
    this.turnAway = null;
    this.bodies = new Map();
    this.orbits = new Map();
    const { basis, sun, planets, moon } = solarLayout(camera.position, aspect);
    this.basis = basis;
    this.sunPosition = sun.position;
    this.addSun(sun);
    // Starts opposite the Sun's direction, so the Earth's own orbit has a
    // vertex exactly at the globe.
    const toEarth = basis.toSun.clone().negate();
    const addSunOrbit = (id, au) => this.addOrbit(id, sun.position, toEarth, basis.left, orbitRadius(au));
    addSunOrbit('earth', 1);
    for (const planet of planets) {
      addSunOrbit(planet.data.id, planet.data.au);
      this.addPlanet(planet, basis);
    }
    this.addOrbit('moon', new THREE.Vector3(), moon.orbit.start, moon.orbit.ahead, MOON_ORBIT);
    this.addMoon(moon);
    this.setOpacity(0);
  }

  addSun({ data, position, radius }) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 32),
      shader(SUN_FRAGMENT, { uColors: { value: colors(data.colors) } })
    );
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      uniforms: { uOpacity: { value: 0 }, uHover: { value: 0 }, uSize: { value: radius * 5.5 } },
      vertexShader: GLOW_VERTEX,
      fragmentShader: GLOW_FRAGMENT
    }));
    glow.position.copy(position);
    glow.renderOrder = RENDER_ORDER.glow;
    // The quad is sized in the vertex shader, past its own bounding sphere.
    glow.frustumCulled = false;
    this.group.add(glow);
    this.addBody(data, mesh, position, radius, [glow.material]);
  }

  addPlanet({ data, position, radius }, basis) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 72, 48), data.kind === 'cratered'
      ? this.crateredSurface(data, position)
      : shader(PLANET_FRAGMENT, {
        uKind: { value: ['rock', 'cloud', 'bands', 'ice'].indexOf(data.kind) },
        uColors: { value: colors(data.colors) },
        uCap: { value: data.cap ?? 2 },
        uBands: { value: data.bands ?? 0 },
        uSpot: { value: data.spot ? 1 : 0 },
        uClouds: { value: data.clouds ? 1 : 0 },
        uLight: { value: this.lightAt(position) },
        // Sunlight weakens outward; far weaker in reality, only hinted here.
        uBrightness: { value: 1.02 - 0.13 * Math.log10(data.au) }
      }));
    // Axis: the plane's normal leaned toward the Earth, +Z facing the Earth,
    // at the start. It keeps that direction along the orbit, as real ones do.
    const toEarth = position.clone().normalize().negate();
    const axis = basis.normal.clone().multiplyScalar(Math.cos(rad(data.tilt)))
      .addScaledVector(toEarth, Math.sin(rad(data.tilt)));
    orient(mesh.quaternion, axis, toEarth);
    const extra = [];
    if (data.ring) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.24, 2.27, 96, 1), shader(RING_FRAGMENT, {
        uColors: { value: colors(data.colors) }
      }, { side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = Math.PI / 2;
      ring.renderOrder = RENDER_ORDER.ring;
      mesh.add(ring);
      extra.push(ring.material);
    }
    this.addBody(data, mesh, position, radius, extra, seconds => planetAt(data, basis, seconds));
  }

  addMoon({ data, position, radius, orbit }) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 72, 48), this.crateredSurface(data, position));
    // The same side always faces the globe.
    const facing = (quaternion, at) => orient(quaternion, orbit.normal, at.clone().negate());
    facing(mesh.quaternion, position);
    this.addBody(data, mesh, position, radius, [], seconds => {
      const next = moonAt(orbit, seconds);
      facing(this.bodies.get('moon').own, next.position);
      return next;
    });
  }

  // The Moon and Mercury.
  crateredSurface(data, position) {
    return shader(CRATER_FRAGMENT, {
      uColors: { value: colors(data.colors) },
      uSeas: { value: data.seas },
      uLight: { value: this.lightAt(position) }
    });
  }

  // Direction of the sunlight at a point.
  lightAt(position) {
    return this.sunPosition.clone().sub(position).normalize();
  }

  // `at(seconds)`: place and radius of a body that moves. `own` is how the body
  // stands by itself, `pivot` how far the user has turned it.
  addBody(data, mesh, position, radius, extraMaterials, at = null) {
    mesh.position.copy(position);
    mesh.scale.setScalar(radius);
    mesh.renderOrder = RENDER_ORDER.body;
    this.group.add(mesh);
    this.bodies.set(data.id, {
      data, mesh, position, radius, at, level: 0, fade: 1, materials: [mesh.material, ...extraMaterials],
      own: mesh.quaternion.clone(), pivot: new THREE.Object3D()
    });
  }

  // Circle through center + start * radius and center + ahead * radius.
  addOrbit(id, center, start, ahead, radius) {
    const points = [];
    for (let index = 0; index < ORBIT_SEGMENTS; index++) {
      const angle = index / ORBIT_SEGMENTS * Math.PI * 2;
      points.push(center.clone()
        .addScaledVector(start, Math.cos(angle) * radius)
        .addScaledVector(ahead, Math.sin(angle) * radius));
    }
    const line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color: '#b9aee0', transparent: true, opacity: 0, depthWrite: false })
    );
    line.renderOrder = RENDER_ORDER.orbit;
    this.group.add(line);
    this.orbits.set(id, line);
  }

  // The camera goes to this body (null: back to the globe): everything waits,
  // and the body turns around its own axis, unless it is `held`.
  visit(id) {
    this.left = this.visited;
    this.visited = id;
    this.held = false;
    this.pace = 0;
    this.turnAway = null;
    if (ITEMS[id] && !this.items.has(id)) this.items.set(id, new HiddenItem(ITEMS[id], this.bodies.get(id)));
  }

  // The item of the visited body, if it has one.
  get item() {
    return this.items.get(this.visited) ?? null;
  }

  // Turns the visited body during the flight there, so that its item is out of
  // sight when the camera arrives `seconds` from now, seen from `direction`.
  // The Moon does not turn; its item is on the side the camera never comes to.
  hideItem(direction, seconds) {
    const { data, mesh } = this.bodies.get(this.visited);
    const spin = data.spin ?? 1;
    if (!this.item || !spin) return;
    const seen = direction.clone().applyQuaternion(mesh.quaternion.clone().invert());
    const { normal } = this.item;
    const around = Math.atan2(normal.x, normal.z) - Math.atan2(seen.x, seen.z);
    const angle = spin * (rad(ITEM_BEHIND) - SPIN_PER_SECOND * seconds) - around;
    // The short way; most of it happens while the body is still far away.
    this.turnAway = { angle: Math.atan2(Math.sin(angle), Math.cos(angle)), seconds: seconds / 5 };
  }

  // The camera is there; the body it came from is far away now.
  arrived() {
    this.left = null;
  }

  // Fades the whole system in during the intro.
  setOpacity(opacity) {
    this.opacity = opacity;
    this.paint();
  }

  // Opacity and brightness of everything, from the fade-in, the hover level
  // and the camera's distance to the Moon and to the globe.
  paint() {
    const { smoothstep, lerp } = THREE.MathUtils;
    const moon = this.bodies.get('moon');
    moon.fade = Math.max(this.moonHold,
      smoothstep(this.camera.position.distanceTo(moon.position), MOON_FADE.from, MOON_FADE.to));
    moon.mesh.visible = moon.fade > 0;
    for (const { materials, level, fade } of this.bodies.values()) {
      for (const { uniforms } of materials) {
        uniforms.uOpacity.value = this.opacity * fade;
        uniforms.uHover.value = level;
      }
    }
    const moonLine = smoothstep(this.camera.position.length(), MOON_ORBIT_FADE.from, MOON_ORBIT_FADE.to);
    for (const [id, line] of this.orbits) {
      line.material.opacity = this.opacity * (id === 'moon' ? moonLine : 1) *
        lerp(ORBIT_OPACITY, ORBIT_HOVER_OPACITY, this.bodies.get(id)?.level ?? 0);
    }
  }

  // Moves the planets and the Moon, unless a card about a body is open.
  move(paused, deltaMs) {
    const step = Math.min(deltaMs, MAX_STEP_MS);
    this.pace = THREE.MathUtils.clamp(this.pace + (paused ? -1 : 1) * step / PAUSE_EASE_MS, 0, 1);
    if (!this.pace) return;
    this.seconds += this.pace * step / 1000;
    for (const body of this.bodies.values()) {
      if (!body.at) continue;
      const { position, radius } = body.at(this.seconds);
      body.radius = radius;
      body.position.copy(position);
      body.mesh.position.copy(position);
      body.mesh.material.uniforms.uLight.value.copy(this.lightAt(position));
    }
  }

  // The hovered body grows and brightens a little and its orbit lights up.
  update(hoveredId, deltaMs) {
    this.move(hoveredId !== null || this.visited !== null || this.left !== null, deltaMs);
    const seconds = Math.min(deltaMs, MAX_STEP_MS) / 1000;
    if (this.visited && !this.held) {
      const { data, own } = this.bodies.get(this.visited);
      let angle = (data.spin ?? 1) * SPIN_PER_SECOND * seconds;
      if (this.turnAway) {
        const step = this.turnAway.angle * (1 - Math.exp(-seconds / this.turnAway.seconds));
        this.turnAway.angle -= step;
        angle += step;
      }
      own.multiply(new THREE.Quaternion().setFromAxisAngle(UP, angle));
    }
    const atMoon = this.visited === 'moon' || this.left === 'moon';
    this.moonHold = THREE.MathUtils.clamp(this.moonHold + (atMoon ? 1 : -1) * seconds / 0.4, 0, 1);
    for (const [id, body] of this.bodies) {
      const target = id === hoveredId ? 1 : 0;
      if (id !== this.visited) {
        body.pivot.quaternion.slerp(UNTURNED, 1 - Math.exp(-seconds / TURN_BACK_SECONDS));
      }
      body.mesh.quaternion.copy(body.pivot.quaternion).multiply(body.own);
      body.mesh.scale.setScalar(body.radius * (1 + 0.14 * body.level));
      if (body.level === target) continue;
      const step = deltaMs / HOVER_EASE_MS;
      body.level = target > body.level
        ? Math.min(target, body.level + step)
        : Math.max(target, body.level - step);
    }
    for (const [id, item] of this.items) {
      const here = id === this.visited;
      item.update(this.camera, seconds, here || id === this.left, here && this.itemLit);
    }
    this.paint();
  }

  // The same from the default view at another body: that body, one of the
  // others, 'earth' or null.
  pickAround(clientX, clientY, rect, touch) {
    const slop = touch ? HIT_RADIUS.touch : HIT_RADIUS.mouse;
    const earth = { position: new THREE.Vector3(), radius: globeRadius(this.camera.position.length()) };
    const reaches = (body, least) => {
      const spot = screenSpot(body, this.camera, rect);
      return spot && Math.hypot(clientX - spot.x, clientY - spot.y) <= Math.max(spot.radius, least);
    };
    if (reaches(this.bodies.get(this.visited), 0)) return this.visited;
    if (reaches(earth, slop)) return 'earth';
    return this.pick(clientX, clientY, rect, touch, false);
  }

  // Body under a screen point, or null. Where the point is on the globe, only
  // a body in front of it counts (the Moon).
  pick(clientX, clientY, rect, touch, onGlobe) {
    const slop = touch ? HIT_RADIUS.touch : HIT_RADIUS.mouse;
    let best = null;
    let bestDistance = Infinity;
    for (const [id, body] of this.bodies) {
      const spot = screenSpot(body, this.camera, rect);
      if (!spot || body.fade < 0.5 || (onGlobe && !spot.beforeGlobe)) continue;
      const distance = Math.hypot(clientX - spot.x, clientY - spot.y);
      const reach = spot.behindGlobe || spot.beforeGlobe ? spot.radius : Math.max(spot.radius, slop);
      if (distance <= reach && distance - spot.radius < bestDistance) {
        best = id;
        bestDistance = distance - spot.radius;
      }
    }
    return best;
  }
}

const globeSphere = new THREE.Sphere(new THREE.Vector3(), 1);
const UP = new THREE.Vector3(0, 1, 0);
const UNTURNED = new THREE.Quaternion();

// Center and radius of a body in CSS px, or null when it is behind the
// camera. `behindGlobe`: the globe hides its center; `beforeGlobe`: its center
// hides a part of the globe.
export function screenSpot({ position, radius }, camera, rect) {
  const view = position.clone().applyMatrix4(camera.matrixWorldInverse);
  if (view.z >= 0) return null;
  const pixelsPerTan = rect.height / 2 / FOV_TAN;
  const ray = new THREE.Ray(camera.position.clone(), position.clone().sub(camera.position).normalize());
  const surface = ray.intersectSphere(globeSphere, new THREE.Vector3())?.distanceTo(camera.position);
  const distance = position.distanceTo(camera.position);
  return {
    x: rect.left + rect.width / 2 + view.x / -view.z * pixelsPerTan,
    y: rect.top + rect.height / 2 - view.y / -view.z * pixelsPerTan,
    radius: radius / -view.z * pixelsPerTan,
    behindGlobe: distance > surface,
    beforeGlobe: distance < surface
  };
}

// Turns +Y to `axis` and +Z toward `front`.
function orient(quaternion, axis, front) {
  const side = new THREE.Vector3().crossVectors(axis, front).normalize();
  quaternion.setFromRotationMatrix(new THREE.Matrix4()
    .makeBasis(side, axis, new THREE.Vector3().crossVectors(side, axis)));
}

function colors(list) {
  return list.map(value => new THREE.Color(value));
}

function shader(fragmentShader, uniforms, options = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    ...options,
    uniforms: { uOpacity: { value: 0 }, uHover: { value: 0 }, ...uniforms },
    vertexShader: BODY_VERTEX,
    fragmentShader: BODY_SHARED + fragmentShader
  });
}

const BODY_VERTEX = `
  varying vec3 vPoint;
  varying vec3 vWorldNormal;
  varying vec3 vToCamera;
  void main() {
    vPoint = position;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vToCamera = normalize(cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

// Also used by the globe's sea (globe.js).
export const NOISE = `
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1) * 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
          mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
          mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
`;

const BODY_SHARED = `
  varying vec3 vPoint;
  varying vec3 vWorldNormal;
  varying vec3 vToCamera;
  uniform float uOpacity;
  uniform float uHover;
  uniform vec3 uColors[3];
  ${NOISE}
  // 1 where details of this frequency are wider than the pixels, 0 where
  // they would only flicker: on small discs and at the limb.
  float visible(float frequency) {
    return 1.0 - smoothstep(0.12, 0.45, length(fwidth(vPoint)) * frequency);
  }
  float fbm(vec3 p) {
    float sum = 0.0;
    float weight = 0.5;
    for (int octave = 0; octave < 4; octave++) {
      sum += weight * noise(p);
      p = p * 2.03 + 7.1;
      weight *= 0.5;
    }
    return sum;
  }
`;

const PLANET_FRAGMENT = `
  uniform int uKind;
  uniform float uCap;
  uniform float uBands;
  uniform float uSpot;
  uniform float uClouds;
  uniform vec3 uLight;
  uniform float uBrightness;
  void main() {
    vec3 p = normalize(vPoint);
    vec3 color;
    if (uKind == 0) {
      // Rock: dark and light plains, fine mottling, optional polar caps.
      float detail = fbm(p * 9.0);
      color = mix(uColors[0], uColors[1], smoothstep(0.3, 0.62, fbm(p * 2.6 + 3.0)));
      color *= 0.72 + 0.6 * detail;
      float grain = fbm(p * 34.0 + 2.0 * fbm(p * 12.0)) - 0.47;
      color *= 1.0 + 0.55 * grain * visible(34.0);
      color = mix(color, uColors[2], smoothstep(uCap, uCap + 0.05, abs(p.y) + 0.08 * (detail - 0.5)));
    } else if (uKind == 1) {
      // Thick clouds, drawn out along the latitude.
      float swirl = fbm(p * 2.0);
      vec3 drawn = vec3(p.x * 1.6, p.y * 5.0, p.z * 1.6) + swirl * 1.5;
      color = mix(uColors[0], uColors[1], smoothstep(0.2, 0.75, fbm(drawn)));
      color *= 1.0 + 0.22 * (fbm(drawn * 5.0) - 0.47) * visible(25.0);
    } else if (uKind == 2) {
      // Gas giant: uneven bands with ragged edges, darker poles.
      float y = p.y + 0.07 * (fbm(vec3(p.x * 4.0, p.y * 12.0, p.z * 4.0)) - 0.5);
      float band = 0.5 + 0.5 * sin(y * uBands + 1.6 * sin(y * uBands * 0.43));
      color = mix(uColors[0], uColors[1], band * 0.85);
      color = mix(color, uColors[2], 0.6 * smoothstep(0.6, 0.98, abs(p.y)));
      vec3 offset = (p - vec3(0.3, -0.36, 0.88)) * vec3(1.0, 1.8, 1.0);
      float r = length(offset);
      // Streams within the bands, drawn out along them and curling; they part
      // around the spot.
      vec3 stream = vec3(p.x * 5.0, p.y * 30.0, p.z * 5.0);
      stream.y += uSpot * 5.0 * sign(offset.y) * (1.0 - smoothstep(0.2, 0.5, r));
      stream += 2.2 * (fbm(vec3(p.x * 6.0, p.y * 14.0, p.z * 6.0)) - 0.47);
      float fine = visible(30.0);
      color = mix(color, uColors[2], 0.75 * fine * smoothstep(0.5, 0.78, fbm(stream)));
      color *= 1.0 + 0.5 * fine * (fbm(stream * 1.7 + 9.0) - 0.47);
      color = mix(color, uColors[0], 0.7 * uSpot * fine * (1.0 - smoothstep(0.0, 0.07, abs(r - 0.29))));
      vec3 spot = vec3(0.52, 0.09, 0.035);
      spot *= 1.0 + fine * (0.55 * smoothstep(0.03, 0.2, r) - 0.25 + 0.7 * (fbm(vec3(r * 34.0, offset.xy * 9.0)) - 0.47));
      color = mix(color, spot, uSpot * (1.0 - smoothstep(0.17, 0.27, r)));
    } else {
      color = mix(uColors[0], uColors[1], smoothstep(-0.7, 1.0, p.y + 0.5 * (fbm(vec3(p.x, p.y * 6.0, p.z)) - 0.5)));
      // Faint bands, and on Neptune thin white clouds.
      color *= 1.0 + 0.16 * (fbm(vec3(p.x * 1.5, p.y * 11.0, p.z * 1.5)) - 0.47);
      float wisps = fbm(vec3(p.x * 3.0, p.y * 24.0, p.z * 3.0) + 1.5 * fbm(p * 4.0));
      float belt = smoothstep(0.1, 0.3, abs(p.y)) * (1.0 - smoothstep(0.5, 0.75, abs(p.y)));
      color = mix(color, vec3(0.9, 0.95, 1.0), 0.75 * uClouds * belt * visible(24.0) * smoothstep(0.6, 0.76, wisps));
    }
    // Lit by the Sun; the night side stays faintly visible.
    float day = smoothstep(-0.2, 0.9, dot(vWorldNormal, uLight));
    float edge = max(dot(vWorldNormal, vToCamera), 0.0);
    color *= (0.16 + 0.95 * day) * (0.62 + 0.38 * edge) * uBrightness;
    color *= 1.0 + 0.35 * uHover;
    gl_FragColor = vec4(color, uOpacity);
    #include <colorspace_fragment>
  }
`;

const CRATER_FRAGMENT = `
  uniform vec3 uLight;
  uniform float uSeas;
  // Craters scattered over the sphere, about one per cell of the noise grid:
  // x is the height (bowl and raised rim), y how bright the fresh dust is.
  // No crater reaches past the 2 x 2 x 2 nearest cells. Whole numbers go into
  // the hash: they add up exactly, so every cell finds the same crater.
  vec2 craters(vec3 p, float seed) {
    vec3 cell = floor(p - 0.5);
    vec2 sum = vec2(0.0);
    for (int x = 0; x <= 1; x++) for (int y = 0; y <= 1; y++) for (int z = 0; z <= 1; z++) {
      vec3 id = cell + vec3(x, y, z);
      vec3 center = id + 0.2 + 0.6 * vec3(hash(id + seed), hash(id + seed + 37.0), hash(id + seed + 91.0));
      float size = mix(0.12, 0.43, pow(hash(id + seed + 53.0), 2.0));
      float r = distance(p, center) / size;
      if (r > 1.6) continue;
      sum.x += size * (smoothstep(0.45, 1.0, r) * (1.0 - smoothstep(1.0, 1.6, r)) * 0.5
        - (1.0 - smoothstep(0.35, 0.95, r)) * 0.5);
      sum.y += (1.0 - smoothstep(0.7, 1.6, r)) * step(0.86, hash(id + seed + 19.0));
    }
    return sum;
  }
  void main() {
    vec3 p = normalize(vPoint);
    // The dark "seas", mostly on the side facing the Earth as on the real Moon.
    float seas = uSeas * smoothstep(0.47, 0.58, fbm(p * 1.9 + 4.2) + 0.1 * p.z);
    vec2 large = craters(p * 3.2, 1.0) * visible(8.0);
    vec2 small = craters(p * 8.0, 7.0) * visible(22.0);
    vec2 tiny = craters(p * 19.0, 15.0) * visible(60.0);
    float height = 0.2 * large.x * (1.0 - 0.6 * seas) + 0.1 * small.x + 0.045 * tiny.x
      + 0.03 * fbm(p * 14.0) * visible(60.0);
    vec3 color = mix(uColors[1], uColors[0], 0.85 * seas);
    color *= (0.8 + 0.4 * fbm(p * 7.0)) * (1.0 + 0.3 * (fbm(p * 30.0) - 0.47) * visible(30.0));
    color = mix(color, uColors[2], clamp(0.4 * large.y + 0.3 * small.y, 0.0, 0.5));
    // Relief: the normal leans with the height's slope on the screen.
    vec3 normal = normalize(vWorldNormal);
    vec3 dx = dFdx(vWorldNormal);
    vec3 dy = dFdy(vWorldNormal);
    vec3 acrossX = cross(dy, normal);
    vec3 acrossY = cross(normal, dx);
    float area = dot(dx, acrossX);
    vec3 slope = sign(area) * (dFdx(height) * acrossX + dFdy(height) * acrossY);
    vec3 bumped = normalize(abs(area) * normal - slope);
    // Lit by the Sun; the light from the globe keeps the rest well visible.
    float day = smoothstep(-0.1, 0.85, dot(bumped, uLight));
    float edge = max(dot(bumped, vToCamera), 0.0);
    color *= (0.5 + 0.6 * day) * (0.5 + 0.5 * edge) * (1.0 + 0.25 * uHover);
    gl_FragColor = vec4(color, uOpacity);
    #include <colorspace_fragment>
  }
`;

const RING_FRAGMENT = `
  void main() {
    // 0 at the inner edge, 1 at the outer one; the gap is the Cassini division.
    float r = (length(vPoint.xy) - 1.24) / 1.03;
    float density = 0.45 + 0.4 * smoothstep(0.1, 0.45, r) - 0.25 * smoothstep(0.78, 0.9, r);
    density *= 0.82 + 0.36 * noise(vec3(r * 42.0, 0.0, 0.0));
    density *= 1.0 - 0.92 * (1.0 - smoothstep(0.02, 0.05, abs(r - 0.7)));
    density *= smoothstep(0.0, 0.04, r) * (1.0 - smoothstep(0.96, 1.0, r));
    gl_FragColor = vec4(mix(uColors[1], uColors[0], r) * (0.85 + 0.3 * uHover), density * uOpacity);
    #include <colorspace_fragment>
  }
`;

const SUN_FRAGMENT = `
  void main() {
    float facing = max(dot(vWorldNormal, vToCamera), 0.0);
    vec3 color = mix(uColors[2], uColors[1], smoothstep(0.0, 0.45, facing));
    color = mix(color, uColors[0], smoothstep(0.3, 1.0, facing));
    vec3 p = normalize(vPoint);
    color *= 0.93 + 0.14 * fbm(p * 11.0) + 0.06 * uHover;
    // Boiling grains and a few dark spots, seen from near.
    float near = visible(30.0);
    color *= 1.0 + 0.3 * near * (fbm(p * 30.0 + 2.0 * fbm(p * 9.0)) - 0.47);
    color *= 1.0 - 0.6 * near * smoothstep(0.7, 0.8, fbm(p * 5.0 + 11.0)) * (1.0 - smoothstep(0.3, 0.6, abs(p.y)));
    gl_FragColor = vec4(color, uOpacity);
    #include <colorspace_fragment>
  }
`;

const GLOW_VERTEX = `
  uniform float uSize;
  varying vec2 vOffset;
  void main() {
    vOffset = position.xy;
    vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    gl_Position = projectionMatrix * (center + vec4(position.xy * uSize, 0.0, 0.0));
  }
`;

const GLOW_FRAGMENT = `
  uniform float uOpacity;
  uniform float uHover;
  varying vec2 vOffset;
  void main() {
    float r = length(vOffset);
    float falloff = pow(max(1.0 - r, 0.0), 3.2);
    vec3 color = mix(vec3(1.0, 0.42, 0.16), vec3(1.0, 0.82, 0.5), falloff);
    gl_FragColor = vec4(color, falloff * (0.75 + 0.2 * uHover) * uOpacity);
  }
`;
