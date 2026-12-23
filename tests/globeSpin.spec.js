import * as THREE from 'three';
import { test, expect } from '@playwright/test';
import { config } from '../src/config.js';
import { GlobeSpin } from '../src/globeSpin.js';
import { globePoint } from '../src/provinceMap.js';
import { openWorld } from './opening.js';
import { exposeGlobe, returnToEarth, startCamera, sunPoint } from './solarView.js';

const ROTATE_SPEED = 0.62;
const { lon: LON, lat: LAT } = config.START_VIEW;

// The globe's spin on a screen of this size, without a page.
function setUp(width = 1440, height = 900) {
  const camera = startCamera(width, height);
  const spin = new GlobeSpin(camera, new THREE.Group());
  spin.canvas = { clientHeight: height, getBoundingClientRect: () => ({ left: 0, top: 0, width, height }) };
  spin.useControls({ rotateSpeed: ROTATE_SPEED });
  return { camera, spin, width, height };
}

const pointer = (x, y, more) => ({ clientX: x, clientY: y, pointerId: 1, isPrimary: true, button: 0, ...more });

function drag(spin, [x, y], [dx, dy], more) {
  spin.press(pointer(x, y, more));
  spin.move(pointer(x + dx, y + dy, more));
  for (let frame = 0; frame < 300; frame++) spin.update(1 / 60);
  spin.drag = null;
}

const close = (view, expected) => {
  for (const [key, value] of Object.entries(expected)) expect(view[key], key).toBeCloseTo(value, 1);
};

test('dragging the globe turns it in place, north stays up', () => {
  const { camera, spin, height } = setUp();
  close(spin.view(), { lon: LON, lat: LAT, roll: 0 });
  const before = camera.matrixWorld.clone();
  drag(spin, [720, 450], [-100, -60]);
  const degrees = 360 / height * ROTATE_SPEED;
  close(spin.view(), { lon: LON + 100 * degrees, lat: LAT - 60 * degrees, roll: 0 });
  camera.updateMatrixWorld();
  expect(camera.matrixWorld.equals(before)).toBe(true);
});

test('looking around leaves the globe alone, and the next drag straightens it', () => {
  const { camera, spin } = setUp();
  drag(spin, [720, 450], [0, -140]);
  const turned = spin.root.quaternion.clone();
  camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), 1.6);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  spin.update(1 / 60);
  expect(spin.root.quaternion.equals(turned)).toBe(true);
  expect(Math.abs(spin.view().roll)).toBeGreaterThan(10);
  drag(spin, [720, 450], [30, 0]);
  close(spin.view(), { roll: 0 });
});

test('the left button only turns the globe, the right one looks around; two fingers only zoom', () => {
  const { camera, spin } = setUp();
  const { controls } = spin;
  spin.press(pointer(720, 450));
  expect(spin.drag).not.toBeNull();
  spin.press(pointer(720, 450, { button: 2 }));
  expect(spin.drag).toBeNull();
  expect(controls.mouseButtons.RIGHT).toBe(THREE.MOUSE.ROTATE);
  const finger = { pointerType: 'touch' };
  for (const spot of [[720, 450], sunPoint(camera)]) {
    spin.press(pointer(...spot, finger));
    expect([spin.drag, spin.look].filter(Boolean)).toHaveLength(1);
    spin.press(pointer(760, 450, { ...finger, isPrimary: false, pointerId: 2 }));
    expect([spin.drag, spin.look]).toEqual([null, null]);
  }
  expect(controls.touches.TWO).toBe(THREE.TOUCH.DOLLY_PAN);
  spin.press(pointer(...sunPoint(camera)));
  expect([spin.drag, spin.look]).toEqual([null, null]);
  expect([controls.mouseButtons.LEFT, controls.touches.ONE]).toEqual([null, null]);
});

test('a finger beside the globe takes the sky along, the globe looks the same; a finger on it moves only the globe', () => {
  const { camera, spin } = setUp(390, 664);
  const swipe = ([x, y], [dx, dy], frames = 300) => {
    const finger = { pointerType: 'touch', buttons: 1 };
    spin.press(pointer(x, y, finger));
    for (const share of [0.25, 0.5, 0.75, 1]) spin.move(pointer(x + dx * share, y + dy * share, finger));
    for (let frame = 0; frame < frames; frame++) spin.update(1 / 60);
    spin.look = spin.drag = null;
  };
  // A star straight behind the globe, and where it is on the screen.
  const star = camera.position.clone().negate().setLength(1e6);
  const starAt = () => star.clone().project(camera);
  const sky = [380, 12];
  swipe([195, 332], [40, 30]);
  const seen = spin.view();

  // A tap that slips a little leaves the sky where it is.
  const start = camera.position.clone();
  swipe(sky, [-4, 4]);
  expect(camera.position.distanceTo(start)).toBe(0);

  swipe(sky, [-40, 20]);
  // The same way as with the right mouse button.
  expect(starAt().x).toBeGreaterThan(0.1);
  expect(starAt().y).toBeGreaterThan(0.1);
  expect(camera.position.length()).toBeCloseTo(start.length(), 6);
  close(spin.view(), seen);

  // A finger on the globe stops the sky, one on the sky stops the globe.
  swipe(sky, [-200, 0], 3);
  const stopped = camera.position.clone();
  swipe([195, 332], [40, 0], 3);
  expect(camera.position.distanceTo(stopped)).toBe(0);
  const turned = spin.view();
  expect(turned.lon).not.toBeCloseTo(seen.lon, 0);
  swipe(sky, [200, 0]);
  close(spin.view(), turned);
});

test('drags stop at the poles and at the bounds of the province map', () => {
  const { spin } = setUp();
  drag(spin, [720, 450], [0, 2000]);
  close(spin.view(), { lat: 88 });
  spin.setView({ lon: 35, lat: 39 });
  spin.bounds = { west: 26, east: 44.6, south: 36, north: 42 };
  drag(spin, [720, 450], [-900, -900]);
  close(spin.view(), { lon: 44.6, lat: 36 });
});

test('the globe turns in place, the Sun stays; looking around moves the Sun', async ({ page, isMobile, hasTouch }) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
  await exposeGlobe(page);
  await openWorld(page);
  const globe = page.locator('#globe');
  await expect(globe).toHaveAttribute('data-intro-stage', 'done', { timeout: 150_000 });
  const touch = isMobile || hasTouch;
  const [width, height] = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
  const [x, y] = [width / 2, height / 2];
  const client = touch ? await page.context().newCDPSession(page) : null;
  const point = position => touch ? page.touchscreen.tap(...position) : page.mouse.move(...position);
  // The same drag with a mouse button or with fingers.
  const sweep = async (fingers, dx, [x, y] = [width / 2, height / 2]) => {
    const steps = [1, 2, 3, 4, 5, 6].map(step => dx * step / 6);
    if (!touch) {
      const button = fingers === 1 ? 'left' : 'right';
      await page.mouse.move(x, y);
      await page.mouse.down({ button });
      for (const step of steps) await page.mouse.move(x + step, y);
      await page.mouse.up({ button });
      return;
    }
    const touches = step => [-40, 40].slice(0, fingers).map((side, id) => ({ x: x + (fingers === 1 ? 0 : side) + step, y, id }));
    const send = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', touches(0));
    for (const step of steps) await send('touchMove', touches(step));
    await send('touchEnd', []);
  };
  const sun = sunPoint(startCamera(width, height));
  const sunCard = page.locator('.country-card.visible', { hasText: 'Güneş' });
  // The mouse shows the Sun's card; a tap flies to it, then back.
  const expectSun = async () => {
    await point(sun);
    if (!touch) {
      await expect(sunCard).toBeVisible({ timeout: 15_000 });
      return;
    }
    await expect(globe).toHaveAttribute('data-orbit-view', 'open', { timeout: 30_000 });
    await expect(globe).toHaveAttribute('data-orbit-body', 'sun');
    await returnToEarth(page, touch);
  };

  // On the sky the left button does nothing, and two fingers only zoom: the
  // Sun stays.
  if (touch) await sweep(2, -60);
  else await sweep(1, -200, sun);
  await page.waitForTimeout(1_000);
  await expectSun();

  await sweep(1, 60);
  await expectSun();

  // Turkey went along with the globe; its map opens centered all the same.
  const { camera, spin } = setUp(width, height);
  drag(spin, [x, y], [60, 0]);
  const turkey = spin.root.localToWorld(globePoint(LON, LAT)).project(camera);
  expect(turkey.x * width / 2).toBeGreaterThan(40);
  await page.waitForTimeout(3_000);
  const spot = [(turkey.x + 1) / 2 * width, (1 - turkey.y) / 2 * height];
  await (touch ? page.touchscreen.tap(...spot) : page.mouse.click(...spot));
  await expect(globe).toHaveAttribute('data-province-view', 'open', { timeout: 30_000 });
  await point([x, y]);
  await expect(page.locator('#province-map'))
    .toHaveAttribute('data-highlighted', /^(Kayseri|Sivas|Yozgat|Nevşehir)$/, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Dünyaya dön' }).click();
  await expect(globe).toHaveAttribute('data-province-view', 'closed', { timeout: 30_000 });
  await expectSun();

  // Looking around takes the Sun away. With a finger on the sky the globe
  // looks the same all the while.
  const globeView = () => page.evaluate(() => {
    window.__globe.lastInteraction = Infinity;
    return window.__globe.spin.view();
  });
  const seen = await globeView();
  if (touch) await sweep(1, -Math.min(200, width / 3), sun);
  else await sweep(2, -200);
  if (touch) close(await globeView(), seen);
  await page.waitForTimeout(3_000);
  if (touch) close(await globeView(), seen);
  await point(sun);
  await page.waitForTimeout(1_000);
  await expect(sunCard).toHaveCount(0);
  if (touch && await globe.getAttribute('data-orbit-view') !== 'closed') {
    await expect(globe).not.toHaveAttribute('data-orbit-body', 'sun');
  }
  expect(problems).toEqual([]);
});
