import * as THREE from 'three';
import { test, expect } from '@playwright/test';
import { config } from '../src/config.js';
import { MOON, PLANETS, SUN } from '../src/planets.js';
import {
  MOON_ORBIT, MOON_SECONDS, orbitRadius, orbitSeconds, planetAt, screenSpot, SolarSystem, solarLayout
} from '../src/solarSystem.js';
import { strings } from '../src/strings.js';
import { cameraAt, startCamera, sunPoint } from './solarView.js';

const SCREENS = [[1440, 900], [1920, 1080], [390, 664], [412, 839], [768, 1024], [810, 1080], [1194, 834]];

const onScreen = ({ x, y }, { width, height }) => x > 0 && x < width && y > 0 && y < height;

// Moments spread over the slowest orbit.
const MOMENTS = [0, 45, 200, 777, 1900, 3300, 4600];

test('planets keep their real order and stay on their orbits while they circle the Sun', () => {
  const radii = PLANETS.map(({ au }) => orbitRadius(au));
  expect(radii).toEqual([...radii].sort((a, b) => a - b));
  const years = PLANETS.map(({ au }) => orbitSeconds(au));
  expect(years).toEqual([...years].sort((a, b) => a - b));
  for (const [width, height] of SCREENS) {
    const camera = startCamera(width, height);
    const sunAtStart = solarLayout(camera.position, camera.aspect).sun.position;
    for (const seconds of MOMENTS) {
      const { sun, planets } = solarLayout(camera.position, camera.aspect, seconds);
      expect(sun.position.equals(sunAtStart)).toBe(true);
      expect(sun.position.length()).toBeCloseTo(orbitRadius(1), 6);
      for (const { data, position } of planets) {
        expect(position.distanceTo(sun.position), data.id).toBeCloseTo(orbitRadius(data.au), 6);
      }
    }
  }
});

test('every planet goes around the same way and is back after its year', () => {
  const camera = startCamera(1440, 900);
  const { basis, sun } = solarLayout(camera.position, camera.aspect);
  for (const planet of PLANETS) {
    const arm = seconds => planetAt(planet, basis, seconds).position.sub(sun.position);
    const year = orbitSeconds(planet.au);
    expect(arm(0).cross(arm(year / 4)).normalize().dot(basis.normal), planet.id).toBeCloseTo(1, 6);
    expect(arm(year).distanceTo(arm(0)), planet.id).toBeLessThan(1e-6);
  }
});

test('no planet looms: at every place on its orbit it looks smaller than the Sun', () => {
  const camera = startCamera(1440, 900);
  const { basis } = solarLayout(camera.position, camera.aspect);
  for (const planet of PLANETS) {
    const sizes = Array.from({ length: 180 }, (_, step) => {
      const { position, radius } = planetAt(planet, basis, orbitSeconds(planet.au) * step / 180);
      return 2 * Math.asin(radius / position.length()) * 180 / Math.PI;
    });
    expect(Math.max(...sizes), planet.id).toBeLessThan(5);
    expect(Math.min(...sizes), planet.id).toBeGreaterThan(0.5);
  }
});

test('the Sun shows beside the globe in the start view of every screen', () => {
  for (const [width, height] of SCREENS) {
    const camera = startCamera(width, height);
    const [x, y] = sunPoint(camera);
    expect(onScreen({ x, y }, camera.viewRect), `${width}x${height}`).toBe(true);
    // Outside the globe's disc: 1 / sqrt(d^2 - 1) in units of tan(angle).
    const globeRadius = height / 2 / Math.tan(19 * Math.PI / 180) / Math.sqrt(config.CAMERA_DISTANCE ** 2 - 1);
    expect(Math.hypot(x - width / 2, y - height / 2), `${width}x${height}`).toBeGreaterThan(globeRadius);
  }
});

test('the Moon circles the globe: beside it at first, never over the words or the Sun in the start view', () => {
  for (const [width, height] of SCREENS) {
    const camera = startCamera(width, height);
    const name = `${width}x${height}`;
    const at = seconds => solarLayout(camera.position, camera.aspect, seconds);
    const globeRadius = height / 2 / Math.tan(19 * Math.PI / 180) / Math.sqrt(config.CAMERA_DISTANCE ** 2 - 1);
    const first = screenSpot(at(0).moon, camera, camera.viewRect);
    expect(onScreen(first, camera.viewRect) && !first.behindGlobe, name).toBe(true);
    expect(at(MOON_SECONDS).moon.position.distanceTo(at(0).moon.position)).toBeLessThan(1e-6);
    for (let step = 0; step < 360; step++) {
      const { sun, moon } = at(MOON_SECONDS * step / 360);
      expect(moon.position.length()).toBeCloseTo(MOON_ORBIT, 6);
      const spot = screenSpot(moon, camera, camera.viewRect);
      if (!spot) continue;
      const { x, y, radius } = spot;
      const shows = x > -radius && x < width + radius && y > -radius && y < height + radius;
      if (!shows || spot.behindGlobe) continue;
      const nearer = moon.position.distanceTo(camera.position) < config.CAMERA_DISTANCE;
      if (nearer) {
        expect(Math.hypot(x - width / 2, y - height / 2), `${name} step ${step}`).toBeGreaterThan(globeRadius + radius);
      }
      const sunSpot = screenSpot(sun, camera, camera.viewRect);
      expect(Math.hypot(x - sunSpot.x, y - sunSpot.y), `${name} step ${step}`).toBeGreaterThan(sunSpot.radius + radius);
    }
  }
});

test('the Moon in front of the globe is picked from afar and gone up close', () => {
  const start = startCamera(1440, 900);
  const system = new SolarSystem(start, start.aspect);
  const { position } = system.bodies.get('moon');
  const { theta, phi } = new THREE.Spherical().setFromVector3(position);
  const pickFrom = distance => {
    // Looking at the globe's center with the Moon right in between.
    const camera = cameraAt({
      lon: THREE.MathUtils.radToDeg(theta) - 90, lat: 90 - THREE.MathUtils.radToDeg(phi), distance, width: 1440, height: 900
    });
    start.position.copy(camera.position);
    start.quaternion.copy(camera.quaternion);
    start.updateMatrixWorld();
    system.setOpacity(1);
    return system.pick(720, 450, camera.viewRect, false, true);
  };
  expect(pickFrom(config.MAX_DISTANCE)).toBe('moon');
  expect(pickFrom(config.CAMERA_DISTANCE)).toBeNull();
  expect(pickFrom(config.MIN_DISTANCE)).toBeNull();
});

test('zoomed out, looking around brings every planet onto the screen, wherever it is', () => {
  for (const [width, height] of SCREENS) {
    const start = startCamera(width, height);
    const cameras = [];
    for (let lon = 0; lon < 360; lon += 10) {
      // A phone shows the sky only in a narrow frame around the globe:
      // steps of 20 degrees jump over it.
      for (let lat = -80; lat <= 80; lat += 10) {
        cameras.push(cameraAt({ lon, lat, distance: config.MAX_DISTANCE, width, height }));
      }
    }
    for (const seconds of MOMENTS) {
      for (const planet of solarLayout(start.position, start.aspect, seconds).planets) {
        const seen = cameras.some(camera => {
          const spot = screenSpot(planet, camera, camera.viewRect);
          return spot && !spot.behindGlobe && onScreen(spot, camera.viewRect);
        });
        expect(seen, `${planet.data.id} after ${seconds} s at ${width}x${height}`).toBe(true);
      }
    }
  }
});

test('every body has a name, facts, what sets it apart and more for the panel, in Turkish', () => {
  for (const { id, name, facts, features, more, details } of [SUN, MOON, ...PLANETS]) {
    expect(name, id).toBeTruthy();
    expect(features, id).toHaveLength(3);
    for (const feature of features) expect(feature, id).toMatch(/\.$/);
    for (const key of Object.keys({ ...facts, ...more })) expect(strings.bodyFacts[key], `${id}: ${key}`).toBeTruthy();
    expect(Object.keys(more), id).toEqual(expect.arrayContaining(['rotation', 'gravity']));
    expect(Object.keys(details).length, id).toBeGreaterThanOrEqual(3);
    for (const text of Object.values(details)) expect(text, id).toMatch(/\.$/);
  }
  for (const { id, facts } of PLANETS) {
    expect(Object.keys(facts), id).toEqual(['type', 'sunDistance', 'earthNearest', 'diameter', 'year', 'moons']);
  }
});
