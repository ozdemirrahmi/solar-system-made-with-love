import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { config } from './config.js';
import { createSkeleton, createCountryBorders } from './skeleton.js';
import { createGlobeTexture } from './textureBuilder.js';
import { createFlightSprites } from './flightSprites.js';
import { CountryHover, bodyId } from './countryHover.js';
import { GlobeSpin, TAP_MAX_MOVE } from './globeSpin.js';
import { NOISE, SolarSystem, SOLAR_FAR } from './solarSystem.js';
import { ProvinceView } from './provinceView.js';
import { OrbitView } from './orbitView.js';
import { Memories } from './memories.js';
import { NoteBubble } from './noteBubble.js';
import { PasswordField } from './passwordField.js';
import { strings } from './strings.js';
import { hideGestureTipAfter } from './ui.js';

// The camera starts this many times farther out and approaches during the
// skeleton phase of the intro.
const INTRO_START_DISTANCE = 1.6;
const SKELETON_SECONDS = 2.2;
// After the opening text starts fading, the words start flying this much
// later (the text's 1.4 s CSS fade), while the camera still approaches.
const WORDS_AFTER_TEXT_SECONDS = 1.4;
const REDUCED_WORDS_AFTER_TEXT_SECONDS = 0.3;
// The intro clocks advance by frame time capped at this, so a long frame
// (texture upload, first draw of the 8192 textures) pauses the animation
// instead of skipping part of it, while a slow but steady device (10 fps)
// still plays it at normal speed.
const MAX_FRAME_SECONDS = 0.25;
// Idle rotation around the globe's own axis.
const AUTO_ROTATE_DEGREES_PER_SECOND = 1.68;
// A pointer press that moves no more than TAP_MAX_MOVE and is released within
// this time is a tap (selects a country with touch), not a drag.
const TAP_MAX_MS = 350;

function mulberry32(seed) {
  return function random() {
    let value = seed += 0x6D2B79F5;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

export class Globe {
  constructor(canvas) {
    this.canvas = canvas;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.introProgress = 0;
    this.introComplete = false;
    this.texturesReady = false;
    this.wordsStarted = false;
    this.wordSeconds = 0;
    this.skeletonSeconds = 0;
    // Intro stages: 'text' (opening text and password field, data loads) ->
    // 'transition' (text fades, grid and camera come in) -> 'words' (words
    // fly) -> 'done'.
    this.stage = 'text';
    this.pageStartedAt = performance.now();
    this.framesSinceReady = 0;
    this.introText = document.querySelector('#intro-text');
    this.canvas.dataset.introStage = this.stage;
    this.lastFrameAt = null;
    this.hover = null;
    this.provinceView = null;
    this.orbitView = null;
    this.lastInteraction = performance.now();
    this.adaptiveDpr = Math.min(window.devicePixelRatio || 1, config.DPR_MAX);
    this.renderer = this.createRenderer();
    this.memories = new Memories(config.API_URL);
    this.password = new PasswordField(this.introText.querySelector('form'), this.memories);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#09091f');
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, SOLAR_FAR);
    // The globe and everything on it: turned in place by the left button or a
    // finger on it, while the camera stays.
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.pointersDown = new Set();
    this.spin = new GlobeSpin(this.camera, this.root);
    this.controls = this.createControls();
    this.spin.attach(this.canvas);
    this.spin.useControls(this.controls);
    this.skeleton = createSkeleton();
    this.flightSprites = null;
    this.countryBorders = null;
    this.solarSystem = null;
    this.setupCanvas();
  }

  createRenderer() {
    try {
      return new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance'
      });
    } catch {
      document.querySelector('#fallback').hidden = false;
      // The opening text would cover the fallback map forever.
      if (this.introText) this.introText.hidden = true;
      this.canvas.hidden = true;
      throw new Error(strings.webglFallback);
    }
  }

  createControls() {
    const controls = new OrbitControls(this.camera, this.canvas);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.minDistance = config.MIN_DISTANCE;
    controls.maxDistance = config.MAX_DISTANCE;
    controls.rotateSpeed = 0.62;
    controls.zoomSpeed = 0.72;
    this.camera.position.set(0, 0, config.CAMERA_DISTANCE * 1.75);
    return controls;
  }

  setupCanvas() {
    this.bindEvents();
    this.resize();

    const geometry = new THREE.SphereGeometry(1, 128, 64);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uGroundTexture: { value: null },
        uTextTexture: { value: null },
        uRevealTexture: { value: null },
        uHighlightMask: { value: null },
        uHighlight: { value: 0 },
        uLandColor: { value: new THREE.Color(config.LAND_COLOR) },
        uIceColor: { value: new THREE.Color(config.ICE_COLOR) },
        uDeepColor: { value: new THREE.Color(config.OCEAN_COLORS.deep) },
        uOpenColor: { value: new THREE.Color(config.OCEAN_COLORS.open) },
        uCoastColor: { value: new THREE.Color(config.OCEAN_COLORS.coast) },
        uIntroColor: { value: new THREE.Color(config.INTRO_GLOBE_COLOR) },
        uProgress: { value: 0 }
      },
      vertexShader: this.vertexShader(),
      fragmentShader: this.fragmentShader()
    });
    this.globe = new THREE.Mesh(geometry, material);
    // Hidden until its textures exist; the skeleton plays meanwhile.
    this.globe.visible = false;
    this.root.add(this.globe);
    this.skeleton.traverse(object => {
      if (object.material) {
        object.material.transparent = true;
        object.material.opacity = 0;
      }
    });
    this.root.add(this.skeleton);

    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.025, 96, 48),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        uniforms: { uColor: { value: new THREE.Color('#c65a82') } },
        vertexShader: `
          varying vec3 vNormal;
          void main() {
            vNormal = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vNormal;
          uniform vec3 uColor;
          void main() {
            float fresnel = pow(1.0 - abs(vNormal.z), 2.5);
            gl_FragColor = vec4(uColor, fresnel * 0.42);
          }
        `
      })
    );
    this.root.add(atmosphere);
    this.addStars();
  }

  addStars() {
    const positions = [];
    const random = mulberry32(20261220);
    for (let index = 0; index < 700; index++) {
      const radius = 12 + random() * 18;
      const theta = random() * Math.PI * 2;
      const phi = Math.acos(2 * random() - 1);
      positions.push(
        radius * Math.sin(phi) * Math.cos(theta),
        radius * Math.cos(phi),
        radius * Math.sin(phi) * Math.sin(theta)
      );
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const stars = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: '#b8a4c8', size: 0.018, transparent: true, opacity: 0.68, depthWrite: false
      })
    );
    // Nearer than the planets, but drawn first so they never show on them.
    stars.renderOrder = -10;
    this.scene.add(stars);
    this.stars = stars;
  }

  vertexShader() {
    return `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vPoint;
      void main() {
        vUv = uv;
        vPoint = position;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;
  }

  fragmentShader() {
    return `
      uniform sampler2D uGroundTexture;
      uniform sampler2D uTextTexture;
      uniform sampler2D uRevealTexture;
      uniform sampler2D uHighlightMask;
      uniform float uHighlight;
      uniform vec3 uLandColor;
      uniform vec3 uIceColor;
      uniform vec3 uDeepColor;
      uniform vec3 uOpenColor;
      uniform vec3 uCoastColor;
      uniform vec3 uIntroColor;
      uniform float uProgress;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vPoint;
      ${NOISE}

      // The share of land around a place, from the mipmap of the ground that
      // is 'across' texels wide. Four samples placed for a cubic B-spline, so
      // that its big texels do not show.
      float landAround(vec2 uv, float across) {
        float level = round(log2(float(textureSize(uGroundTexture, 0).x) / across));
        vec2 size = vec2(across, across * 0.5);
        vec2 at = uv * size - 0.5;
        vec2 f = fract(at);
        vec2 f2 = f * f;
        vec2 f3 = f2 * f;
        vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
        vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
        vec2 w3 = f3 / 6.0;
        vec2 near = w0 + w1;
        vec2 far = 1.0 - near;
        vec4 spot = vec4(at - f - 0.5 + w1 / near, at - f + 1.5 + w3 / far) / size.xyxy;
        vec4 land = vec4(
          dot(textureLod(uGroundTexture, spot.xy, level).rg, vec2(1.0)),
          dot(textureLod(uGroundTexture, spot.zy, level).rg, vec2(1.0)),
          dot(textureLod(uGroundTexture, spot.xw, level).rg, vec2(1.0)),
          dot(textureLod(uGroundTexture, spot.zw, level).rg, vec2(1.0)));
        return dot(land, vec4(near.x * near.y, far.x * near.y, near.x * far.y, far.x * far.y));
      }

      void main() {
        vec2 ground = texture2D(uGroundTexture, vUv).rg;
        vec4 text = texture2D(uTextTexture, vUv);
        vec4 revealTex = texture2D(uRevealTexture, vUv);
        float reveal = (revealTex.r * 256.0 + revealTex.g) * 255.0 / 65535.0;
        // Land fades in per country while its words land (blue channel:
        // below 0.5 = ocean, else the land's reveal progress).
        float landBlue = revealTex.b * 255.0;
        float landOrder = (landBlue - 128.0) / 127.0;
        float land = landBlue < 127.5 ? 1.0 : smoothstep(landOrder - 0.12, landOrder + 0.12, uProgress);
        // The sea gets lighter toward the coast, over a few degrees and then
        // over the last one, and has wide, faint patches far out. Hidden land
        // has the color of the open sea and the coasts light up when all land
        // is there, so no continent outline shows before the words arrive.
        float shallow = smoothstep(0.73, 1.0, uProgress);
        // (Two turned grids: a single one shows its straight edges.)
        float patches = 0.6 * noise(vPoint * 2.4 + vPoint.yzx * 1.1 + 4.0) + 0.4 * noise(vPoint.zxy * 4.3 - vPoint * 1.9);
        float open = 0.55 * smoothstep(0.3, 0.8, patches);
        open = max(open, smoothstep(0.0, 0.55, landAround(vUv, 128.0)) * shallow);
        vec3 ocean = mix(uDeepColor, uOpenColor, open);
        ocean = mix(ocean, uCoastColor, smoothstep(0.04, 0.6, landAround(vUv, 512.0)) * shallow);
        ocean = mix(uIntroColor, ocean, smoothstep(0.0, 0.3, uProgress));
        vec3 fill = mix(ocean, ocean * (1.0 - ground.r - ground.g) + uLandColor * ground.r + uIceColor * ground.g, land);
        float light = 0.82 + 0.18 * max(dot(vNormal, normalize(vec3(-0.35, 0.55, 0.75))), 0.0);
        // Water shines where it mirrors that light.
        float water = 1.0 - (ground.r + ground.g) * land;
        float shine = pow(max(dot(vNormal, normalize(vec3(-0.35, 0.55, 1.75))), 0.0), 22.0);
        fill += uCoastColor * 0.35 * shine * water * smoothstep(0.0, 0.3, uProgress);
        float mask = smoothstep(reveal - 0.025, reveal + 0.025, uProgress);
        vec3 color = mix(fill * light, text.rgb * light, text.a * mask);
        // Hovered country: brighter land and words, a soft rim at its edge,
        // and the rest of the globe dimmed a little so it stands out.
        float hovered = texture2D(uHighlightMask, vUv).r * uHighlight;
        float rim = (1.0 - abs(hovered / max(uHighlight, 0.001) - 0.5) * 2.0) * uHighlight;
        vec3 lifted = color * 1.35 + vec3(0.035, 0.025, 0.04);
        color = mix(color * (1.0 - 0.22 * uHighlight), lifted, hovered);
        color += vec3(0.55, 0.32, 0.45) * clamp(rim, 0.0, 1.0) * 0.35;
        gl_FragColor = vec4(color, 1.0);
        // Textures are sRGB (decoded to linear on sampling); convert back to
        // the output color space or the palette renders far too dark.
        #include <colorspace_fragment>
      }
    `;
  }

  bindEvents() {
    this.canvas.addEventListener('wheel', () => {
      this.userMovedCamera = true;
    }, { passive: true });
    // The intro always plays to the end (no skip).
    // Afterwards a tap selects the country under it (touch); a tap or click
    // on Turkey opens its province map, one on the Sun, the Moon or a planet
    // flies there.
    this.canvas.addEventListener('pointerdown', event => {
      this.userMovedCamera = true;
      this.lastInteraction = performance.now();
      this.pointersDown.add(event.pointerId);
      // A second finger (pinch) or another mouse button is no tap.
      this.press = event.isPrimary && event.button === 0
        ? { x: event.clientX, y: event.clientY, at: performance.now() }
        : null;
    }, { passive: true });
    this.canvas.addEventListener('pointerup', event => {
      this.lastInteraction = performance.now();
      const press = this.press;
      this.press = null;
      if (!press || performance.now() - press.at > TAP_MAX_MS ||
          Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_MAX_MOVE) {
        return;
      }
      if (!this.introComplete || !this.hover) return;
      if (this.orbitView.active) {
        this.orbitView.tap(event);
        return;
      }
      if (this.provinceView.active) {
        this.provinceView.tap(event);
        return;
      }
      const touch = event.pointerType !== 'mouse';
      const code = this.hover.pick(event.clientX, event.clientY, touch);
      if (code === 'TR') this.provinceView.open();
      else if (bodyId(code)) this.orbitView.open(bodyId(code));
      else if (touch) this.hover.tap(code);
    }, { passive: true });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.canvas.addEventListener(type, event => {
        this.pointersDown.delete(event.pointerId);
      }, { passive: true });
    }
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      this.visible = !document.hidden;
    });
    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.contextLost = true;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.resize();
    });
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.adaptiveDpr = Math.min(window.devicePixelRatio || 1, config.DPR_MAX);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.adaptiveDpr);
    this.renderer.setSize(width, height, false);
  }

  setStage(stage) {
    this.stage = stage;
    this.canvas.dataset.introStage = stage;
  }

  // The opening text leaves once the password is accepted, it has been shown
  // long enough and the textures have been drawn at least once behind it (so
  // the GPU upload of the big textures happens while the text is still up).
  updateStage(now) {
    if (this.stage === 'text') {
      const minSeconds = this.reducedMotion
        ? config.REDUCED_INTRO_TEXT_MIN_SECONDS
        : config.INTRO_TEXT_MIN_SECONDS;
      if (this.password.accepted && this.framesSinceReady >= 2 && (now - this.pageStartedAt) / 1000 >= minSeconds) {
        this.setStage('transition');
        this.introText?.classList.add('leaving');
        window.setTimeout(() => { if (this.introText) this.introText.hidden = true; }, 1600);
        hideGestureTipAfter(6000);
      }
    } else if (this.stage === 'transition') {
      const wordsAfter = this.reducedMotion
        ? REDUCED_WORDS_AFTER_TEXT_SECONDS
        : WORDS_AFTER_TEXT_SECONDS;
      if (this.skeletonSeconds >= wordsAfter) {
        this.setStage('words');
        this.wordsStarted = true;
      }
    }
  }

  finishIntro() {
    this.setStage('done');
    this.introComplete = true;
    this.introProgress = 1;
    this.canvas.dataset.introProgress = '1.000';
    // Finish the approach, but keep a zoom-in the user already made.
    if (this.camera.position.length() > config.CAMERA_DISTANCE) {
      this.setCameraDistance(config.CAMERA_DISTANCE);
    }
    // Past 1 so that the latest reveal values (up to 0.99) are fully opaque.
    this.globe.material.uniforms.uProgress.value = 1.1;
    if (this.flightSprites) this.flightSprites.material.uniforms.uProgress.value = 1.1;
    this.solarSystem.setOpacity(1);
    this.skeleton.traverse(object => {
      if (object.material) object.material.opacity = 0.38;
    });
    if (this.countryBorders) {
      this.countryBorders.material.opacity = config.BORDER_LINE_FINAL_OPACITY;
      this.countryBorders.visible = config.BORDER_LINE_FINAL_OPACITY > 0;
    }
  }

  async start() {
    this.visible = !document.hidden;
    this.lookAtStart();
    // Placed for the final start view; drawn (fully transparent) from the
    // first frame, so its shaders compile behind the opening text.
    this.solarSystem = new SolarSystem(this.camera, this.camera.aspect);
    this.scene.add(this.solarSystem.group);
    this.setCameraDistance(config.CAMERA_DISTANCE * INTRO_START_DISTANCE);
    // The skeleton intro starts at t=0 and plays while data and fonts load.
    this.animate();
    const bordersReady = !config.INTRO_COUNTRY_BORDERS
      ? Promise.resolve()
      : fetch('./data/world.json')
        .then(response => response.json())
        .then(world => {
          this.countryBorders = createCountryBorders(world);
          this.countryBorders.material.opacity = 0;
          this.root.add(this.countryBorders);
        });
    const [texture] = await Promise.all([createGlobeTexture(), bordersReady]);
    this.globe.material.uniforms.uGroundTexture.value = texture.ground;
    this.globe.material.uniforms.uTextTexture.value = texture.text;
    this.globe.material.uniforms.uRevealTexture.value = texture.reveal;
    const uploadTimings = {};
    for (const name of ['ground', 'text', 'reveal', 'atlas', 'flags']) {
      const uploadStartedAt = performance.now();
      this.renderer.initTexture(texture[name]);
      uploadTimings[name] = Number((performance.now() - uploadStartedAt).toFixed(1));
    }
    texture.report.textureUploadMs = uploadTimings;
    window.__LOVE_LAYOUT_REPORT__ = texture.report;
    if (!this.reducedMotion) {
      this.flightSprites = createFlightSprites(
        texture.atlas,
        texture.flags,
        texture.flights,
        this.camera
      );
      if (this.flightSprites) this.root.add(this.flightSprites);
    }
    this.hover = new CountryHover({
      canvas: this.canvas,
      camera: this.camera,
      globe: this.root,
      uniforms: this.globe.material.uniforms,
      countries: texture.countries,
      solarSystem: this.solarSystem,
      // 2048 x 1024 (8 MB) on both tiers: soft but not blocky edges when
      // zoomed in close, cheap enough to re-upload when the country changes.
      maskWidth: 2048
    });
    // One bubble for the provinces and the hidden items: only one is ever open.
    const notes = new NoteBubble(this.canvas, this.memories);
    this.provinceView = new ProvinceView({
      canvas: this.canvas,
      camera: this.camera,
      controls: this.controls,
      spin: this.spin,
      hover: this.hover,
      notes,
      reducedMotion: this.reducedMotion
    });
    this.orbitView = new OrbitView({
      canvas: this.canvas,
      camera: this.camera,
      controls: this.controls,
      spin: this.spin,
      hover: this.hover,
      solarSystem: this.solarSystem,
      notes,
      reducedMotion: this.reducedMotion
    });
    this.globe.visible = true;
    this.texturesReady = true;
    this.canvas.dataset.ready = 'true';
  }

  setCameraDistance(distance) {
    this.camera.position.setLength(distance);
  }

  lookAtStart() {
    const phi = THREE.MathUtils.degToRad(90 - config.START_VIEW.lat);
    const theta = THREE.MathUtils.degToRad(config.START_VIEW.lon + 90);
    this.camera.position.set(
      config.CAMERA_DISTANCE * Math.sin(phi) * Math.sin(theta),
      config.CAMERA_DISTANCE * Math.cos(phi),
      config.CAMERA_DISTANCE * Math.sin(phi) * Math.cos(theta)
    );
    this.camera.lookAt(0, 0, 0);
    this.controls.target.set(0, 0, 0);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    if (!this.visible || this.contextLost) return;

    const now = performance.now();
    const frameMs = this.lastFrameAt === null ? 0 : now - this.lastFrameAt;
    this.lastFrameAt = now;
    const frameSeconds = Math.min(frameMs / 1000, MAX_FRAME_SECONDS);
    if (!this.introComplete) {
      const duration = this.reducedMotion ? config.REDUCED_INTRO_DURATION : config.INTRO_DURATION;
      // The skeleton (grid, camera approach) starts when the opening text
      // leaves; the words start WORDS_AFTER_TEXT_SECONDS later. Both clocks
      // advance by capped frame time.
      this.updateStage(now);
      if (this.stage !== 'text') this.skeletonSeconds += frameSeconds;
      if (this.wordsStarted) this.wordSeconds += frameSeconds;
      const pageSeconds = this.skeletonSeconds;
      const skeletonDuration = this.reducedMotion ? 0.5 : SKELETON_SECONDS;
      const skeletonProgress = THREE.MathUtils.smoothstep(pageSeconds, 0, skeletonDuration);
      if (!this.userMovedCamera) {
        this.setCameraDistance(THREE.MathUtils.lerp(
          config.CAMERA_DISTANCE * INTRO_START_DISTANCE,
          config.CAMERA_DISTANCE,
          skeletonProgress
        ));
      }
      this.solarSystem.setOpacity(skeletonProgress);
      this.introProgress = Math.min(this.wordSeconds / duration, 1);
      this.canvas.dataset.introProgress = this.introProgress.toFixed(3);
      this.globe.material.uniforms.uProgress.value = this.introProgress;
      if (this.flightSprites) {
        this.flightSprites.material.uniforms.uProgress.value = this.introProgress;
      }
      const wave = 0.72 + 0.28 * Math.sin(pageSeconds * Math.PI * 0.9);
      this.skeleton.traverse(object => {
        if (object.material) object.material.opacity = object.material.color?.getHex() === 0x17152e
          ? 0.72
          : 0.38 * skeletonProgress * wave;
      });
      if (this.countryBorders) {
        // Lines frame the skeleton, then hand over to the words as they land.
        const handover = THREE.MathUtils.smoothstep(this.introProgress, 0.55, 0.95);
        this.countryBorders.material.opacity = THREE.MathUtils.lerp(
          0.82 * skeletonProgress * wave,
          config.BORDER_LINE_FINAL_OPACITY,
          handover
        );
      }
      if (this.texturesReady && this.introProgress >= 1) this.finishIntro();
    }

    // A held button, a hovered or selected country or planet, the province
    // map and a visit to a planet hold the globe still; it turns again AUTO_ROTATE_DELAY
    // after the pointer leaves it.
    if (this.pointersDown.size || this.hover?.code || this.provinceView?.active || this.orbitView?.active) {
      this.lastInteraction = now;
    }
    const idleFor = now - this.lastInteraction;
    const autoRotate = this.introComplete && idleFor > config.AUTO_ROTATE_DELAY;
    if (this.canvas.dataset.autoRotate !== String(autoRotate)) {
      this.canvas.dataset.autoRotate = String(autoRotate);
    }
    // Close to the surface the same drag would sweep far more of it, so
    // rotate and zoom speed follow the altitude above the globe or the planet.
    const distance = this.orbitView?.active ? this.orbitView.radii : this.camera.position.length();
    const altitude = (distance - 1) / (config.CAMERA_DISTANCE - 1);
    this.controls.rotateSpeed = 0.62 * THREE.MathUtils.clamp(altitude, 0.05, 1.4);
    this.controls.zoomSpeed = 0.72 * THREE.MathUtils.clamp(altitude, 0.25, 1);
    this.controls.update();
    this.spin.update(frameSeconds, autoRotate ? AUTO_ROTATE_DEGREES_PER_SECOND * frameSeconds : 0);
    this.provinceView?.updateFlight(frameSeconds);
    this.orbitView?.updateFlight(frameSeconds);
    // The stars are endlessly far: they go along with the camera.
    this.stars.position.copy(this.camera.position);
    if (this.introComplete) {
      this.hover?.update(now, frameMs);
      this.canvas.dataset.solarSeconds = this.solarSystem.seconds.toFixed(1);
    }
    this.renderer.render(this.scene, this.camera);
    this.provinceView?.update(now, frameSeconds, this.adaptiveDpr);
    this.orbitView?.update(now);
    if (this.texturesReady) this.framesSinceReady += 1;
  }
}
