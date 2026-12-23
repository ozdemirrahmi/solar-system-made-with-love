import * as THREE from 'three';
import { globePoint } from './provinceMap.js';

const FADE_SECONDS = 0.6;
const HOVER_SECONDS = 0.16;
const HOVER_GROWTH = 0.12;
// How far an upright item leans back when it is seen straight from above.
const LEAN = 0.85;
// Pointer slop (CSS px) around a small item.
const HIT_RADIUS = { mouse: 12, touch: 24 };
// Above the body and below Saturn's ring (solarSystem.js).
const RENDER_ORDER = { shadow: -6.8, item: -6.6 };
// Its dark patch lies this far above the body, whose sphere is made of flat faces.
const SHADOW_HEIGHT = 1.0015;

const { clamp, degToRad: rad } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);

// One of the hidden items (items.js), standing on its body and turning with it.
// It shows only while the camera is there.
export class HiddenItem {
  constructor(data, body) {
    const { shape, at, size, turn = 0, above = 0 } = data;
    this.data = data;
    this.body = body;
    this.normal = globePoint(...at);
    this.base = this.normal.clone().multiplyScalar(1 + above);
    this.level = 0;
    this.fade = 0;
    const uniforms = {
      uOpacity: { value: 0 },
      uHover: { value: 0 },
      // The same object as the body's: it follows the sunlight there.
      uLight: body.mesh.material.uniforms.uLight
    };
    this.mesh = new THREE.Mesh(shape(), new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      uniforms,
      vertexShader: ITEM_VERTEX,
      fragmentShader: ITEM_FRAGMENT
    }));
    this.mesh.renderOrder = RENDER_ORDER.item;
    this.mesh.position.copy(this.base);
    // Upright on the body, its front to the south.
    this.stand = standing(this.normal, new THREE.Vector3(0, -1, 0))
      .multiply(new THREE.Quaternion().setFromAxisAngle(UP, rad(turn)));
    this.mesh.quaternion.copy(this.stand);
    this.mesh.geometry.computeBoundingBox();
    const { min, max } = this.mesh.geometry.boundingBox;
    this.height = max.y * size;
    // How far it ever reaches up from the body (radii of the body).
    this.top = above + this.height * (1 + HOVER_GROWTH);
    this.reach = Math.min(1, Math.max(max.y, max.x - min.x)) * size / 2;
    this.shadow = new THREE.Mesh(shadowPatch(size * 0.42), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms,
      vertexShader: SHADOW_VERTEX,
      fragmentShader: SHADOW_FRAGMENT
    }));
    this.shadow.renderOrder = RENDER_ORDER.shadow;
    this.shadow.quaternion.copy(this.stand);
    body.mesh.add(this.shadow, this.mesh);
  }

  update(camera, seconds, shown, hovered) {
    this.fade = clamp(this.fade + (shown ? 1 : -1) * seconds / FADE_SECONDS, 0, 1);
    this.level = clamp(this.level + (hovered ? 1 : -1) * seconds / HOVER_SECONDS, 0, 1);
    this.mesh.visible = this.shadow.visible = this.fade > 0;
    if (!this.fade) return;
    const { uOpacity, uHover } = this.mesh.material.uniforms;
    uOpacity.value = this.fade;
    uHover.value = this.level;
    this.mesh.scale.setScalar(this.data.size * (1 + HOVER_GROWTH * this.level));
    if (this.data.upright) this.faceCamera(camera);
  }

  // Straight up at the edge of the disc; toward the top of the screen in its
  // middle.
  faceCamera(camera) {
    const toBody = this.body.mesh.quaternion.clone().invert();
    const toCamera = camera.position.clone().sub(this.place()).normalize().applyQuaternion(toBody);
    const screenUp = UP.clone().applyQuaternion(camera.quaternion).applyQuaternion(toBody);
    const axis = this.normal.clone()
      .addScaledVector(screenUp, LEAN * Math.max(0, this.normal.dot(toCamera))).normalize();
    this.mesh.quaternion.copy(standing(axis, toCamera));
  }

  // In the world, `height` (radii of the body) up from where it stands.
  place(height = 0) {
    const { position, radius, mesh } = this.body;
    return UP.clone().applyQuaternion(this.mesh.quaternion).multiplyScalar(height)
      .add(this.base).applyQuaternion(mesh.quaternion).multiplyScalar(radius).add(position);
  }

  // Its middle and half its size on the screen (CSS px), or null while the
  // body hides all of it.
  spot(camera, rect) {
    if (this.fade < 0.5) return null;
    const { position, radius } = this.body;
    const top = this.place(this.height);
    const sight = new THREE.Ray(camera.position, top.clone().sub(camera.position).normalize());
    const surface = sight.intersectSphere(new THREE.Sphere(position, radius * 0.999), new THREE.Vector3());
    if (surface && surface.distanceTo(camera.position) < top.distanceTo(camera.position)) return null;
    const middle = this.place(this.height / 2);
    const edge = middle.clone().add(UP.clone().applyQuaternion(camera.quaternion).multiplyScalar(this.reach * radius));
    const [x, y] = onScreen(middle, camera, rect);
    return { x, y, radius: y - onScreen(edge, camera, rect)[1] };
  }

  isAt(clientX, clientY, camera, rect, touch) {
    const spot = this.spot(camera, rect);
    return spot !== null && Math.hypot(clientX - spot.x, clientY - spot.y) <=
      Math.max(spot.radius, touch ? HIT_RADIUS.touch : HIT_RADIUS.mouse);
  }
}

// The turn that brings +Y to `axis` and +Z as near to `front` as that allows.
function standing(axis, front) {
  const side = new THREE.Vector3().crossVectors(axis, front).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4()
    .makeBasis(side, axis, new THREE.Vector3().crossVectors(side, axis)));
}

function onScreen(point, camera, rect) {
  const { x, y } = point.clone().project(camera);
  return [rect.left + (x + 1) / 2 * rect.width, rect.top + (1 - y) / 2 * rect.height];
}

// A round patch that follows the sphere, around +Y.
function shadowPatch(radius) {
  const geometry = new THREE.RingGeometry(0, radius, 32, 6);
  const position = geometry.getAttribute('position');
  for (let index = 0; index < position.count; index++) {
    const [x, z] = [position.getX(index), position.getY(index)];
    position.setXYZ(index, x, Math.sqrt(SHADOW_HEIGHT ** 2 - x * x - z * z), -z);
  }
  return geometry;
}

const ITEM_VERTEX = `
  attribute vec3 tint;
  attribute vec3 finish;
  varying vec3 vTint;
  varying vec3 vFinish;
  varying vec3 vWorldNormal;
  varying vec3 vToCamera;
  void main() {
    vTint = tint;
    vFinish = finish;
    vWorldNormal = mat3(modelMatrix) * normal;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vToCamera = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const ITEM_FRAGMENT = `
  uniform float uOpacity;
  uniform float uHover;
  uniform vec3 uLight;
  varying vec3 vTint;
  varying vec3 vFinish;
  varying vec3 vWorldNormal;
  varying vec3 vToCamera;
  void main() {
    // Of glass only the near side: the far one would show in patches.
    if (vFinish.x < 0.9 && !gl_FrontFacing) discard;
    vec3 toCamera = normalize(vToCamera);
    vec3 normal = normalize(vWorldNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    // Lit by the Sun, and enough from the camera's side to be found at night.
    float day = smoothstep(-0.35, 1.0, dot(normal, uLight));
    float facing = max(dot(normal, toCamera), 0.0);
    vec3 color = vTint * (0.2 + 0.62 * day + 0.34 * facing);
    float gleam = pow(max(dot(normal, normalize(uLight + toCamera)), 0.0), 48.0);
    float edge = pow(1.0 - facing, 3.0);
    color += vFinish.y * (0.7 * gleam + 0.22 * edge);
    color = mix(color, vTint, vFinish.z) * (1.0 + 0.3 * uHover);
    float alpha = min(1.0, vFinish.x + vFinish.y * (1.0 - vFinish.x) * (edge + gleam));
    gl_FragColor = vec4(color, alpha * uOpacity);
    #include <colorspace_fragment>
  }
`;

const SHADOW_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SHADOW_FRAGMENT = `
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    gl_FragColor = vec4(vec3(0.02, 0.01, 0.04), 0.5 * uOpacity * (1.0 - smoothstep(0.25, 1.0, r)));
  }
`;
