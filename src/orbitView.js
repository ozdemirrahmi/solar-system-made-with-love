import * as THREE from 'three';
import { config } from './config.js';
import { bodyId, EARTH } from './countryHover.js';
import { ItemView } from './itemView.js';
import { globeRadius } from './solarSystem.js';
import { strings } from './strings.js';

const FLIGHT_SECONDS = 2.8;
const REDUCED_FLIGHT_SECONDS = 0.3;
// From the view beside the panel to the default one, and back.
const CHANGE_SECONDS = 0.9;
const REDUCED_CHANGE_SECONDS = 0.15;
// The panel comes in at this share of the flight.
const PANEL_FROM = 0.6;
// Free space kept above and below the body (CSS px).
const FIT_MARGIN = 16;
// The body's radius, as a share of the free height and width.
const FIT_SHARE = { height: 0.36, width: 0.42 };
// Saturn's ring, in planet radii (solarSystem.js).
const RING_REACH = 2.27;
// Of the width, how much Saturn's ring takes in the default view.
const RING_SHARE = 0.92;
// Beside the panel the user may zoom out to this many fitted distances.
const ZOOM_OUT = 2.4;
// The camera cuts off what is nearer than 0.1 (globe.js): it stays this far
// from the body and this far from the top of its item.
const SURFACE_CLEARANCE = 0.12;
const ITEM_CLEARANCE = 0.105;
// The camera arrives where at least this much of the lit side shows: the
// angle between it and the sunlight, seen from the body.
const MAX_PHASE = THREE.MathUtils.degToRad(48);
// At the Moon it arrives on the far side, this far around it, so that the
// globe rises beside the Moon: on its left, on tall screens above it.
const MOON_SIDE = THREE.MathUtils.degToRad(56);
// The camera never comes nearer to the globe's center than this.
const GLOBE_CLEARANCE = 1.15;

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
const HALF_FOV_TAN = Math.tan(THREE.MathUtils.degToRad(19));

// Clicking the Sun, the Moon or a planet: the camera flies there, and a panel
// at the side tells more about it. Closing the panel (or Escape) stays there
// and shows the body the way the globe is seen by default. The
// controls are the globe's: the left button or a finger on it turns the body in
// place, the right one or a finger beside it looks around. In orbit (panel open) nothing else can be
// hovered or clicked. After leaving it everything can, as from the globe: a
// click on the body opens the panel again, one on another body leads there, and
// one on the Earth back to exactly the view the user left; there is no button
// for that. The body's hidden item can be clicked with the panel and without
// (itemView.js).
export class OrbitView {
  constructor({ canvas, camera, controls, spin, hover, solarSystem, notes, reducedMotion }) {
    Object.assign(this, { canvas, camera, controls, spin, hover, solarSystem, notes });
    this.items = new ItemView({ canvas, camera, solarSystem, notes });
    this.flightSeconds = reducedMotion ? REDUCED_FLIGHT_SECONDS : FLIGHT_SECONDS;
    this.changeSeconds = reducedMotion ? REDUCED_CHANGE_SECONDS : CHANGE_SECONDS;
    // 'closed' -> 'opening' (flight there) -> 'open' (panel) <-> 'resting'
    // (default view) -> 'opening' (another body) or 'closing' (flight back)
    this.state = 'closed';
    // 0 where the flight starts (going back: at the globe), 1 at the body.
    this.progress = 0;
    // 1: the picture makes room for the panel, 0: the body is in the middle.
    this.shift = 0;
    this.change = null;
    this.body = null;
    this.panel = createPanel(() => this.rest());
    canvas.after(this.panel.root);
    window.addEventListener('keydown', event => {
      // The bubble of the item first, then the panel.
      if (event.key === 'Escape' && this.active && !this.notes.back()) this.rest();
    });
    window.addEventListener('resize', () => {
      if (this.state === 'opening') this.arrival.distance = this.fit();
      if (this.state === 'open') this.changeTo(1);
    });
    this.setState('closed');
  }

  get active() {
    return this.state !== 'closed';
  }

  setState(state) {
    this.state = state;
    this.canvas.dataset.orbitView = state;
    this.canvas.classList.toggle('orbiting', state !== 'closed');
    // At a body it comes back when the default view is reached.
    this.hover.setEnabled(state === 'closed');
  }

  // Distance of the camera, in radii of the body.
  get radii() {
    return this.camera.position.distanceTo(this.body.position) / this.body.radius;
  }

  // From the globe or, in the default view, from another body.
  open(id) {
    if (this.state !== 'closed' && !this.settled) return;
    const pose = { position: this.camera.position.clone(), quaternion: this.camera.quaternion.clone() };
    if (this.state === 'closed') this.home = pose;
    this.from = pose;
    this.body = this.solarSystem.bodies.get(id);
    this.canvas.dataset.orbitBody = id;
    this.progress = 0;
    this.panelWanted = true;
    this.setState('opening');
    this.solarSystem.visit(id);
    this.holdControls();
    this.panel.fill(this.body.data);
    this.panel.root.hidden = false;
    this.arrival = { direction: this.arrivalDirection(), distance: this.fit() };
    this.solarSystem.hideItem(this.arrival.direction, this.flightSeconds);
  }

  showPanel() {
    this.panel.root.hidden = false;
    this.panel.root.classList.add('visible');
  }

  // Closes the panel and stays at the body, in the default view.
  rest() {
    if (this.state === 'opening') this.panelWanted = false;
    if (this.state !== 'open' && this.state !== 'opening') return;
    this.panel.root.classList.remove('visible');
    if (this.state === 'opening') return;
    this.setState('resting');
    this.changeTo(0);
  }

  // In the default view, not on the way to it.
  get settled() {
    return this.state === 'resting' && !this.change;
  }

  // The camera is at the body, not on the way.
  get there() {
    return this.state === 'open' || this.state === 'resting';
  }

  // A click or tap: in orbit only the item can be hit, in flight nothing.
  tap(event) {
    if (!this.there || this.items.tap(event) || !this.settled) return;
    const code = this.hover.pick(event.clientX, event.clientY, event.pointerType !== 'mouse');
    if (code === EARTH) this.close();
    else if (bodyId(code) === this.body.data.id) this.reopen();
    else if (bodyId(code)) this.open(bodyId(code));
  }

  reopen() {
    this.setState('open');
    this.showPanel();
    this.changeTo(1);
  }

  // Back to the globe.
  close() {
    if (!this.settled) return;
    const arm = this.camera.position.clone().sub(this.body.position);
    this.arrival = { distance: arm.length(), direction: arm.normalize() };
    this.from = this.home;
    this.progress = 1;
    this.setState('closing');
    this.solarSystem.visit(null);
    this.holdControls();
  }

  // During a flight. Called once the flight knows where it starts, because
  // using up the glide moves the camera.
  holdControls() {
    stopGlide(this.controls);
    this.controls.enabled = false;
    this.spin.enabled = false;
    this.spin.stop();
  }

  // Direction from the body to the camera when it arrives.
  arrivalDirection() {
    const { position, data } = this.body;
    const seen = this.from.position.clone().sub(position).normalize();
    if (data.id === 'sun') return seen;
    if (data.id === 'moon') {
      const outward = position.clone().normalize();
      const left = new THREE.Vector3().crossVectors(outward, UP);
      const up = new THREE.Vector3().crossVectors(left, outward);
      const [across, above] = this.freeArea().right ? [1, 0.25] : [0.45, 1];
      return leaned(outward, left.multiplyScalar(across).addScaledVector(up, above), MOON_SIDE);
    }
    const light = this.solarSystem.lightAt(position);
    const direction = light.angleTo(seen) <= MAX_PHASE ? seen : leaned(light, seen, MAX_PHASE);
    // OrbitControls cannot look straight down.
    direction.y = clamp(direction.y, -0.85, 0.85);
    return direction.normalize();
  }

  // Size of the screen that the panel leaves free, and how far the middle of
  // that part is from the middle of the screen (CSS px).
  freeArea() {
    const [width, height] = [window.innerWidth, window.innerHeight];
    const { offsetWidth, offsetHeight } = this.panel.root;
    const beside = offsetWidth < width * 0.7;
    const free = { width: width - (beside ? offsetWidth : 0), height: height - (beside ? 0 : offsetHeight) };
    return {
      width: free.width,
      height: free.height - 2 * FIT_MARGIN,
      right: (width - free.width) / 2,
      down: (height - free.height) / 2
    };
  }

  // Distance of the default view: the body looks as large as the globe does
  // when the page opens. Saturn is seen from farther, so that its ring fits.
  restDistance() {
    const { radius, data } = this.body;
    const distance = config.CAMERA_DISTANCE * radius;
    if (!data.ring) return distance;
    const ring = RING_REACH * radius / (RING_SHARE * HALF_FOV_TAN * this.camera.aspect);
    return clamp(ring, distance, distance * RING_REACH);
  }

  // Distance from which the body fills the free area well.
  fit() {
    const free = this.freeArea();
    const reach = this.body.data.ring ? RING_REACH : 1;
    const pixels = Math.min(free.height * FIT_SHARE.height, free.width * FIT_SHARE.width / reach);
    return this.body.radius * Math.hypot(1, window.innerHeight / 2 / HALF_FOV_TAN / pixels);
  }

  // After the controls update, which place the camera.
  updateFlight(frameSeconds) {
    if (!this.active) return;
    if (this.there) {
      if (this.change) this.updateChange(frameSeconds);
      const { spin } = this;
      if (spin.looksAround) spin.keepFacing(() => this.keepClear());
      else this.keepClear();
      this.solarSystem.held = spin.drag !== null || spin.looksAround || this.items.busy;
    } else {
      const opening = this.state === 'opening';
      const step = frameSeconds / this.flightSeconds;
      this.progress = clamp(this.progress + (opening ? step : -step), 0, 1);
      this.shift = opening ? smoothstep(eased(this.progress), 0.35, 1) : 0;
      this.placeCamera();
      if (opening && this.panelWanted && this.progress >= PANEL_FROM) this.showPanel();
      if (opening && this.progress === 1) this.arrive();
      if (!opening && this.progress === 0) this.leave();
    }
    this.shiftView();
    this.spin.globe.scale.setScalar(globeRadius(this.camera.position.length()));
  }

  // After the scene is rendered.
  update(now) {
    if (this.active) this.items.update(now, this.there);
  }

  // The distance shrinks by the same factor in equal times, so the approach
  // feels even from hundreds of units down to a few. The camera turns to the
  // body first and goes around it to the arrival side at the end.
  placeCamera() {
    const { camera, from, arrival, body } = this;
    const t = eased(this.progress);
    const arm = from.position.clone().sub(body.position);
    const distance = Math.exp(lerp(Math.log(arm.length()), Math.log(arrival.distance), t));
    const direction = between(arm.normalize(), arrival.direction, smoothstep(t, 0.4, 1));
    camera.position.copy(body.position).addScaledVector(direction, distance);
    this.keepClear();
    camera.lookAt(body.position);
    camera.quaternion.slerpQuaternions(from.quaternion, camera.quaternion.clone(), smoothstep(t, 0, 0.45));
  }

  arrive() {
    const { body, controls, spin } = this;
    this.solarSystem.arrived();
    controls.target.copy(body.position);
    controls.enabled = true;
    // The same controls as at the globe, now for this body.
    spin.turn(body.pivot, body.position, body.radius);
    spin.enabled = true;
    this.setState('open');
    this.limitZoom();
    if (!this.panelWanted) this.rest();
  }

  // Moves between the view beside the panel (1) and the default one (0),
  // keeping the side the body is seen from.
  changeTo(shift) {
    const distance = this.camera.position.distanceTo(this.body.position);
    this.change = {
      progress: 0,
      distance: [distance, shift ? this.fit() : this.restDistance()],
      shift: [this.shift, shift]
    };
    this.controls.minDistance = 0;
    this.controls.maxDistance = Infinity;
  }

  updateChange(frameSeconds) {
    const { change, camera, body } = this;
    change.progress = Math.min(1, change.progress + frameSeconds / this.changeSeconds);
    const share = smoothstep(change.progress, 0, 1);
    const [from, to] = change.distance;
    const arm = camera.position.clone().sub(body.position);
    camera.position.copy(body.position).add(arm.setLength(from * (to / from) ** share));
    this.shift = lerp(...change.shift, share);
    if (change.progress < 1) return;
    this.change = null;
    this.limitZoom();
    if (this.state !== 'resting') return;
    this.panel.root.hidden = true;
    this.hover.setEnabled(true);
  }

  // At the default view the limits are the globe's, in radii of the body.
  limitZoom() {
    const { radius } = this.body;
    const [nearest, farthest] = this.state === 'open'
      ? [this.fit(), this.fit() * ZOOM_OUT]
      : [this.restDistance(), Math.max(radius * config.MAX_DISTANCE, this.restDistance() * 1.5)];
    const top = radius * (1 + (this.solarSystem.item?.top ?? 0));
    this.controls.minDistance = Math.min(nearest,
      Math.max(radius * config.MIN_DISTANCE, radius + SURFACE_CLEARANCE, top + ITEM_CLEARANCE));
    this.controls.maxDistance = farthest;
  }

  leave() {
    const { camera, controls, home } = this;
    controls.target.set(0, 0, 0);
    controls.minDistance = config.MIN_DISTANCE;
    controls.maxDistance = config.MAX_DISTANCE;
    controls.enabled = true;
    this.spin.turn();
    this.spin.enabled = true;
    camera.position.copy(home.position);
    camera.quaternion.copy(home.quaternion);
    this.solarSystem.arrived();
    this.body = null;
    this.setState('closed');
  }

  // The Moon is so near the globe that a wide turn around it would lead
  // through the globe: slide along it instead.
  keepClear() {
    if (this.camera.position.length() >= GLOBE_CLEARANCE) return;
    this.camera.position.setLength(GLOBE_CLEARANCE);
    this.camera.lookAt(this.body.position);
  }

  // Moves the picture so that the body stands in the middle of the free area.
  shiftView() {
    if (!this.active) {
      this.camera.clearViewOffset();
      return;
    }
    const [width, height] = [window.innerWidth, window.innerHeight];
    const free = this.freeArea();
    this.camera.setViewOffset(width, height, free.right * this.shift, free.down * this.shift, width, height);
  }
}

// A drag glides on after it ends (damping), and would go on turning the view
// after the camera is somewhere else. Without damping OrbitControls uses up
// what is left in one update.
function stopGlide(controls) {
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = true;
}

function eased(t) {
  return t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
}

// Unit vector on the way from one to another, along the arc between them.
function between(from, to, share) {
  const turn = new THREE.Quaternion().setFromUnitVectors(from, to);
  return from.clone().applyQuaternion(new THREE.Quaternion().slerp(turn, share));
}

// `base` leaned by an angle toward another direction.
function leaned(base, toward, angle) {
  const side = toward.clone().addScaledVector(base, -toward.dot(base));
  if (side.lengthSq() < 1e-6) side.crossVectors(base, UP);
  return base.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side.normalize(), Math.sin(angle));
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// The side panel: name, facts, what sets the body apart, and more about it.
function createPanel(onClose) {
  const root = element('aside', 'orbit-panel');
  root.id = 'orbit-panel';
  root.hidden = true;
  const close = element('button', 'orbit-panel__close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', strings.closePanel);
  close.title = strings.closePanel;
  close.addEventListener('click', onClose);
  const fill = ({ name, facts, more, features, details }) => {
    root.setAttribute('aria-label', name);
    const { type, ...rest } = facts;
    const table = element('dl', 'orbit-panel__facts');
    for (const [key, value] of Object.entries({ ...rest, ...more })) {
      table.append(element('dt', '', strings.bodyFacts[key]), element('dd', '', value));
    }
    const list = element('ul', 'orbit-panel__features');
    list.append(...features.map(text => element('li', '', text)));
    const sections = Object.entries(details).flatMap(([title, text]) =>
      [element('h3', '', title), element('p', '', text)]);
    root.replaceChildren(close, element('h2', '', name), element('p', 'orbit-panel__type', type), list, table, ...sections);
    root.scrollTop = 0;
  };
  return { root, fill };
}
