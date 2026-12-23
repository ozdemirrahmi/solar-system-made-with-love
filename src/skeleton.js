import * as THREE from 'three';
import * as topojson from 'topojson-client';

export function createCountryBorders(world) {
  const mesh = topojson.mesh(world, world.objects.countries);
  const positions = [];
  for (const ring of mesh.coordinates) {
    for (let index = 0; index < ring.length - 1; index++) {
      const [lonA, latA] = ring[index];
      const [lonB, latB] = ring[index + 1];
      positions.push(...spherePoint(lonA, latA), ...spherePoint(lonB, latB));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({
      color: '#f5eaf2',
      transparent: true,
      opacity: 0.82,
      depthWrite: false
    })
  );
}

// Just above the surface: at 1.01 the lines visibly drifted off the filled
// coastlines when zoomed in (parallax). The sphere's facet sag at 128x64
// segments is ~0.0003, so 1.002 stays clear of z-fighting.
const BORDER_RADIUS = 1.002;

function spherePoint(lon, lat) {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon + 180);
  return [
    -BORDER_RADIUS * Math.sin(phi) * Math.cos(theta),
    BORDER_RADIUS * Math.cos(phi),
    BORDER_RADIUS * Math.sin(phi) * Math.sin(theta)
  ];
}

export function createSkeleton() {
  const group = new THREE.Group();
  const lineMaterial = new THREE.LineBasicMaterial({
    color: '#bfa6cc',
    transparent: true,
    opacity: 0.38
  });

  for (let lat = -75; lat <= 75; lat += 15) {
    const points = [];
    const phi = THREE.MathUtils.degToRad(90 - lat);
    for (let lon = -180; lon <= 180; lon += 3) {
      const theta = THREE.MathUtils.degToRad(lon);
      points.push(new THREE.Vector3(
        1.004 * Math.sin(phi) * Math.cos(theta),
        1.004 * Math.cos(phi),
        1.004 * Math.sin(phi) * Math.sin(theta)
      ));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), lineMaterial));
  }
  for (let lon = -180; lon < 180; lon += 15) {
    const points = [];
    const theta = THREE.MathUtils.degToRad(lon);
    for (let lat = -80; lat <= 80; lat += 3) {
      const phi = THREE.MathUtils.degToRad(90 - lat);
      points.push(new THREE.Vector3(
        1.004 * Math.sin(phi) * Math.cos(theta),
        1.004 * Math.cos(phi),
        1.004 * Math.sin(phi) * Math.sin(theta)
      ));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), lineMaterial));
  }

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.985, 64, 32),
    new THREE.MeshBasicMaterial({ color: '#17152e', transparent: true, opacity: 0.86 })
  );
  group.add(core);
  return group;
}
