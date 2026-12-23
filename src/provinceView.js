import * as THREE from 'three';
import { config } from './config.js';
import { strings } from './strings.js';
import { ProvinceMap, decodeProvinces, globePoint, provinceAt } from './provinceMap.js';

const FLIGHT_SECONDS = 1.7;
const REDUCED_FLIGHT_SECONDS = 0.3;
const FADE_SECONDS = 0.6;
// The map starts to show at this share of the flight in.
const FADE_START = 0.6;
const PICK_INTERVAL_MS = 50;
// Free space around the country when it is fitted (CSS px).
const FIT_MARGIN = { side: 14, top: 64, bottom: 84 };
// Where the screen center may go while the map is open (degrees).
const PAN_BOUNDS = { west: 26, east: 44.6, south: 36, north: 42 };

// A province as the note bubble knows it.
const placeOf = province => province && { id: `province/${province.code}`, title: province.name, province };

// Clicking Turkey: the globe turns the country to the camera, which moves in,
// and its 81 provinces appear on it, with their names. Dragging and zooming
// keep working inside bounds; a button (or Escape) flies back. A click on a
// province opens its bubble, where the user keeps a note and photos; hovering
// a province that has any shows them.
export class ProvinceView {
  constructor({ canvas, camera, controls, spin, hover, notes, reducedMotion }) {
    Object.assign(this, { canvas, camera, controls, spin, hover, notes });
    this.flightSeconds = reducedMotion ? REDUCED_FLIGHT_SECONDS : FLIGHT_SECONDS;
    this.map = null;
    // 'closed' -> 'opening' (flight in) -> 'open' -> 'closing' (flight out)
    this.state = 'closed';
    this.level = 0;
    this.flight = null;
    this.hovered = null;
    this.pointer = null;
    this.lastPickAt = 0;
    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.className = 'back-button province-back';
    this.button.textContent = strings.backToGlobe;
    this.button.hidden = true;
    canvas.after(this.button);
    this.button.addEventListener('click', () => this.close());
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.active && !this.notes.back()) this.close();
    });
    canvas.addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse') return;
      this.pointer = { x: event.clientX, y: event.clientY, dragging: event.buttons !== 0 };
    }, { passive: true });
    canvas.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'mouse') return;
      this.pointer = null;
      this.point(null);
    }, { passive: true });
    // A rotated phone fits the country at another distance.
    window.addEventListener('resize', () => {
      if (this.state !== 'open') return;
      this.fit();
      this.controls.maxDistance = this.fitDistance * 1.12;
    });
    this.setState('closed');
  }

  get active() {
    return this.state !== 'closed';
  }

  setState(state) {
    this.state = state;
    this.canvas.dataset.provinceView = state;
  }

  async load() {
    this.loading ??= fetch('./data/provinces-tr.json')
      .then(response => {
        if (!response.ok) throw new Error(`Province data: HTTP ${response.status}`);
        return response.json();
      })
      .then(data => {
        this.map = new ProvinceMap(this.camera, this.spin.root, decodeProvinces(data));
        this.map.canvas.setAttribute('aria-label', strings.provinceMapLabel);
      })
      .catch(error => {
        // Let the next click try again (e.g. after a lost connection).
        this.loading = null;
        throw error;
      });
    return this.loading;
  }

  async open() {
    if (this.active) return;
    this.setState('opening');
    this.hover.setEnabled(false);
    try {
      await this.load();
    } catch (error) {
      console.warn(error.message);
      this.hover.setEnabled(true);
      this.setState('closed');
      return;
    }
    this.returnDistance = Math.max(this.camera.position.length(), config.MIN_DISTANCE);
    this.fly(this.fit());
    this.button.hidden = false;
  }

  // Also turns back halfway through the flight in.
  async close() {
    const closable = () => this.state === 'open' || (this.state === 'opening' && this.flight);
    // A note that is being written is saved first; if that fails, it stays.
    if (!closable() || !await this.notes.leave() || !closable()) return;
    this.setState('closing');
    this.setPanBounds(false);
    this.button.hidden = true;
    this.point(null);
    this.fly({ distance: this.returnDistance });
  }

  // Turns the globe to a view ({ lon, lat, roll }, default: as it is) and
  // moves the camera, which keeps its direction, to a distance.
  fly(target) {
    const from = { ...this.spin.view(), distance: this.camera.position.length() };
    this.flight = { from, to: { ...from, ...target }, progress: 0 };
    this.controls.enabled = false;
    this.spin.enabled = false;
    this.spin.stop();
    this.controls.minDistance = config.PROVINCE_MIN_DISTANCE;
    this.controls.maxDistance = config.MAX_DISTANCE;
  }

  // The middle of the country, as close as the whole country fits between
  // the margins.
  fit() {
    const { west, east, south, north } = this.map.provinces.reduce((box, { bounds }) => ({
      west: Math.min(box.west, bounds[0]),
      south: Math.min(box.south, bounds[1]),
      east: Math.max(box.east, bounds[2]),
      north: Math.max(box.north, bounds[3])
    }), { west: 180, south: 90, east: -180, north: -90 });
    const [width, height] = [window.innerWidth, window.innerHeight];
    const center = { lon: (west + east) / 2, lat: (south + north) / 2, roll: 0 };
    const direction = globePoint(center.lon, center.lat);
    const edge = [];
    for (let step = 0; step <= 8; step++) {
      const lon = west + (east - west) * step / 8;
      edge.push(globePoint(lon, south), globePoint(lon, north));
    }
    const camera = this.camera.clone();
    const fits = distance => {
      camera.position.copy(direction).multiplyScalar(distance);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      return edge.every(point => {
        const { x, y } = point.clone().project(camera);
        const [screenX, screenY] = [(x + 1) / 2 * width, (1 - y) / 2 * height];
        return screenX >= FIT_MARGIN.side && screenX <= width - FIT_MARGIN.side &&
          screenY >= FIT_MARGIN.top && screenY <= height - FIT_MARGIN.bottom;
      });
    };
    let [near, far] = [config.PROVINCE_MIN_DISTANCE, config.CAMERA_DISTANCE];
    for (let step = 0; step < 24; step++) {
      const middle = (near + far) / 2;
      if (fits(middle)) far = middle;
      else near = middle;
    }
    this.fitDistance = far;
    return { ...center, distance: far };
  }

  setPanBounds(on) {
    this.spin.bounds = on ? PAN_BOUNDS : null;
    // The whole screen is map: nothing around it to look at.
    this.controls.enableRotate = !on;
  }

  // After the controls update, which place the camera.
  updateFlight(frameSeconds) {
    const flight = this.flight;
    if (!flight) return;
    flight.progress = Math.min(1, flight.progress + frameSeconds / this.flightSeconds);
    const t = flight.progress;
    const eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
    const { from, to } = flight;
    const between = key => THREE.MathUtils.lerp(from[key], to[key], eased);
    this.spin.setView({ lon: between('lon'), lat: between('lat'), roll: between('roll') });
    this.camera.position.setLength(between('distance'));
    if (t < 1) return;
    this.flight = null;
    this.controls.enabled = true;
    this.spin.enabled = true;
    if (this.state === 'opening') {
      this.controls.maxDistance = this.fitDistance * 1.12;
      this.setPanBounds(true);
      this.setState('open');
    } else {
      this.controls.minDistance = config.MIN_DISTANCE;
      this.hover.setEnabled(true);
      this.setState('closed');
    }
  }

  // After the scene is rendered, so the map uses the very same camera.
  update(now, frameSeconds, pixelRatio) {
    if (!this.map) return;
    const shown = this.state === 'open' || (this.state === 'opening' && this.flight?.progress >= FADE_START);
    const step = frameSeconds / FADE_SECONDS;
    this.level = shown ? Math.min(1, this.level + step) : Math.max(0, this.level - step);
    if (this.state === 'open' && this.pointer && now - this.lastPickAt >= PICK_INTERVAL_MS) {
      this.lastPickAt = now;
      this.point(this.pointer.dragging ? null : this.pick(this.pointer.x, this.pointer.y));
    }
    const [width, height] = [window.innerWidth, window.innerHeight];
    const shownProvince = this.notes.place?.province;
    this.map.draw(this.level, shownProvince ?? this.hovered, width, height, pixelRatio);
    if (shownProvince) this.notes.placeAt(this.map.project(shownProvince.labelPoint, width, height));
  }

  // The province under the mouse, or null.
  point(province) {
    this.hovered = province;
    this.canvas.classList.toggle('clickable', Boolean(province));
    this.notes.preview(placeOf(province));
  }

  // A click or tap opens the bubble of the province, one beside the country
  // closes it.
  tap(event) {
    if (this.state !== 'open') return;
    const province = this.pick(event.clientX, event.clientY);
    if (province) this.notes.open(placeOf(province), event.pointerType !== 'mouse');
    else this.notes.leave();
  }

  pick(clientX, clientY) {
    const point = this.hover.lonLatAt(clientX, clientY);
    return point && provinceAt(this.map.provinces, ...point);
  }
}
