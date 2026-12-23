import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { config } from '../src/config.js';
import { ITEMS } from '../src/items.js';
import { MOON, PLANETS } from '../src/planets.js';
import { SolarSystem } from '../src/solarSystem.js';
import { PASSWORDS, createApi } from './database.js';
import { connectDatabase, enterPassword, openWorld } from './opening.js';
import { exposeGlobe, leaveOrbit, startCamera } from './solarView.js';

test('the Moon and every planet hide one item, whose note and photos the API takes', async () => {
  expect(Object.keys(ITEMS).sort()).toEqual([MOON, ...PLANETS].map(({ id }) => id).sort());
  const names = Object.values(ITEMS).map(({ name }) => name);
  expect(new Set(names).size).toBe(names.length);
  const api = await createApi();
  for (const [id, { name, at: [lon, lat] }] of Object.entries(ITEMS)) {
    expect(name).toMatch(/\S/);
    expect(Math.abs(lon)).toBeLessThanOrEqual(180);
    // Not at a pole: turning by itself, the body never brings it to the front.
    expect(Math.abs(lat)).toBeLessThan(40);
    const { status } = await api.call('PUT', `memories/item/${id}`, { password: PASSWORDS.edit, body: { text: 'not' } });
    expect(status).toBe(200);
  }
  expect(Object.keys(await api.store.all())).toHaveLength(names.length);
});

test('every item is a small, whole shape that stands on the ground', () => {
  for (const [id, { shape, size }] of Object.entries(ITEMS)) {
    const geometry = shape();
    const { count } = geometry.getAttribute('position');
    expect(count / 3, id).toBeLessThan(4000);
    for (const name of ['position', 'normal', 'tint', 'finish']) {
      const { array } = geometry.getAttribute(name);
      expect(array, `${id} ${name}`).toHaveLength(count * 3);
      expect(array.every(Number.isFinite), `${id} ${name}`).toBe(true);
    }
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    expect(max.y, id).toBeGreaterThan(0.1);
    expect(max.y, id).toBeLessThan(1.1);
    expect(min.y, id).toBeLessThanOrEqual(0.1);
    // Small beside its body.
    expect(max.y * size, id).toBeLessThan(0.25);
  }
});

test('a body arrives with its item out of sight and brings it around by itself, whenever and from wherever one comes', () => {
  const rect = { left: 0, top: 0, width: 1000, height: 1000 };
  const seconds = 2.8;
  for (const { id } of PLANETS) {
    for (const start of [0, 47, 260, 900]) {
      for (const from of ['earth', 'mars', 'neptune'].filter(other => other !== id)) {
        const system = new SolarSystem(startCamera(1000, 1000), 1);
        // The planets stop on the way; then the visit begins.
        system.pace = 1;
        for (let passed = 0; passed < start; passed += 0.25) system.update(null, 250);
        const body = system.bodies.get(id);
        const origin = from === 'earth' ? new THREE.Vector3() : system.bodies.get(from).position;
        const direction = origin.clone().sub(body.position).normalize();
        const camera = startCamera(1000, 1000);
        camera.position.copy(body.position).addScaledVector(direction, body.radius * config.CAMERA_DISTANCE);
        camera.lookAt(body.position);
        camera.updateMatrixWorld();
        system.camera = camera;
        system.visit(id);
        system.hideItem(direction, seconds);
        const run = time => { for (let frame = 0; frame < time * 30; frame++) system.update(null, 1000 / 30); };
        const seen = () => system.item.spot(camera, rect) !== null;
        run(seconds);
        const where = `${id} from ${from} after ${start} s`;
        expect(system.item.fade, where).toBe(1);
        expect(seen(), where).toBe(false);
        run(8);
        expect(seen(), where).toBe(false);
        let found = false;
        for (let second = 0; second < 80 && !found; second++) {
          run(1);
          found = seen();
        }
        expect(found, where).toBe(true);
      }
    }
  }
});

// Turns the body as the user would, until its item is in view, and returns
// where it is on the screen.
function findItem(page) {
  return page.evaluate(async () => {
    const { solarSystem, spin, camera, canvas } = window.__globe;
    const { normal, body } = solarSystem.item;
    const { x, y, z } = normal.clone().applyQuaternion(body.own);
    const degrees = 180 / Math.PI;
    spin.setView({ lon: Math.atan2(-z, x) * degrees - 15, lat: Math.asin(y) * degrees - 10 });
    for (let frame = 0; frame < 4; frame++) await new Promise(done => requestAnimationFrame(done));
    const spot = solarSystem.item.spot(camera, canvas.getBoundingClientRect());
    return [spot.x, spot.y];
  });
}

test('an item that is found keeps a note, with a database; empty it says that its data is encrypted', async ({ page, isMobile, hasTouch }) => {
  // Opens the page twice.
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const touch = isMobile || hasTouch;
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
  const api = await createApi();
  await connectDatabase(page, api);
  await exposeGlobe(page);
  await openWorld(page, '/', PASSWORDS.edit);
  const globe = page.locator('#globe');
  const bubble = page.locator('.note-bubble');
  const press = name => bubble.getByRole('button', { name, exact: true }).click();
  const click = spot => (touch ? page.touchscreen.tap(...spot) : page.mouse.click(...spot));
  const visit = async id => {
    await expect(globe).toHaveAttribute('data-intro-stage', 'done', { timeout: 150_000 });
    await page.evaluate(body => window.__globe.orbitView.open(body), id);
    await expect(globe).toHaveAttribute('data-orbit-view', 'open', { timeout: 30_000 });
  };

  // With the panel open.
  await visit('mars');
  await expect(bubble).toBeHidden();
  let spot = await findItem(page);
  if (!touch) {
    await page.mouse.move(...spot);
    await expect(bubble).toHaveText('Keşif aracıBu nesnedeki veri şifreli.', { timeout: 15_000 });
  }
  await click(spot);
  await expect(bubble.locator('h2')).toHaveText('Keşif aracı');
  await expect(bubble).toContainText('Bu nesnedeki veri şifreli.');
  // The bubble leaves the item uncovered, and the body waits.
  const box = await bubble.boundingBox();
  expect(spot[1] < box.y || spot[1] > box.y + box.height).toBe(true);
  const turned = () => page.evaluate(() => window.__globe.orbitView.body.own.toArray());
  const before = await turned();
  await page.waitForTimeout(500);
  expect(await turned()).toEqual(before);
  await press('Not ekle');
  await bubble.locator('textarea').fill('Kızıl gün batımı');
  // Escape keeps what was typed and closes the bubble, not the panel.
  await page.keyboard.press('Escape');
  await expect(bubble).toBeHidden();
  await expect(globe).toHaveAttribute('data-orbit-view', 'open');
  expect(await api.store.all()).toMatchObject({ 'item/mars': { text: 'Kızıl gün batımı' } });

  // Without the panel: a click beside the item closes its bubble first, the
  // next one is the body's own.
  await page.mouse.move(1, 1);
  await leaveOrbit(page);
  spot = await findItem(page);
  await click(spot);
  await expect(bubble.locator('.note-bubble__text')).toHaveText('Kızıl gün batımı');
  await expect(bubble).not.toContainText('şifreli');
  const [width, height] = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
  const aside = [width / 2 - 60, height * 0.8];
  await click(aside);
  await expect(bubble).toBeHidden();
  await expect(globe).toHaveAttribute('data-orbit-view', 'resting');
  await click(aside);
  await expect(globe).toHaveAttribute('data-orbit-view', 'open');

  // Someone with the view password reads the note; an empty item stays closed.
  await page.reload();
  await enterPassword(page, PASSWORDS.view);
  await visit('mars');
  await click(await findItem(page));
  await expect(bubble).toContainText('Kızıl gün batımı');
  await expect(bubble.getByRole('button')).toHaveCount(1);
  await press('Kapat');
  await leaveOrbit(page);
  await page.evaluate(() => window.__globe.orbitView.open('moon'));
  await expect(globe).toHaveAttribute('data-orbit-body', 'moon');
  await expect(globe).toHaveAttribute('data-orbit-view', 'open', { timeout: 30_000 });
  await click(await findItem(page));
  await expect(bubble.locator('h2')).toHaveText('Kalpli bayrak');
  await expect(bubble).toContainText('Bu nesnedeki veri şifreli.');
  await expect(bubble.getByRole('button')).toHaveCount(1);
  expect(problems).toEqual([]);
});

test('without a database an item says that one has to be connected', async ({ page }) => {
  test.setTimeout(240_000);
  // A small window: planets that fill the screen are slow on SwiftShader.
  await page.setViewportSize({ width: 640, height: 400 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await exposeGlobe(page);
  await openWorld(page);
  const globe = page.locator('#globe');
  const bubble = page.locator('.note-bubble');
  await expect(globe).toHaveAttribute('data-intro-stage', 'done', { timeout: 150_000 });
  await page.evaluate(() => window.__globe.orbitView.open('moon'));
  await expect(globe).toHaveAttribute('data-orbit-view', 'open', { timeout: 30_000 });
  await page.mouse.click(...await findItem(page));
  for (const name of ['Not ekle', 'Fotoğraf ekle']) {
    await bubble.getByRole('button', { name }).click();
    await expect(bubble).toContainText('Bu özellik için projeyi veri tabanına bağlamanız gerekiyor.');
  }
  await expect(bubble.locator('textarea')).toHaveCount(0);
});
