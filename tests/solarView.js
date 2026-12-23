// Shared by the tests: the globe's camera and where the Sun shows, computed
// with the same layout code the page uses.
import * as THREE from 'three';
import { config } from '../src/config.js';
import { SOLAR_FAR, screenSpot, solarLayout } from '../src/solarSystem.js';

const rad = THREE.MathUtils.degToRad;

export function cameraAt({ lon, lat, distance, width, height }) {
  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, SOLAR_FAR);
  camera.position.setFromSphericalCoords(distance, rad(90 - lat), rad(lon + 90));
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.viewRect = { left: 0, top: 0, width, height };
  return camera;
}

export function startCamera(width, height) {
  return cameraAt({ ...config.START_VIEW, distance: config.CAMERA_DISTANCE, width, height });
}

// A point on the Sun's disc, away from the globe that may cover its center.
export function sunPoint(camera) {
  const { width, height } = camera.viewRect;
  const { sun } = solarLayout(camera.position, camera.aspect);
  const spot = screenSpot(sun, camera, camera.viewRect);
  const [dx, dy] = [spot.x - width / 2, spot.y - height / 2];
  const push = 0.6 * spot.radius / Math.hypot(dx, dy);
  return [spot.x + dx * push, spot.y + dy * push];
}

// Opens the page with its own Globe as window.__globe, to read where the
// camera really is.
export async function exposeGlobe(page) {
  await page.route('**/src/main.js*', async route => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace('new Globe(canvas).start()', '(window.__globe = new Globe(canvas)).start()');
    await route.fulfill({ response, body });
  });
}

// Leaves the orbit of a body: the panel closes, the camera stays there.
export async function leaveOrbit(page) {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__globe.orbitView.settled, null, { timeout: 30_000 });
}

// Looks around the body the camera is at until 'earth' or another body shows
// beside it (above or below it on tall screens). Returns its screen position.
export function lookAround(page, target) {
  return page.evaluate(async id => {
    const { camera, orbitView, solarSystem } = window.__globe;
    const { position, radius } = orbitView.body;
    const to = id === 'earth' ? position.clone().set(0, 0, 0) : solarSystem.bodies.get(id).position.clone();
    const tall = innerWidth < innerHeight;
    const toward = to.clone().sub(position).normalize();
    const across = toward.clone().cross(camera.up).normalize();
    const side = tall ? across.clone().cross(toward) : across;
    const arm = tall ? radius * 6 : camera.position.distanceTo(position);
    const pixelsPerTan = innerHeight / 2 / Math.tan(19 * Math.PI / 180);
    const edge = pixelsPerTan / Math.sqrt((arm / radius) ** 2 - 1);
    for (let angle = 0.1; angle < 1.5; angle += 0.02) {
      camera.position.copy(position)
        .addScaledVector(toward, -arm * Math.cos(angle)).addScaledVector(side, arm * Math.sin(angle));
      camera.lookAt(position);
      camera.updateMatrixWorld();
      const { x, y } = to.clone().project(camera);
      if (Math.hypot(x * innerWidth / 2, y * innerHeight / 2) > edge + 12) break;
    }
    for (let frame = 0; frame < 3; frame++) await new Promise(done => requestAnimationFrame(done));
    const { x, y } = to.project(camera);
    return [(x + 1) / 2 * innerWidth, (1 - y) / 2 * innerHeight];
  }, target);
}

// From an orbit home: out of it, look around, a click (tap) on the Earth.
export async function returnToEarth(page, touch) {
  await leaveOrbit(page);
  const spot = await lookAround(page, 'earth');
  await (touch ? page.touchscreen.tap(...spot) : page.mouse.click(...spot));
  await page.waitForFunction(() => !window.__globe.orbitView.active, null, { timeout: 30_000 });
}
