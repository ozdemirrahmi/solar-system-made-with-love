import { test, expect } from '@playwright/test';
import { openWorld } from './opening.js';
import { exposeGlobe, leaveOrbit, lookAround, returnToEarth, startCamera, sunPoint } from './solarView.js';

async function openPage(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await exposeGlobe(page);
  await openWorld(page);
  await expect(page.locator('#globe')).toHaveAttribute('data-intro-stage', 'done', { timeout: 150_000 });
}

const readView = page => page.evaluate(() => {
  const { camera, controls, root, orbitView } = window.__globe;
  const pivot = orbitView.body?.pivot.quaternion;
  const round = list => list.map(value => Number(value.toFixed(5)));
  const arm = orbitView.body && camera.position.clone().sub(orbitView.body.position);
  return {
    camera: round(camera.position.toArray()),
    turned: round(root.quaternion.toArray()),
    bodyTurned: pivot ? 2 * Math.acos(Math.min(1, Math.abs(pivot.w))) * 180 / Math.PI : null,
    target: round(controls.target.toArray()),
    shifted: Boolean(camera.view?.enabled),
    distance: arm && arm.length() / orbitView.body.radius,
    side: arm && round(arm.normalize().toArray())
  };
});

// The side of the body that the camera sees (degrees).
const readSide = page => page.evaluate(() => window.__globe.spin.view());

// A place on the free sky beside the body, with room to drag to the right.
const skySpot = page => page.evaluate(() => {
  const { canvas, spin } = window.__globe;
  for (let y = 8; y < innerHeight; y += 8) {
    for (let x = 8; x < innerWidth - 90; x += 8) {
      if (document.elementFromPoint(x, y) === canvas && !spin.isOnGlobe(x, y)) return [x, y];
    }
  }
  return null;
});

test('clicking a body flies there; it has the controls of the globe; closing the panel stays there', async ({ page, isMobile, hasTouch }) => {
  test.setTimeout(240_000);
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
  await openPage(page);
  const globe = page.locator('#globe');
  const panel = page.locator('#orbit-panel');
  const close = page.getByRole('button', { name: 'Bilgileri kapat' });
  await expect(panel).toBeHidden();
  const touch = isMobile || hasTouch;
  const [width, height] = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
  const sun = sunPoint(startCamera(width, height));
  // Holds the globe still, so that the views can be compared.
  if (!touch) await page.mouse.move(...sun);
  else await page.evaluate(() => { window.__globe.lastInteraction = Infinity; });
  await page.waitForTimeout(1_000);
  const before = await readView(page);

  await (touch ? page.touchscreen.tap(...sun) : page.mouse.click(...sun));
  await expect(globe).toHaveAttribute('data-orbit-view', 'open', { timeout: 30_000 });
  await expect(globe).toHaveAttribute('data-orbit-body', 'sun');
  await expect(panel).toBeVisible();
  await expect(panel.locator('h2')).toHaveText('Güneş');
  await expect(panel).toContainText('150 milyon km');
  await expect(panel).toContainText('plazma');
  await expect(panel.locator('dt')).not.toHaveCount(0);
  await expect(page.locator('.country-card')).not.toHaveClass(/visible/);
  await expect(globe).toHaveAttribute('data-auto-rotate', 'false');

  // Beside the panel (below it on tall screens), whole and in the middle.
  const spot = await page.evaluate(() => {
    const { camera, orbitView } = window.__globe;
    const { x, y } = orbitView.body.position.clone().project(camera);
    const box = document.querySelector('#orbit-panel').getBoundingClientRect();
    return { x: (x + 1) / 2 * innerWidth, y: (1 - y) / 2 * innerHeight, left: box.left, top: box.top };
  });
  const tall = width <= height;
  expect(spot.x).toBeCloseTo(tall ? width / 2 : spot.left / 2, 0);
  expect(spot.y).toBeCloseTo(tall ? spot.top / 2 : height / 2, 0);

  // The left button or a finger on it turns the body in place, the right
  // button or a finger beside it looks around.
  const arrived = await readView(page);
  expect(arrived.shifted).toBe(true);
  const { x, y } = spot;
  const client = touch && await page.context().newCDPSession(page);
  const drag = async around => {
    if (touch) {
      const send = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
      const [left, top] = around ? await skySpot(page) : [x, y];
      const finger = step => [{ x: left + step, y: top, id: 1 }];
      await send('touchStart', finger(0));
      for (const step of [20, 40, 60, 80]) await send('touchMove', finger(step));
      await send('touchEnd', []);
    } else {
      await page.mouse.move(x, y);
      const button = around ? 'right' : 'left';
      await page.mouse.down({ button });
      await page.mouse.move(x + 80, y, { steps: 5 });
      await page.mouse.up({ button });
    }
  };
  await drag(false);
  await page.waitForTimeout(2_000);
  const turned = await readView(page);
  expect(turned.bodyTurned).toBeGreaterThan(8);
  expect(turned.camera).toEqual(arrived.camera);
  const side = await readSide(page);
  await drag(true);
  await page.waitForTimeout(2_000);
  // The finger moves only the sky: the body still shows the same side.
  if (touch) {
    const same = await readSide(page);
    for (const axis of ['lon', 'lat', 'roll']) expect(same[axis], axis).toBeCloseTo(side[axis], 1);
  }
  const moved = await readView(page);
  expect(moved.distance).toBeCloseTo(arrived.distance, 0);
  const cosine = moved.side.reduce((sum, value, axis) => sum + value * arrived.side[axis], 0);
  expect(Math.acos(cosine) * 180 / Math.PI).toBeGreaterThan(8);
  expect(moved.turned).toEqual(before.turned);

  // Closing the panel stays there, with the body as large and as centered as
  // the globe is at the start; Escape changes nothing any more.
  await close.click();
  await expect(panel).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole('button')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await expect(globe).toHaveAttribute('data-orbit-view', 'resting');
  const rest = await readView(page);
  expect(rest.distance).toBeCloseTo(3.15, 1);
  expect(await page.evaluate(() => {
    const { camera, orbitView } = window.__globe;
    return orbitView.body.position.clone().project(camera).toArray().slice(0, 2).map(value => Math.abs(value) < 0.001);
  })).toEqual([true, true]);
  // A click on the body opens the panel again.
  await (touch ? page.touchscreen.tap(width / 2, height / 2) : page.mouse.click(width / 2, height / 2));
  await expect(globe).toHaveAttribute('data-orbit-view', 'open');
  await expect(panel).toBeVisible();
  await page.waitForTimeout(1_000);
  await leaveOrbit(page);

  // Leaving while the view still glides after a drag: none of it may be left.
  await drag(true);
  await page.evaluate(() => window.__globe.orbitView.close());
  await expect(globe).toHaveAttribute('data-orbit-view', 'closed', { timeout: 30_000 });
  await page.waitForTimeout(500);
  const after = await readView(page);
  expect(after).toEqual(before);
  // The left button is the globe's own again.
  expect(await page.evaluate(() => [
    window.__globe.controls.mouseButtons.LEFT, window.__globe.controls.touches.ONE, window.__globe.spin.enabled
  ])).toEqual([null, null, true]);
  expect(problems).toEqual([]);
});

test('every body can be visited; in orbit nothing else can be clicked, after leaving it all can; near the Moon the camera stays out of the globe', async ({ page }) => {
  test.setTimeout(240_000);
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
  // A small window: planets that fill the screen are slow on SwiftShader.
  await page.setViewportSize({ width: 640, height: 400 });
  await openPage(page);
  const globe = page.locator('#globe');
  const visit = async id => {
    await page.evaluate(body => window.__globe.orbitView.open(body), id);
    await expect(globe).toHaveAttribute('data-orbit-view', 'open', { timeout: 30_000 });
  };
  const leave = async () => {
    await leaveOrbit(page);
    await page.evaluate(() => window.__globe.orbitView.close());
    await expect(globe).toHaveAttribute('data-orbit-view', 'closed', { timeout: 30_000 });
  };
  for (const id of await page.evaluate(() => [...window.__globe.solarSystem.bodies.keys()])) {
    await visit(id);
    const seen = await page.evaluate(() => {
      const { camera, orbitView, solarSystem } = window.__globe;
      const { position, radius, data } = orbitView.body;
      const arm = camera.position.clone().sub(position);
      return {
        distance: arm.length() / radius,
        day: arm.angleTo(solarSystem.lightAt(position)) * 180 / Math.PI,
        globe: camera.position.length(),
        name: data.name
      };
    });
    await expect(page.locator('#orbit-panel h2')).toHaveText(seen.name);
    expect(seen.distance, id).toBeGreaterThan(2);
    expect(seen.distance, id).toBeLessThan(25);
    expect(seen.globe, id).toBeGreaterThan(1.1);
    // The hidden item is there, but on the far side.
    expect(await page.evaluate(() => {
      const { solarSystem: { item }, camera, canvas } = window.__globe;
      if (!item) return null;
      const { controls } = window.__globe;
      // The closest zoom does not cut its top off.
      const room = controls.minDistance - item.body.radius * (1 + item.top);
      return { shown: item.fade > 0, spot: item.spot(camera, canvas.getBoundingClientRect()), whole: room > camera.near };
    }), id).toEqual(id === 'sun' ? null : { shown: true, spot: null, whole: true });
    // Planets show their day side.
    if (id !== 'sun' && id !== 'moon') expect(seen.day, id).toBeLessThan(60);
    if (id !== 'moon') {
      await leave();
      continue;
    }
    const least = await page.evaluate(async () => {
      const { camera, orbitView } = window.__globe;
      const { position } = orbitView.body;
      let nearest = Infinity;
      // Straight at the point between the Moon and the globe's center.
      camera.position.copy(position).multiplyScalar(0.3);
      for (let frame = 0; frame < 4; frame++) {
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        nearest = Math.min(nearest, camera.position.length());
      }
      return nearest;
    });
    expect(least).toBeGreaterThan(1.14);
    await leave();
  }

  // In orbit around Mars the Sun has no card and cannot be clicked.
  const card = page.locator('.country-card');
  await visit('mars');
  const inOrbit = await lookAround(page, 'sun');
  await page.mouse.move(...inOrbit);
  await page.waitForTimeout(600);
  await expect(card).not.toHaveClass(/visible/);
  await page.mouse.click(...inOrbit);
  await page.waitForTimeout(600);
  await expect(globe).toHaveAttribute('data-orbit-view', 'open');
  await expect(globe).toHaveAttribute('data-orbit-body', 'mars');
  // Out of the orbit it has both; so has the Earth, the only way home.
  await leaveOrbit(page);
  const fromSpace = await lookAround(page, 'sun');
  await page.mouse.move(...fromSpace);
  await expect(card).toHaveClass(/visible/, { timeout: 10_000 });
  await expect(card).toContainText('Güneş');
  await page.mouse.click(...fromSpace);
  await expect(globe).toHaveAttribute('data-orbit-body', 'sun');
  await expect(globe).toHaveAttribute('data-orbit-view', 'open', { timeout: 30_000 });
  await returnToEarth(page, false);
  // Neptune is the farthest: the Earth can still be hit.
  await visit('neptune');
  await returnToEarth(page, false);
  expect(await page.evaluate(() => window.__globe.root.scale.x)).toBe(1);
  expect(problems).toEqual([]);
});
