import * as THREE from 'three';

const ATLAS_CELL_WIDTH = 448;
const ATLAS_CELL_HEIGHT = 128;

export function createFlightSprites(atlas, flags, items, camera) {
  if (!items.length) return null;

  camera.updateMatrixWorld(true);
  const cameraForward = camera.getWorldDirection(new THREE.Vector3());
  const cameraRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const cameraUp = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  // Sprites start in front of the camera, just outside the visible frame, so
  // they fly in from the screen edges toward their country.
  const startDepth = 0.55;
  const startCenter = camera.position.clone().addScaledVector(cameraForward, startDepth);
  const halfHeight = startDepth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const halfWidth = halfHeight * camera.aspect;
  const starts = [];
  const ends = [];
  const easts = [];
  const norths = [];
  const sizes = [];
  const atlasUvs = [];
  const timings = [];
  const colors = [];
  const flagUvs = [];
  const flagCells = [];
  const color = new THREE.Color();
  let seed = 0x6d2b79f5;
  const random = () => {
    seed = Math.imul(seed ^ seed >>> 15, seed | 1);
    seed ^= seed + Math.imul(seed ^ seed >>> 7, seed | 61);
    return ((seed ^ seed >>> 14) >>> 0) / 4294967296;
  };

  for (const item of items) {
    const latitude = THREE.MathUtils.degToRad(item.lat);
    const longitude = THREE.MathUtils.degToRad(item.lon);
    const cosLatitude = Math.cos(latitude);
    const end = new THREE.Vector3(
      cosLatitude * Math.cos(longitude),
      Math.sin(latitude),
      -cosLatitude * Math.sin(longitude)
    ).multiplyScalar(1.018);
    const east = new THREE.Vector3(-Math.sin(longitude), 0, -Math.cos(longitude));
    const north = new THREE.Vector3(
      -Math.sin(latitude) * Math.cos(longitude),
      cosLatitude,
      Math.sin(latitude) * Math.sin(longitude)
    );
    const textEast = item.angle === 90 ? north : east;
    const textNorth = item.angle === 90 ? east.clone().negate() : north;
    const edgeAngle = random() * Math.PI * 2;
    const edgeScale = 1.05 + random() * 0.5;
    const start = startCenter.clone()
      .addScaledVector(cameraRight, Math.cos(edgeAngle) * halfWidth * edgeScale)
      .addScaledVector(cameraUp, Math.sin(edgeAngle) * halfHeight * edgeScale);
    const actualTextWidth = item.widthPx / Math.max(1, item.latStretch);
    const width = actualTextWidth * ATLAS_CELL_WIDTH / item.atlasTextWidth *
      2 * Math.PI / item.textureWidth;
    const height = item.heightPx * ATLAS_CELL_HEIGHT / item.atlasTextHeight *
      Math.PI / item.textureHeight;

    starts.push(...start.toArray());
    ends.push(...end.toArray());
    easts.push(...textEast.toArray());
    norths.push(...textNorth.toArray());
    sizes.push(width, height);
    atlasUvs.push(...item.atlasUv);
    timings.push(item.delay, item.duration);
    // Same sRGB value the text texture uses; the shader converts the result.
    color.setStyle(item.color || '#ffffff', THREE.SRGBColorSpace);
    colors.push(color.r, color.g, color.b);
    // Part of the country's flag under this word (flagCell.z < 0: no flag,
    // the palette color is used).
    flagUvs.push(...(item.flagUv || [0, 0, 0, 0]));
    flagCells.push(...(item.flagCell || [-1, -1, -1, -1]));
  }

  const plane = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = plane.index;
  geometry.setAttribute('position', plane.attributes.position);
  geometry.setAttribute('uv', plane.attributes.uv);
  geometry.instanceCount = items.length;
  geometry.setAttribute('aStart', new THREE.InstancedBufferAttribute(new Float32Array(starts), 3));
  geometry.setAttribute('aEnd', new THREE.InstancedBufferAttribute(new Float32Array(ends), 3));
  geometry.setAttribute('aEast', new THREE.InstancedBufferAttribute(new Float32Array(easts), 3));
  geometry.setAttribute('aNorth', new THREE.InstancedBufferAttribute(new Float32Array(norths), 3));
  geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(sizes), 2));
  geometry.setAttribute('aAtlasUv', new THREE.InstancedBufferAttribute(new Float32Array(atlasUvs), 4));
  geometry.setAttribute('aTiming', new THREE.InstancedBufferAttribute(new Float32Array(timings), 2));
  geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute('aFlagUv', new THREE.InstancedBufferAttribute(new Float32Array(flagUvs), 4));
  geometry.setAttribute('aFlagCell', new THREE.InstancedBufferAttribute(new Float32Array(flagCells), 4));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uAtlas: { value: atlas },
      uFlags: { value: flags },
      uProgress: { value: 0 }
    },
    vertexShader: `
      attribute vec3 aStart;
      attribute vec3 aEnd;
      attribute vec3 aEast;
      attribute vec3 aNorth;
      attribute vec2 aSize;
      attribute vec4 aAtlasUv;
      attribute vec2 aTiming;
      attribute vec3 aColor;
      attribute vec4 aFlagUv;
      attribute vec4 aFlagCell;
      uniform float uProgress;
      varying vec3 vColor;
      varying vec2 vFlagUv;
      varying vec4 vFlagCell;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vGlow;
      void main() {
        float rawProgress = clamp((uProgress - aTiming.x) / aTiming.y, 0.0, 1.0);
        float eased = 1.0 - pow(1.0 - rawProgress, 3.0);
        vec3 center = mix(aStart, aEnd, eased);
        float scale = mix(2.2, 1.0, eased);
        vec3 positionOnGlobe = center +
          aEast * position.x * aSize.x * scale +
          aNorth * position.y * aSize.y * scale;
        vec4 mvPosition = modelViewMatrix * vec4(positionOnGlobe, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vUv = aAtlasUv.xy + uv * aAtlasUv.zw;
        vColor = aColor;
        // Plane uv.y is 0 at the bottom; the flag atlas is top-left based.
        vFlagUv = aFlagUv.xy + vec2(uv.x, 1.0 - uv.y) * aFlagUv.zw;
        vFlagCell = aFlagCell;
        vAlpha = smoothstep(0.0, 0.08, rawProgress) *
          (1.0 - smoothstep(0.82, 1.0, rawProgress));
        vGlow = 1.0 + 0.4 * exp(-pow((rawProgress - 0.88) * 18.0, 2.0));
      }
    `,
    fragmentShader: `
      uniform sampler2D uAtlas;
      uniform sampler2D uFlags;
      varying vec3 vColor;
      varying vec2 vFlagUv;
      varying vec4 vFlagCell;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vGlow;
      void main() {
        vec4 sprite = texture2D(uAtlas, vUv);
        vec3 tint = vFlagCell.z < 0.0
          ? vColor
          : texture2D(uFlags, clamp(vFlagUv, vFlagCell.xy, vFlagCell.zw)).rgb;
        gl_FragColor = vec4(sprite.rgb * tint * vGlow, sprite.a * vAlpha * 0.88);
        #include <colorspace_fragment>
      }
    `
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

