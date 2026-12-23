import * as THREE from 'three';

// Dragging is smoothed like the OrbitControls damping (0.055 per 60 Hz frame).
const EASE_SECONDS = 0.295;
// A globe that ended up slanted (tilted, then seen from another side) stands
// up again while it is dragged.
const LEVEL_SECONDS = 0.25;
// The drag never tips the globe over its poles.
const MAX_LATITUDE = 88;
const DONE_DEGREES = 0.001;

const { degToRad, radToDeg, clamp } = THREE.MathUtils;

// The globe turns in place under the left button (or one finger), while the
// camera, the stars and the planets stay where they are. At a planet or the
// Moon the same drags turn that body instead (`turn`). Looking around is
// left to OrbitControls: only the right button or two fingers. The left button
// does nothing on the sky.
export class GlobeSpin {
  constructor(camera, root) {
    this.camera = camera;
    this.globe = root;
    this.root = root;
    this.enabled = true;
    // The province map: every drag turns the globe, inside these bounds
    // ({ west, east, south, north } of the point in the screen center).
    this.bounds = null;
    this.drag = null;
    this.pending = { lon: 0, lat: 0 };
    this.raycaster = new THREE.Raycaster();
    this.sphere = new THREE.Sphere(new THREE.Vector3(), 1);
  }

  // What the drags turn: an object with a quaternion, and the sphere on the
  // screen that belongs to it. Without arguments the globe.
  turn(root = this.globe, center = new THREE.Vector3(), radius = 1) {
    this.stop();
    this.root = root;
    this.sphere.set(center, radius);
  }

  attach(canvas) {
    this.canvas = canvas;
    canvas.addEventListener('pointerdown', event => this.press(event), { passive: true });
    canvas.addEventListener('pointermove', event => this.move(event), { passive: true });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, event => {
        if (this.drag?.id === event.pointerId) this.drag = null;
      }, { passive: true });
    }
    // OrbitControls does this too, but not while it is switched off.
    canvas.addEventListener('contextmenu', event => event.preventDefault());
  }

  useControls(controls) {
    this.controls = controls;
    controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
  }

  press(event) {
    const turns = this.turnsAt(event.clientX, event.clientY);
    const button = event.button === 0 || (event.button === 2 && this.bounds !== null);
    // A second finger ends the turn: two fingers zoom and look around.
    this.drag = this.enabled && turns && event.isPrimary && button
      ? { id: event.pointerId, x: event.clientX, y: event.clientY }
      : null;
  }

  move(event) {
    const drag = this.drag;
    if (!drag && !event.buttons) {
      this.canvas.classList.toggle('on-sky', !this.turnsAt(event.clientX, event.clientY));
    }
    if (drag?.id !== event.pointerId) return;
    // Same drag speed as looking around.
    const degreesPerPixel = 360 / this.canvas.clientHeight * this.controls.rotateSpeed;
    this.pending.lon -= (event.clientX - drag.x) * degreesPerPixel;
    this.pending.lat += (event.clientY - drag.y) * degreesPerPixel;
    drag.x = event.clientX;
    drag.y = event.clientY;
  }

  turnsAt(clientX, clientY) {
    return this.bounds !== null || this.isOnGlobe(clientX, clientY);
  }

  isOnGlobe(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(
      (clientX - rect.left) / rect.width * 2 - 1,
      1 - (clientY - rect.top) / rect.height * 2
    ), this.camera);
    return this.raycaster.ray.intersectsSphere(this.sphere);
  }

  stop() {
    this.drag = null;
    this.pending.lon = 0;
    this.pending.lat = 0;
  }

  // Applies the drag, and `autoDegrees` of slow rotation around the globe's
  // own axis. Runs after the controls have placed the camera.
  update(seconds, autoDegrees = 0) {
    const { pending } = this;
    const moving = Math.abs(pending.lon) + Math.abs(pending.lat) > DONE_DEGREES;
    if (!this.enabled || (!this.drag && !moving && !autoDegrees)) return;
    const view = this.view();
    const share = 1 - Math.exp(-seconds / EASE_SECONDS);
    const [lon, lat] = [pending.lon * share, pending.lat * share];
    pending.lon -= lon;
    pending.lat -= lat;
    view.lon += lon - autoDegrees;
    // Looking around may already have gone past the limit; never jump back.
    const limit = Math.max(MAX_LATITUDE, Math.abs(view.lat));
    view.lat = clamp(view.lat + lat, -limit, limit);
    if (this.drag || moving) view.roll *= Math.exp(-seconds / LEVEL_SECONDS);
    if (this.bounds) {
      view.lon = clamp(view.lon, this.bounds.west, this.bounds.east);
      view.lat = clamp(view.lat, this.bounds.south, this.bounds.north);
    }
    this.setView(view);
  }

  // What the camera sees of the globe, in degrees: the point in the screen
  // center, and how far north is turned away from up.
  view() {
    const toGlobe = this.root.quaternion.clone().invert();
    const { x, y, z } = this.camera.position.clone().sub(this.sphere.center)
      .normalize().applyQuaternion(toGlobe);
    const [lon, lat] = [Math.atan2(-z, x), Math.asin(clamp(y, -1, 1))];
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).applyQuaternion(toGlobe);
    const { east, north } = tangents(lon, lat);
    return {
      lon: radToDeg(lon),
      lat: radToDeg(lat),
      roll: radToDeg(Math.atan2(up.dot(east), up.dot(north)))
    };
  }

  // Turns the globe (never the camera) until the camera sees this.
  setView({ lon, lat, roll = 0 }) {
    const [phi, theta, turn] = [degToRad(lat), degToRad(lon), degToRad(roll)];
    const { east, north } = tangents(theta, phi);
    const toward = new THREE.Vector3(
      Math.cos(phi) * Math.cos(theta),
      Math.sin(phi),
      -Math.cos(phi) * Math.sin(theta)
    );
    const up = north.multiplyScalar(Math.cos(turn)).addScaledVector(east, Math.sin(turn));
    const right = new THREE.Vector3().crossVectors(up, toward);
    const seen = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(right, up, toward)
    );
    this.root.quaternion.copy(this.camera.quaternion).multiply(seen.invert()).normalize();
    this.root.updateMatrixWorld();
  }
}

// East and north on the sphere at a longitude and latitude (radians), in the
// globe's own coordinates: (cos lat cos lon, sin lat, -cos lat sin lon).
function tangents(lon, lat) {
  return {
    east: new THREE.Vector3(-Math.sin(lon), 0, -Math.cos(lon)),
    north: new THREE.Vector3(
      -Math.sin(lat) * Math.cos(lon),
      Math.cos(lat),
      Math.sin(lat) * Math.sin(lon)
    )
  };
}
