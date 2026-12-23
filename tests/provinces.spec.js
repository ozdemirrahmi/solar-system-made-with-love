import fs from "node:fs";
import { test, expect } from "@playwright/test";
import { decodeProvinces, provinceAt } from "../src/provinceMap.js";
import { PASSWORDS, createApi } from "./database.js";
import { connectDatabase, enterPassword, openWorld } from "./opening.js";
import { exposeGlobe } from "./solarView.js";

const provinces = decodeProvinces(
  JSON.parse(fs.readFileSync("public/data/provinces-tr.json", "utf8")),
);

test("the province data holds all 81 provinces with their Turkish names", () => {
  expect(provinces).toHaveLength(81);
  expect(provinces.map(({ code }) => code).sort()).toEqual(
    Array.from(
      { length: 81 },
      (_, index) => `TR-${String(index + 1).padStart(2, "0")}`,
    ),
  );
  expect(new Set(provinces.map(({ name }) => name)).size).toBe(81);
  const names = provinces.map(({ name }) => name);
  for (const name of [
    "İstanbul",
    "İzmir",
    "Iğdır",
    "Şanlıurfa",
    "Çankırı",
    "Kahramanmaraş",
    "Zonguldak",
    "Elazığ",
    "Muğla",
    "Gümüşhane",
  ]) {
    expect(names).toContain(name);
  }
});

test("cities fall into their own province, the sea and neighbors into none", () => {
  const cities = {
    Ankara: [32.85, 39.93],
    İstanbul: [28.95, 41.02],
    İzmir: [27.2, 38.42],
    Antalya: [30.7, 36.92],
    Trabzon: [39.72, 40.97],
    Van: [43.35, 38.5],
    Hatay: [36.16, 36.2],
    Edirne: [26.58, 41.67],
    Diyarbakır: [40.21, 37.92],
    Hakkâri: [43.74, 37.57],
    Sinop: [34.9, 41.6],
    Konya: [32.48, 37.87],
  };
  for (const [name, point] of Object.entries(cities))
    expect(provinceAt(provinces, ...point)?.name).toBe(name);
  for (const point of [
    [34, 43],
    [30, 35],
    [33.3, 35.2],
    [23.7, 38],
    [44.4, 33.3],
  ]) {
    expect(provinceAt(provinces, ...point)).toBeNull();
  }
});

test("every name sits inside its province and neighbors differ in shade", () => {
  const shades = new Map();
  for (const province of provinces) {
    expect(provinceAt(provinces, province.label.lon, province.label.lat)).toBe(
      province,
    );
    for (const point of province.polygons.flat(2)) {
      const key = point.join();
      if (!shades.has(key)) shades.set(key, new Map());
      shades.get(key).set(province.code, province.color);
    }
  }
  for (const [key, owners] of shades) {
    expect(new Set(owners.values()).size, `provinces meeting at ${key}`).toBe(
      owners.size,
    );
  }
});

test("Turkey shows its words until it is clicked, then its provinces, and back", async ({
  page,
  isMobile,
  hasTouch,
}) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const touch = isMobile || hasTouch;
  const problems = [];
  const provinceRequests = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("request", (request) => {
    if (request.url().includes("provinces-tr"))
      provinceRequests.push(request.url());
  });
  await openWorld(page);
  const globe = page.locator("#globe");
  const map = page.locator("#province-map");
  const back = page.getByRole("button", { name: "Dünyaya dön" });
  await expect(globe).toHaveAttribute("data-intro-stage", "done", {
    timeout: 150_000,
  });

  // Like every other country: its own phrase, no provinces.
  const turkey = await page.evaluate(() =>
    window.__LOVE_LAYOUT_REPORT__.countries.find(
      (country) => (country.code ?? country.country) === "TR",
    ),
  );
  expect(turkey.wordCount).toBeGreaterThan(0);
  const [x, y] = await page.evaluate(() => [
    window.innerWidth / 2,
    window.innerHeight / 2,
  ]);
  if (!touch) {
    await page.mouse.move(x, y);
    await expect(page.locator(".country-card")).toContainText("Seni Seviyorum");
    await page.mouse.click(x, y, { button: "right" });
  }
  await page.waitForTimeout(500);
  await expect(globe).toHaveAttribute("data-province-view", "closed");
  await expect(map).toHaveCount(0);
  await expect(back).toBeHidden();
  expect(provinceRequests).toEqual([]);

  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(globe).toHaveAttribute("data-province-view", "open", {
    timeout: 30_000,
  });
  await expect(map).toBeVisible();
  await expect(back).toBeVisible();
  await expect(page.locator(".country-card")).not.toHaveClass(/visible/);
  expect(provinceRequests).toHaveLength(1);
  // The Turkish flag shows through the empty provinces and nowhere else.
  const flag = await map.evaluate((canvas) => {
    const { width, height } = canvas;
    const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
    const found = { red: 0, white: 0, top: height, bottom: 0 };
    for (let index = 0; index < data.length; index += 4) {
      const color = data.slice(index, index + 3).join();
      if (color === "255,255,255") found.white++;
      if (color !== "227,10,23") continue;
      const row = Math.floor(index / 4 / width) / height;
      found.red++;
      found.top = Math.min(found.top, row);
      found.bottom = Math.max(found.bottom, row);
    }
    return {
      ...found,
      red: found.red / width / height,
      white: found.white / width / height,
    };
  });
  expect(flag.red).toBeGreaterThan(0.03);
  expect(flag.red).toBeLessThan(0.5);
  expect(flag.white).toBeGreaterThan(0.005);
  expect(flag.top).toBeGreaterThan(0.05);
  expect(flag.bottom).toBeLessThan(0.95);

  // The middle of the screen is the middle of the country.
  if (touch) await page.touchscreen.tap(x, y);
  await expect(map).toHaveAttribute(
    "data-highlighted",
    /^(Kayseri|Sivas|Yozgat|Nevşehir)$/,
    { timeout: 15_000 },
  );

  // Without a database a note cannot be added, and the bubble says why.
  const bubble = page.locator('.note-bubble');
  if (!touch) {
    await expect(bubble).toBeHidden();
    await page.mouse.click(x, y);
  }
  await expect(bubble.locator('h2')).toHaveText(await map.getAttribute('data-highlighted'));
  await bubble.getByRole('button', { name: 'Not ekle' }).click();
  await expect(bubble).toContainText('Bu özellik için projeyi veri tabanına bağlamanız gerekiyor.');
  await expect(bubble.locator('textarea')).toHaveCount(0);
  await bubble.getByRole('button', { name: 'Kapat' }).click();
  await expect(bubble).toBeHidden();
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await bubble.getByRole('button', { name: 'Fotoğraf ekle' }).click();
  await expect(bubble).toContainText('Bu özellik için projeyi veri tabanına bağlamanız gerekiyor.');
  await bubble.getByRole('button', { name: 'Kapat' }).click();
  await expect(bubble).toBeHidden();
  if (!touch) await page.mouse.move(x, y);

  // Zoomed in, every name is large enough to be drawn.
  if (touch) {
    const client = await page.context().newCDPSession(page);
    const fingers = (spread) => [
      { x: x - spread, y, id: 1 },
      { x: x + spread, y, id: 2 },
    ];
    for (let pinch = 0; pinch < 6; pinch++) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: fingers(30),
      });
      for (const spread of [60, 90, 120, 150]) {
        await client.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: fingers(spread),
        });
      }
      await client.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
  } else {
    for (let step = 0; step < 30; step++) await page.mouse.wheel(0, -400);
  }
  await expect(map).toHaveAttribute("data-names", "81", { timeout: 20_000 });

  await back.click();
  await expect(globe).toHaveAttribute("data-province-view", "closed", {
    timeout: 30_000,
  });
  await expect(map).toBeHidden({ timeout: 15_000 });
  await expect(back).toBeHidden();
  expect(problems).toEqual([]);
});

test('notes and photos on provinces, with a database: a click adds, changes and deletes them, hovering shows them', async ({ page, isMobile, hasTouch }) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const touch = isMobile || hasTouch;
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => {
    // The browser reports the refused requests of this test by itself.
    if (message.type() === 'error' && !message.text().includes('Failed to load resource')) problems.push(message.text());
  });
  const api = await createApi();
  await connectDatabase(page, api);
  await exposeGlobe(page);
  await openWorld(page, '/', PASSWORDS.edit);
  const globe = page.locator('#globe');
  const bubble = page.locator('.note-bubble');
  const field = bubble.locator('textarea');
  const text = bubble.locator('.note-bubble__text');
  const press = name => bubble.getByRole('button', { name, exact: true }).click();
  const openMap = async () => {
    await expect(globe).toHaveAttribute('data-intro-stage', 'done', { timeout: 150_000 });
    await page.evaluate(() => window.__globe.provinceView.open());
    await expect(globe).toHaveAttribute('data-province-view', 'open', { timeout: 30_000 });
  };
  const spot = name => page.evaluate(wanted => {
    const { map } = window.__globe.provinceView;
    const { x, y } = map.project(map.provinces.find(item => item.name === wanted).labelPoint, innerWidth, innerHeight);
    return [x, y];
  }, name);
  const click = async name => {
    const point = await spot(name);
    await (touch ? page.touchscreen.tap(...point) : page.mouse.click(...point));
    await expect(bubble.locator('h2')).toHaveText(name);
  };
  await openMap();

  await click('Konya');
  await expect(bubble.getByRole('button', { name: 'Düzenle' })).toHaveCount(0);
  await press('Not ekle');
  const note = 'İlk satır\nikinci <b>satır</b>';
  await field.fill(note);
  await press('Kaydet');
  await expect(text).toHaveText(note);
  expect(await text.evaluate(node => node.innerText)).toBe(note);
  // Escape closes the bubble first, not the map.
  await page.keyboard.press('Escape');
  await expect(bubble).toBeHidden();
  await expect(globe).toHaveAttribute('data-province-view', 'open');

  // Going to another province keeps what was typed; "Vazgeç" drops it.
  await click('Van');
  await press('Not ekle');
  await field.fill('Göl');
  await click('Konya');
  await press('Düzenle');
  await field.fill('başka');
  await press('Vazgeç');
  await expect(text).toHaveText(note);

  // What cannot be saved stays in the field.
  await press('Düzenle');
  await field.fill('yeni not');
  const { put } = api.store;
  api.store.put = () => Promise.reject(new Error('database is down'));
  await press('Kaydet');
  await expect(bubble).toContainText('Not kaydedilemedi');
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('yeni not');
  api.store.put = put;
  await press('Kaydet');
  await expect(text).toHaveText('yeni not');

  await press('Sil');
  await press('Vazgeç');
  await expect(text).toHaveText('yeni not');
  await press('Sil');
  await press('Evet, sil');
  await expect(bubble.getByRole('button', { name: 'Not ekle' })).toBeVisible();
  expect(Object.keys(await api.store.all())).toEqual(['province/TR-65']);

  // Photos: made small, without what the camera wrote into the file.
  const photos = bubble.locator('button.note-bubble__photo');
  const large = page.locator('.photo-view');
  const camera = Buffer.from('Exif\0\0 taken at 38.72 N 35.48 E');
  const drawn = Buffer.from(await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 2400, height: 1200 });
    const context = canvas.getContext('2d');
    context.fillStyle = '#26c';
    context.fillRect(0, 0, 2400, 1200);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }), 'base64');
  const file = Buffer.concat([
    drawn.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, camera.length + 2]), camera, drawn.subarray(2)
  ]);
  await click('Van');
  const chooser = page.waitForEvent('filechooser');
  await press('Fotoğraf ekle');
  await (await chooser).setFiles([
    { name: 'a.jpg', mimeType: 'image/jpeg', buffer: file },
    { name: 'b.jpg', mimeType: 'image/jpeg', buffer: file },
    { name: 'text.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('no photo') }
  ]);
  await expect(bubble).toContainText('Bu dosya fotoğraf olarak açılamadı.', { timeout: 30_000 });
  await expect(photos).toHaveCount(2);
  const [{ id }] = await api.store.photos('province/TR-65');
  const stored = Buffer.from(await api.store.photo('province/TR-65', id), 'base64');
  expect(file.includes('38.72')).toBe(true);
  expect(stored.includes('Exif') || stored.includes('38.72')).toBe(false);
  await photos.first().click();
  await expect.poll(() => large.locator('img').evaluate(image => [image.naturalWidth, image.naturalHeight]))
    .toEqual([1600, 800]);
  // Escape closes the photo only.
  await page.keyboard.press('Escape');
  await expect(large).toBeHidden();
  await expect(photos).toHaveCount(2);
  await photos.first().click();
  await large.getByRole('button', { name: 'Sil', exact: true }).click();
  await large.getByRole('button', { name: 'Evet, sil' }).click();
  await expect(large).toBeHidden();
  await expect(photos).toHaveCount(1);
  expect(await api.store.all()).toMatchObject({ 'province/TR-65': { text: 'Göl', photos: 1 } });

  // Someone with the view password sees the notes and can change nothing.
  await page.reload();
  await enterPassword(page, 'yanlış');
  await expect(page.locator('#intro-text')).toContainText('Şifre yanlış', { timeout: 15_000 });
  await enterPassword(page, PASSWORDS.view);
  await openMap();
  if (!touch) {
    await page.mouse.move(...await spot('Van'));
    await expect(bubble).toBeVisible({ timeout: 15_000 });
    await expect(bubble).toHaveText('VanGöl');
    await expect(bubble.locator('img')).toHaveCount(1);
    await page.mouse.move(...await spot('Konya'));
    await expect(page.locator('#province-map')).toHaveAttribute('data-highlighted', 'Konya', { timeout: 15_000 });
    await expect(bubble).toBeHidden();
  }
  await click('Van');
  await expect(text).toHaveText('Göl');
  await expect(bubble.getByRole('button')).toHaveText(['×', '']);
  await photos.first().click();
  await expect(large.getByRole('button')).toHaveCount(1);
  await large.getByRole('button', { name: 'Fotoğrafı kapat' }).click();
  await click('Konya');
  await expect(bubble).toContainText('Buraya henüz bir şey eklenmemiş.');
  await expect(bubble.getByRole('button')).toHaveCount(1);
  await page.getByRole('button', { name: 'Dünyaya dön' }).click();
  await expect(globe).toHaveAttribute('data-province-view', 'closed', { timeout: 30_000 });
  await expect(bubble).toBeHidden();
  expect(problems).toEqual([]);
});
