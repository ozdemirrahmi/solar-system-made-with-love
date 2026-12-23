import { test, expect } from "@playwright/test";
import { createLock } from "../src/password.js";
import { screenSpot, solarLayout } from "../src/solarSystem.js";
import { enterPassword, openWorld, useLock } from "./opening.js";
import {
  exposeGlobe,
  returnToEarth,
  startCamera,
  sunPoint,
} from "./solarView.js";

// SwiftShader (CPU) needs ~20 s to upload the 8192x4096 desktop textures.
const READY_TIMEOUT = 60_000;

// Screen position of a lon/lat while the camera is at the start view
// (START_VIEW 35E 39N, CAMERA_DISTANCE 3.15, 38 degree field of view).
function startViewPoint({ lon, lat }) {
  const rad = Math.PI / 180;
  const [lat0, dLon, phi] = [39 * rad, (lon - 35) * rad, lat * rad];
  const right = Math.cos(phi) * Math.sin(dLon);
  const up =
    Math.cos(lat0) * Math.sin(phi) -
    Math.sin(lat0) * Math.cos(phi) * Math.cos(dLon);
  const toward =
    Math.sin(lat0) * Math.sin(phi) +
    Math.cos(lat0) * Math.cos(phi) * Math.cos(dLon);
  const scale = window.innerHeight / 2 / Math.tan(19 * rad) / (3.15 - toward);
  return [
    window.innerWidth / 2 + right * scale,
    window.innerHeight / 2 - up * scale,
  ];
}

// The average color (0-255) around points of the screen.
async function colorsAt(page, points) {
  const picture = (await page.screenshot()).toString("base64");
  return page.evaluate(
    async ({ picture, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${picture}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      canvas.width = image.width;
      canvas.height = image.height;
      context.drawImage(image, 0, 0);
      const scale = image.width / window.innerWidth;
      return points.map(([x, y]) => {
        const { data } = context.getImageData(x * scale - 2, y * scale - 2, 5, 5);
        const sum = [0, 0, 0];
        data.forEach((value, index) => {
          if (index % 4 < 3) sum[index % 4] += value / 25;
        });
        return sum;
      });
    },
    { picture, points },
  );
}

test("loads globe and keeps network same-origin", async ({ page }) => {
  test.setTimeout(240_000);
  await exposeGlobe(page);
  const externalRequests = [];
  const consoleErrors = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== "http://127.0.0.1:4173")
      externalRequests.push(request.url());
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
      console.log("browser console error:", message.text());
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(error.message);
    console.log("browser page error:", error.message);
  });

  await useLock(page);
  await page.goto("/");
  await expect(page).toHaveTitle("o benim güneş sistemim");
  await expect(page.locator("#brand-title")).toHaveText(
    "o benim güneş sistemim",
  );
  await expect(page.locator("#globe")).toBeVisible();
  // The opening text covers the page while the data loads.
  const introText = page.locator("#intro-text");
  await expect(introText).toBeVisible();
  await expect(introText).toContainText(
    "Sevgi ile yapıldı, anılarla çevrelendi.",
  );
  await expect(
    introText.getByPlaceholder("aranızdaki özel şifreyi girin"),
  ).toBeVisible();
  await expect(introText.locator(".intro-heart")).toBeVisible();
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true", {
    timeout: READY_TIMEOUT,
  });
  const report = await page.evaluate(() => window.__LOVE_LAYOUT_REPORT__);
  expect(report.totalCountries).toBeGreaterThan(200);
  expect(report.countriesWithoutText).toEqual([]);
  expect(report.flightSpriteCount).toBeGreaterThan(0);
  expect(report.countries).toHaveLength(report.totalCountries);
  expect(
    report.countries.every(
      (country) =>
        country.clusterCount > 0 &&
        country.rowCount > 0 &&
        country.wordCount > 0,
    ),
  ).toBe(true);
  expect(report.top15ByWordCount).toHaveLength(15);
  expect(report.least15ByWordCount).toHaveLength(15);
  const projectName = test.info().project.name;
  // iOS Safari rejects 8192x4096 canvases: touch devices use the 4096 tier.
  expect(Object.keys(report.textureGeneration)).toEqual([
    projectName === "desktop" ? "desktop" : "mobile",
  ]);
  const screenshotProfile =
    projectName === "desktop"
      ? "desktop"
      : projectName === "iphone"
        ? "phone"
        : null;
  await enterPassword(page);
  const animationStart = Date.now();
  for (const seconds of [1, 3, 5, 8, 12]) {
    await page.waitForTimeout(
      Math.max(0, seconds * 1000 - (Date.now() - animationStart)),
    );
    console.log(
      `capture ${projectName} ${seconds}s progress=${await page.locator("#globe").getAttribute("data-intro-progress")}`,
    );
    if (screenshotProfile) {
      await page.screenshot({
        path: `tests/screenshots/${screenshotProfile}-${seconds}s.png`,
        fullPage: true,
      });
    }
    if (seconds === 1 || seconds === 5) {
      await page.screenshot({
        path: `test-results/globe-${projectName}-${seconds}.png`,
        fullPage: true,
      });
    }
  }
  // The intro clock advances by (capped) frame time, so on SwiftShader's
  // ~1 fps it outlasts its 9 s: wait for its end instead of a fixed time.
  await page.waitForFunction(
    () => document.querySelector("#globe").dataset.introProgress === "1.000",
    null,
    { timeout: 150_000 },
  );
  await expect(page.locator("#intro-text")).toBeHidden();
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-intro-stage",
    "done",
  );
  // The sea is blue, and lighter near the coast than far out. The globe has
  // begun to turn by itself: it goes back to the start view and stays there.
  await page.evaluate(() => {
    window.__globe.spin.setView({ lon: 35, lat: 39, roll: 0 });
    window.__globe.lastInteraction = performance.now() + 60_000;
  });
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-auto-rotate",
    "false",
  );
  const [arabianSea, easternMediterranean] = await colorsAt(page, [
    await page.evaluate(startViewPoint, { lon: 55, lat: 7 }),
    await page.evaluate(startViewPoint, { lon: 32, lat: 33.5 }),
  ]);
  for (const [red, green, blue] of [arabianSea, easternMediterranean]) {
    expect(blue).toBeGreaterThan(75);
    expect(blue).toBeGreaterThan(green + 20);
    expect(green).toBeGreaterThan(red);
  }
  expect(easternMediterranean[1]).toBeGreaterThan(arabianSea[1] + 10);
  expect(externalRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("without WebGL the fallback map is shown, not the opening text", async ({
  page,
}) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/");
  await expect(page.locator("#fallback img")).toBeVisible();
  await expect(page.locator("#intro-text")).toBeHidden();
});

test("the opening waits for the password and cannot be skipped", async ({
  page,
  isMobile,
  hasTouch,
}) => {
  test.setTimeout(120_000);
  await useLock(page, await createLock("güneş ışığı"));
  await page.goto("/");
  const globe = page.locator("#globe");
  await expect(globe).toHaveAttribute("data-ready", "true", {
    timeout: READY_TIMEOUT,
  });
  // Neither time nor a wrong password opens the world.
  await page.waitForTimeout(5_500);
  await expect(globe).toHaveAttribute("data-intro-stage", "text");
  await enterPassword(page, "gunes isigi");
  await expect(page.locator("#intro-text")).toContainText("Şifre yanlış", {
    timeout: 15_000,
  });
  await page.waitForTimeout(1_000);
  await expect(globe).toHaveAttribute("data-intro-stage", "text");
  await enterPassword(page, "güneş ışığı");
  await expect(globe).not.toHaveAttribute("data-intro-stage", "text", {
    timeout: 30_000,
  });
  const [x, y] = await page.evaluate(() => [
    window.innerWidth / 2,
    window.innerHeight / 2,
  ]);
  if (isMobile || hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await page.waitForTimeout(500);
  expect(Number(await globe.getAttribute("data-intro-progress"))).toBeLessThan(
    1,
  );
});

test("country under the pointer shows its card and holds the globe", async ({
  page,
  isMobile,
  hasTouch,
}) => {
  test.setTimeout(240_000);
  await exposeGlobe(page);
  await openWorld(page);
  const globe = page.locator("#globe");
  await expect(globe).toHaveAttribute("data-ready", "true", {
    timeout: READY_TIMEOUT,
  });
  await expect(globe).toHaveAttribute("data-intro-progress", "1.000", {
    timeout: 150_000,
  });
  // Hover with a mouse, tap with touch (a tap on Turkey opens its province
  // map instead, tests/provinces.spec.js).
  const touch = isMobile || hasTouch;
  const first = touch
    ? { name: "Suudi Arabistan", lon: 45, lat: 24 }
    : { name: "Türkiye", lon: 35, lat: 39 };
  const [x, y] = await page.evaluate(startViewPoint, first);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.move(x, y);
  const card = page.locator(".country-card");
  await expect(card).toHaveClass(/visible/, { timeout: 10_000 });
  await expect(card).toContainText(first.name);
  if (!touch) await expect(card).toContainText("Seni Seviyorum");
  // Past the auto-rotate delay the globe still holds while a country is shown.
  await page.waitForTimeout(6_000);
  await expect(globe).toHaveAttribute("data-auto-rotate", "false");
  await expect(card).toContainText(first.name);
  // Turkish needs no reading; another language shows one.
  if (!touch) await expect(card.locator(".country-card__reading")).toBeHidden();
  const [egyptX, egyptY] = await page.evaluate(startViewPoint, {
    lon: 30,
    lat: 27,
  });
  if (isMobile || hasTouch) await page.touchscreen.tap(egyptX, egyptY);
  else await page.mouse.move(egyptX, egyptY);
  await expect(card).toContainText("Mısır");
  await expect(card.locator(".country-card__reading")).toHaveText("bahibbak");
  // Off the globe the same card describes the Sun and the planets.
  const camera = startCamera(
    ...(await page.evaluate(() => [window.innerWidth, window.innerHeight])),
  );
  const [sunX, sunY] = sunPoint(camera);
  if (touch) {
    // A tap goes there at once (tests/orbitView.spec.js).
    await page.touchscreen.tap(sunX, sunY);
    await expect(globe).toHaveAttribute("data-orbit-view", "open", {
      timeout: 60_000,
    });
    await expect(page.locator("#orbit-panel")).toContainText("Güneş");
  } else {
    await page.mouse.move(sunX, sunY);
    await expect(card).toContainText("Güneş");
    await expect(card).toContainText("150 milyon km");
    await expect(card).toContainText("Yakından görmek için tıkla");
    await expect(card.locator(".country-card__phrase")).toBeHidden();
    await expect(card.locator(".country-card__features li")).toHaveCount(3);
  }
  await expect(globe).toHaveAttribute("data-auto-rotate", "false");
  // The planets wait while a card about one of them is open, then move on.
  const solarSeconds = () =>
    globe.evaluate((canvas) => Number(canvas.dataset.solarSeconds));
  await page.waitForTimeout(2_000);
  const paused = await solarSeconds();
  expect(paused).toBeGreaterThan(0);
  await page.waitForTimeout(1_500);
  expect(await solarSeconds()).toBe(paused);
  if (touch) {
    await returnToEarth(page, touch);
  }
  const [seaX, seaY] = await page.evaluate(startViewPoint, {
    lon: 34.5,
    lat: 43.2,
  });
  if (touch) await page.touchscreen.tap(seaX, seaY);
  else await page.mouse.move(seaX, seaY);
  await expect(card).not.toHaveClass(/visible/);
  await expect
    .poll(solarSeconds, { timeout: 15_000 })
    .toBeGreaterThan(paused + 1);
  // Touch screens have no room for Jupiter in the start view.
  if (touch) return;
  const { planets } = solarLayout(
    camera.position,
    camera.aspect,
    await solarSeconds(),
  );
  const jupiter = screenSpot(
    planets.find(({ data }) => data.id === "jupiter"),
    camera,
    camera.viewRect,
  );
  await page.mouse.move(jupiter.x, jupiter.y);
  await expect(card).toContainText("Jüpiter");
  await expect(card).toContainText("gaz devi");
  await expect(card).toContainText("fırtına");
  // The Moon, beside the globe; it waits while the card is open.
  const { moon } = solarLayout(
    camera.position,
    camera.aspect,
    await solarSeconds(),
  );
  const moonSpot = screenSpot(moon, camera, camera.viewRect);
  await page.mouse.move(moonSpot.x, moonSpot.y);
  await expect(card.locator(".country-card__name")).toHaveText("Ay");
  await expect(card).toContainText("384.400 km");
});
