import * as THREE from 'three';

// Dragging is smoothed like the OrbitControls damping (0.055 per 60 Hz frame).
const EASE_SECONDS = 0.295;
// A globe that ended up slanted (tilted, then seen from another side) stands
// up again while it is dragged.
const LEVEL_SECONDS = 0.25;
// The drag never tips the globe over its poles.
const MAX_LATITUDE = 88;
const DONE_DEGREES = 0.001;
// A press that moves no more than this (CSS px) is a tap: the sky stays where
// it is under the finger.
export const TAP_MAX_MOVE = 8;

const { degToRad, radToDeg, clamp } = THREE.MathUtils;

// The globe turns in place under the left button (or one finger), while the
// camera, the stars and the planets stay where they are. At a planet or the
// Moon the same drags turn that body instead (`turn`).
// Beside it one finger takes hold of the sky: the camera goes around, and the
// globe (or the body) keeps the side it shows. So a finger moves either the one
// or the other; two fingers only zoom (OrbitControls). With a mouse the right
// button looks around (OrbitControls), the left one does nothing on the sky.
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
    // The finger on the sky, and how far the camera still has to go around.
    this.look = null;
    this.around = { lon: 0, lat: 0 };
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
        if (this.look?.id === event.pointerId) this.look = null;
      }, { passive: true });
    }
    // OrbitControls does this too, but not while it is switched off.
    canvas.addEventListener('contextmenu', event => event.preventDefault());
  }

  // Panning is off (globe.js), so that two fingers only zoom.
  useControls(controls) {
    this.controls = controls;
    controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_PAN };
  }

  press(event) {
    const turns = this.turnsAt(event.clientX, event.clientY);
    const button = event.button === 0 || (event.button === 2 && this.bounds !== null);
    // A second finger ends both.
    const held = this.enabled && event.isPrimary
      ? { id: event.pointerId, x: event.clientX, y: event.clientY }
      : null;
    this.drag = turns && button ? held : null;
    if (event.pointerType !== 'touch') return;
    this.look = turns ? null : held;
    // What the finger does not hold stops gliding.
    if (!this.drag) this.pending = { lon: 0, lat: 0 };
    if (!this.look) this.around = { lon: 0, lat: 0 };
  }

  move(event) {
    const drag = this.drag;
    if (!drag && !event.buttons) {
      this.canvas.classList.toggle('on-sky', !this.turnsAt(event.clientX, event.clientY));
    }
    const held = [drag, this.look].find(hold => hold?.id === event.pointerId);
    if (!held) return;
    const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
    if (held === this.look && !held.moved && Math.hypot(dx, dy) <= TAP_MAX_MOVE) return;
    // The same speed as looking around with the right button.
    const degreesPerPixel = 360 / this.canvas.clientHeight * this.controls.rotateSpeed;
    if (held === drag) {
      this.pending.lon -= dx * degreesPerPixel;
      this.pending.lat += dy * degreesPerPixel;
    } else if (held.moved) {
      this.around.lon -= dx * degreesPerPixel;
      this.around.lat -= dy * degreesPerPixel;
    }
    held.moved = true;
    held.x = event.clientX;
    held.y = event.clientY;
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
    this.look = null;
    this.pending = { lon: 0, lat: 0 };
    this.around = { lon: 0, lat: 0 };
  }

  // Applies the drag, and `autoDegrees` of slow rotation around the globe's
  // own axis. Runs after the controls have placed the camera.
  update(seconds, autoDegrees = 0) {
    if (!this.enabled) return;
    const share = 1 - Math.exp(-seconds / EASE_SECONDS);
    if (isMoving(this.around)) this.goAround(...takeShare(this.around, share));
    const moving = isMoving(this.pending);
    if (!this.drag && !moving && !autoDegrees) return;
    const view = this.view();
    const [lon, lat] = takeShare(this.pending, share);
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

  // The same way as with the right mouse button (OrbitControls): dragged to the
  // right, the camera goes to the left around the globe and looks to the right.
  goAround(lon, lat) {
    const { camera, sphere: { center } } = this;
    this.keepFacing(() => {
      const arm = new THREE.Spherical().setFromVector3(camera.position.clone().sub(center));
      arm.theta += degToRad(lon);
      arm.phi += degToRad(lat);
      camera.position.setFromSpherical(arm.makeSafe()).add(center);
      camera.lookAt(center);
      camera.updateMatrixWorld();
    });
  }

  // `move` moves the camera; the globe goes along, so that it looks the same.
  keepFacing(move) {
    const before = this.camera.quaternion.clone();
    move();
    const turned = this.camera.quaternion.clone().multiply(before.invert());
    this.root.quaternion.premultiply(turned).normalize();
    this.root.updateMatrixWorld();
  }

  // The sky is held by a finger or still gliding.
  get looksAround() {
    return this.look !== null || isMoving(this.around);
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

function isMoving({ lon, lat }) {
  return Math.abs(lon) + Math.abs(lat) > DONE_DEGREES;
}

// Takes this share of what is left to turn.
function takeShare(left, share) {
  const [lon, lat] = [left.lon * share, left.lat * share];
  left.lon -= lon;
  left.lat -= lat;
  return [lon, lat];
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
