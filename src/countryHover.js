import * as THREE from 'three';
import { geoEquirectangular, geoPath } from 'd3-geo';
import isoCountries from 'i18n-iso-countries';
import trLocale from 'i18n-iso-countries/langs/tr.json';
import readings from '../data/readings.json';
import { componentContains } from './polygonClusters.js';
import { strings } from './strings.js';

isoCountries.registerLocale(trLocale);

// Names used instead of the ISO list's Turkish name: XK and XC have none, PS
// is listed as "Filistin Bölgeleri" (here: "Filistin").
const NAME_OVERRIDES = { XK: 'Kosova', XC: 'Kuzey Kıbrıs', PS: 'Filistin' };
// Flag size in the card (CSS px); the atlas cell is 128 x 80.
const FLAG_WIDTH = 48;
const PICK_INTERVAL_MS = 50;
const HIGHLIGHT_EASE_MS = 160;
// Selections of the solar system share `code` with the countries.
const BODY_PREFIX = 'body:';
// The globe itself, seen from another body.
export const EARTH = 'earth';

// Hover (mouse) or tap (touch) on a country: the country is highlighted on
// the globe through a mask texture (the country's polygons drawn white into
// a small equirectangular canvas, redrawn only when the country changes)
// and a card shows its Turkish name, flag, phrase and how to read the phrase
// in Turkish letters (data/readings.json; none for Turkish itself).
// Off the globe the same card shows facts about the Sun, Moon or planet there.
// Hit testing is done on the CPU against the same planar polygon parts the
// placement uses, so no ID texture has to be read back from the GPU.
export class CountryHover {
  constructor({ canvas, camera, globe, uniforms, countries, solarSystem, maskWidth }) {
    this.canvas = canvas;
    this.camera = camera;
    this.globe = globe;
    this.uniforms = uniforms;
    this.countries = countries;
    this.solarSystem = solarSystem;
    this.components = [...countries.grouped]
      .filter(([code]) => code !== 'AQ')
      .flatMap(([, clusters]) => clusters.flatMap(cluster => cluster.components));
    this.featuresByCode = new Map();
    for (const { code, feature } of countries.features) {
      if (!code || code === 'AQ') continue;
      if (!this.featuresByCode.has(code)) this.featuresByCode.set(code, []);
      this.featuresByCode.get(code).push(feature);
    }

    this.mask = document.createElement('canvas');
    this.mask.width = maskWidth;
    this.mask.height = maskWidth / 2;
    this.maskContext = this.mask.getContext('2d');
    this.maskPath = geoPath(geoEquirectangular()
      .scale(maskWidth / (2 * Math.PI))
      .translate([maskWidth / 2, maskWidth / 4]), this.maskContext);
    this.maskTexture = new THREE.CanvasTexture(this.mask);
    this.maskTexture.colorSpace = THREE.NoColorSpace;
    this.maskTexture.generateMipmaps = false;
    this.maskTexture.minFilter = THREE.LinearFilter;
    this.maskTexture.magFilter = THREE.LinearFilter;
    uniforms.uHighlightMask.value = this.maskTexture;

    this.code = null;
    this.enabled = true;
    this.level = 0;
    this.pointer = null;
    this.dragging = false;
    this.docked = false;
    this.lastPickAt = 0;
    this.raycaster = new THREE.Raycaster();
    this.sphere = new THREE.Sphere(new THREE.Vector3(), 1);
    this.hit = new THREE.Vector3();
    this.card = createCard();
    this.bindEvents();
  }

  bindEvents() {
    this.canvas.addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse') return;
      this.pointer = { x: event.clientX, y: event.clientY };
      this.dragging = event.buttons !== 0;
    }, { passive: true });
    this.canvas.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'mouse') return;
      this.pointer = null;
      this.select(null);
    }, { passive: true });
    this.canvas.addEventListener('pointerup', event => {
      if (event.pointerType === 'mouse') this.dragging = false;
    }, { passive: true });
  }

  // A touch tap selects the country under it (card docked at the bottom);
  // a tap on the ocean clears the selection.
  tap(code) {
    this.docked = true;
    this.select(code);
  }

  update(now, deltaMs) {
    if (this.enabled && this.pointer && !this.docked && now - this.lastPickAt >= PICK_INTERVAL_MS) {
      this.lastPickAt = now;
      const code = this.dragging ? null : this.pick(this.pointer.x, this.pointer.y);
      // The body the camera is at needs no card: its panel tells more.
      const body = bodyId(code);
      this.select(body && body === this.solarSystem.visited ? null : code);
    }
    if (this.pointer && this.code && !this.docked) placeCard(this.card, this.pointer);
    const body = bodyId(this.code);
    this.solarSystem.update(body, deltaMs);
    const target = this.code && this.code !== EARTH && !body ? 1 : 0;
    const step = deltaMs / HIGHLIGHT_EASE_MS;
    this.level = target > this.level
      ? Math.min(target, this.level + step)
      : Math.max(target, this.level - step);
    this.uniforms.uHighlight.value = this.level * this.level * (3 - 2 * this.level);
  }

  // Off while the province map is open and in the orbit of a planet.
  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) this.select(null);
  }

  pick(clientX, clientY, touch = this.docked) {
    const point = this.lonLatAt(clientX, clientY);
    const rect = this.canvas.getBoundingClientRect();
    if (this.solarSystem.visited) {
      const seen = this.solarSystem.pickAround(clientX, clientY, rect, touch);
      return seen && seen !== EARTH ? BODY_PREFIX + seen : seen;
    }
    const body = this.solarSystem.pick(clientX, clientY, rect, touch, point !== null);
    if (body) return BODY_PREFIX + body;
    return point && this.codeAt(...point);
  }

  // Longitude and latitude under a screen point, or null off the globe.
  lonLatAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      (clientX - rect.left) / rect.width * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    if (!this.raycaster.ray.intersectSphere(this.sphere, this.hit)) return null;
    this.globe.worldToLocal(this.hit);
    // Inverse of the lon/lat -> sphere mapping used by the textures and
    // flight sprites: (cos lat cos lon, sin lat, -cos lat sin lon).
    const lat = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(this.hit.y, -1, 1)));
    const lon = THREE.MathUtils.radToDeg(Math.atan2(-this.hit.z, this.hit.x));
    return [lon, lat];
  }

  codeAt(lon, lat) {
    for (const component of this.components) {
      if (componentContains(component, [lon, lat])) return component.code;
    }
    return null;
  }

  select(code) {
    if (code === this.code) return;
    this.code = code;
    this.canvas.classList.toggle('clickable', code === 'TR' || code === EARTH || bodyId(code) !== null);
    if (!code || code === EARTH) {
      this.card.root.classList.remove('visible');
      return;
    }
    const body = bodyId(code);
    if (body) {
      fillBodyCard(this.card, this.solarSystem.bodies.get(body).data);
    } else {
      this.drawMask(code);
      // Restart the ease so a new country rises instead of swapping in place.
      this.level = Math.min(this.level, 0.35);
      fillCard(this.card, code, this.countries);
    }
    this.card.root.classList.toggle('docked', this.docked);
    if (this.docked) this.card.root.style.transform = '';
    else if (this.pointer) placeCard(this.card, this.pointer);
    this.card.root.classList.add('visible');
  }

  drawMask(code) {
    const context = this.maskContext;
    context.clearRect(0, 0, this.mask.width, this.mask.height);
    context.fillStyle = '#fff';
    context.beginPath();
    for (const feature of this.featuresByCode.get(code) || []) this.maskPath(feature);
    context.fill('evenodd');
    this.maskTexture.needsUpdate = true;
  }
}

// The Sun, Moon or planet a selection stands for, or null for a country.
export function bodyId(code) {
  return code?.startsWith(BODY_PREFIX) ? code.slice(BODY_PREFIX.length) : null;
}

function createCard() {
  const root = document.createElement('div');
  root.className = 'country-card';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  const flag = document.createElement('div');
  flag.className = 'country-card__flag';
  const body = document.createElement('div');
  body.className = 'country-card__body';
  const name = document.createElement('div');
  name.className = 'country-card__name';
  const phrase = document.createElement('div');
  phrase.className = 'country-card__phrase';
  const reading = document.createElement('div');
  reading.className = 'country-card__reading';
  const facts = document.createElement('dl');
  facts.className = 'country-card__facts';
  const features = document.createElement('ul');
  features.className = 'country-card__features';
  const note = document.createElement('div');
  note.className = 'country-card__note';
  body.append(name, phrase, reading, facts, features, note);
  root.append(flag, body);
  (document.querySelector('#app') || document.body).append(root);
  return { root, flag, name, phrase, reading, facts, features, note };
}

// Card of the Sun, the Moon or a planet: a disc in its colors instead of the flag, and
// short facts and what sets it apart instead of the phrase.
function fillBodyCard(card, { name, swatch, facts, features }) {
  card.root.classList.add('is-body');
  card.name.textContent = name;
  card.facts.replaceChildren(...Object.entries(facts).flatMap(([key, value]) => [
    Object.assign(document.createElement('dt'), { textContent: strings.bodyFacts[key] }),
    Object.assign(document.createElement('dd'), { textContent: value })
  ]));
  card.features.replaceChildren(...features.map(text =>
    Object.assign(document.createElement('li'), { textContent: text })));
  card.note.textContent = strings.orbitHint;
  card.flag.hidden = false;
  card.flag.removeAttribute('style');
  card.flag.style.background =
    `radial-gradient(circle at 35% 30%, ${swatch[0]}, ${swatch[1]} 80%)`;
}

function fillCard(card, code, { selected, love, flags }) {
  card.root.classList.remove('is-body');
  card.name.textContent = NAME_OVERRIDES[code] ||
    isoCountries.getName(code, 'tr') || love[code]?.name || code;
  const language = selected.get(code);
  const script = language?.script || 'Latn';
  card.phrase.textContent = language?.text || '♥';
  card.phrase.lang = language?.code || '';
  card.phrase.dir = script === 'Arab' || script === 'Hebr' || script === 'Thaa' ? 'rtl' : 'ltr';
  card.phrase.style.fontFamily =
    `"Love-${script}", "Love-Latn-Vi", "Noto Sans", system-ui, sans-serif`;
  const reading = readings[language?.code]?.[language.text];
  card.reading.hidden = !reading;
  card.note.textContent = code === 'TR' ? strings.provinceHint : '';
  card.reading.textContent = reading || '';
  // FLAG_EXCLUDE codes have no rect: no flag in the card either.
  const rect = flags.rects.get(code);
  card.flag.hidden = !rect;
  if (rect) {
    card.flag.removeAttribute('style');
    const scale = FLAG_WIDTH / rect.width;
    Object.assign(card.flag.style, {
      width: `${FLAG_WIDTH}px`,
      height: `${Math.round(rect.height * scale)}px`,
      backgroundImage: 'url("./data/flags.webp")',
      backgroundSize: `${flags.width * scale}px ${flags.height * scale}px`,
      backgroundPosition: `${-rect.x * scale}px ${-rect.y * scale}px`
    });
  }
}

function placeCard(card, pointer) {
  const offset = 18;
  const { offsetWidth: width, offsetHeight: height } = card.root;
  let x = pointer.x + offset;
  let y = pointer.y + offset;
  if (x + width > window.innerWidth - 8) x = pointer.x - offset - width;
  if (y + height > window.innerHeight - 8) y = pointer.y - offset - height;
  card.root.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
}
