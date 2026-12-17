// Molecules drawn as thousands of particles (Three.js points).
// Between shapes, particles burst outwards, swirl, then settle into the next molecule.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';
import { SHAPES, ELEMENTS, hexToRgb, mixHex } from './shapes.js';

const BOND_TINT = '#d8bfc8';
const CLOUD_TINT = '#d4b3bf';
const HALO_FRACTION = 0.14;
const haloStart = (M) => Math.round(M * (1 - HALO_FRACTION));

// Small deterministic RNG so every visit samples the same molecules.
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDir(r) {
  // Gaussian-ish direction via normalised sum of uniforms.
  let x, y, z, l;
  do { x = r() * 2 - 1; y = r() * 2 - 1; z = r() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 1e-4);
  l = Math.sqrt(l);
  return [x / l, y / l, z / l];
}

// Flat shapes painted from a drawing or an image (a word, a logo), so the same particles that make the
// molecules can also morph into them. Registered by name and used like any other shape.
const IMAGE_SHAPES = {};
export function registerImageShape(name, opts) { IMAGE_SHAPES[name] = opts; }

function sampleImageShape(o, M, seed) {
  const r = rng(seed);
  const { draw, aspect, colors = ['#830051', '#f0ab00'], imageColors = false, thick = 0.1, offsetX = 0, size = 1 } = o;
  const W = 1000, H = Math.round(W / aspect);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  draw(ctx, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  const pos = new Float32Array(M * 3);
  const col = new Float32Array(M * 3);
  const nMain = haloStart(M);
  const norm = Math.hypot(0.5, 0.5 / aspect); // half-diagonal, so the shape fits the unit sphere like a molecule
  const ca = hexToRgb(colors[0]), cb = hexToRgb(colors[colors.length - 1]);
  const picked = [];
  let n = 0, tries = 0;
  while (n < nMain && tries < M * 600) {
    tries++;
    const x = (r() * W) | 0, y = (r() * H) | 0;
    const i = (y * W + x) * 4;
    if (px[i + 3] < 128) continue;
    if (imageColors && px[i] > 238 && px[i + 1] > 238 && px[i + 2] > 238) continue; // empty background / white fills
    pos.set([((x / W - 0.5) / norm) * size + offsetX, (((0.5 - y / H) / aspect) / norm) * size, ((r() - 0.5) * thick) / norm], n * 3);
    const f = x / W;
    const rgb = imageColors ? [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255] : [0, 1, 2].map((k) => (ca[k] + (cb[k] - ca[k]) * f) / 255);
    col.set(rgb, n * 3);
    if (picked.length < 200) picked.push(rgb);
    n++;
  }
  // The halo is the same loose cloud as around every molecule.
  const tint = hexToRgb(BOND_TINT).map((v) => v / 255);
  for (let k = nMain; k < M; k++) {
    const d = randomDir(r);
    const rad = 0.55 + 1.15 * Math.pow(r(), 0.7);
    pos.set([d[0] * rad, d[1] * rad * 0.9, d[2] * rad], k * 3);
    const pc = picked[(r() * picked.length) | 0] || tint;
    col.set(pc.map((v, j) => v * 0.7 + tint[j] * 0.3), k * 3);
  }
  return { pos, col };
}

// Spread M particles over a shape: fuzzy spheres for atoms, thin lines for bonds.
function sampleShape(name, M, seed) {
  if (IMAGE_SHAPES[name]) return sampleImageShape(IMAGE_SHAPES[name], M, seed);
  const r = rng(seed);
  const pos = new Float32Array(M * 3);
  const col = new Float32Array(M * 3);

  if (name === 'cloud') {
    const c = hexToRgb(CLOUD_TINT).map((v) => v / 255);
    for (let i = 0; i < M; i++) {
      const d = randomDir(r);
      const rad = 1.6 * Math.cbrt(r());
      pos.set([d[0] * rad, d[1] * rad, d[2] * rad], i * 3);
      col.set(c, i * 3);
    }
    return { pos, col };
  }

  const shape = SHAPES[name]();
  const items = [];
  for (const a of shape.atoms) {
    const el = ELEMENTS[a.e];
    items.push({ kind: 'atom', a, r: el.r, w: el.r * el.r * 4, c: hexToRgb(a.color || el.color) });
  }
  for (const [i, k] of shape.bonds) {
    const a = shape.atoms[i], b = shape.atoms[k];
    const len = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const ca = a.color || ELEMENTS[a.e].color, cb = b.color || ELEMENTS[b.e].color;
    items.push({ kind: 'bond', a, b, w: len * 0.09, c: hexToRgb(mixHex(mixHex(ca, cb, 0.5), BOND_TINT, 0.35)) });
  }
  const total = items.reduce((s, it) => s + it.w, 0);

  // Most particles build the molecule; the last HALO_FRACTION of indices float around it as a loose halo.
  // The halo uses the same indices in every shape, so the shader can treat it differently (e.g. cursor push).
  const nMain = haloStart(M);
  const haloColours = items.filter((it) => it.kind === 'atom').map((it) => it.c);
  for (let n = nMain; n < M; n++) {
    const d = randomDir(r);
    const rad = 0.55 + 1.15 * Math.pow(r(), 0.7);
    pos.set([d[0] * rad, d[1] * rad * 0.9, d[2] * rad], n * 3);
    const c = haloColours[(r() * haloColours.length) | 0];
    col.set(hexToRgb(mixHex('#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''), BOND_TINT, 0.3)).map((v) => v / 255), n * 3);
  }

  // Shuffle which molecule particle goes where so transitions criss-cross instead of sliding.
  const order = Array.from({ length: nMain }, (_, i) => i);
  for (let i = nMain - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [order[i], order[j]] = [order[j], order[i]]; }

  let item = 0, acc = items[0].w;
  for (let n = 0; n < nMain; n++) {
    const k = order[n] * 3;
    const u = ((n + 0.5) / nMain) * total;
    while (u > acc && item < items.length - 1) acc += items[++item].w;
    const it = items[item];
    let p;
    if (it.kind === 'atom') {
      const d = randomDir(r);
      const rad = it.r * (0.72 + 0.28 * Math.cbrt(r()));
      p = [it.a.x + d[0] * rad, it.a.y + d[1] * rad, it.a.z + d[2] * rad];
    } else {
      const f = r();
      const d = randomDir(r);
      const j = 0.012 * r();
      p = [
        it.a.x + (it.b.x - it.a.x) * f + d[0] * j,
        it.a.y + (it.b.y - it.a.y) * f + d[1] * j,
        it.a.z + (it.b.z - it.a.z) * f + d[2] * j,
      ];
    }
    pos.set(p, k);
    col.set(it.c.map((v) => v / 255), k);
  }
  return { pos, col };
}

const vertexShader = /* glsl */ `
  attribute vec3 aB;
  attribute vec3 aCA;
  attribute vec3 aCB;
  attribute vec4 aSeed;
  attribute float aHalo;    // 1 for loose halo particles, 0 for particles that build the molecule
  uniform float uMix;
  uniform float uTime;
  uniform float uDisperse;
  uniform float uPointScale;
  uniform float uWorld;
  uniform vec2 uMouse;      // cursor position on the z = 0 plane, world units
  uniform float uMouseStr;  // 0..1, fades in while the cursor moves
  uniform float uMouseR;    // radius of influence, world units
  uniform float uLoose;     // 0..1, treat every particle as loose
  uniform float uSpin;      // the steady turn of the page (radians)
  uniform float uSpinFrom;  // turn applied to a particle that has not left the current shape yet
  uniform float uSpinTo;    // turn applied to a particle that has arrived at the next shape (0 for a flat one: face-on)
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = aSeed.x;
    // Each particle starts its journey after its own delay, so particles stream one after another (no block).
    float t = clamp((uMix - d * 0.55) / 0.45, 0.0, 1.0);
    float e = t * t * (3.0 - 2.0 * t);
    float burst = sin(3.14159265 * t);

    vec3 p = mix(position, aB, e);
    vec3 dir = normalize(aSeed.yzw * 2.0 - 1.0 + 1e-4);
    // No swirl and no burst: every particle travels straight to its place, so a shape collapses into the next.

    // Turn each particle by its own angle, blending from the old shape's turn to the new one's as it travels, so a
    // flat shape is built face-on (never seen from behind) and no block ever rotates. The loose halo keeps turning.
    float rot = aHalo > 0.5 ? uSpin : mix(uSpinFrom, uSpinTo, e);
    float hc = cos(rot), hs = sin(rot);
    p.xz = vec2(hc * p.x - hs * p.z, hs * p.x + hc * p.z);

    // Gentle shimmer at rest, and an optional drift apart.
    float tt = uTime * 0.6;
    p += 0.008 * vec3(sin(tt * 1.3 + d * 40.0), cos(tt * 1.1 + d * 31.0), sin(tt * 0.9 + d * 17.0));
    p += dir * uDisperse * (0.4 + 1.6 * d);

    vColor = mix(aCA, aCB, e);

    // Particles near the cursor are pushed away from it, strongest at the centre.
    vec4 world = modelMatrix * vec4(p, 1.0);
    vec2 dm = world.xy - uMouse;
    float dist = length(dm);
    // Only loose particles react: the halo, particles in flight between molecules, and drifting ones.
    float loose = max(max(aHalo, uLoose), max(burst, uDisperse));
    float push = loose * uMouseStr * pow(clamp(1.0 - dist / uMouseR, 0.0, 1.0), 2.0);
    world.xy += (dm / max(dist, 1e-4)) * push * uMouseR * (0.55 + 0.5 * d);
    world.z += push * 0.15 * (d - 0.5);

    vec4 mv = viewMatrix * world;
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uWorld * (0.7 + 0.8 * aSeed.y) * uPointScale / -mv.z;
    vAlpha = (1.0 - 0.1 * burst) * (1.0 - 0.4 * uDisperse);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    if (r > 0.5) discard;
    float a = smoothstep(0.5, 0.32, r) * vAlpha * uOpacity;
    gl_FragColor = vec4(vColor, a);
  }
`;

export class ParticleMolecule {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {string[]} shapeNames  e.g. ['cloud', 'vanillin', 'dna']; 'cloud' is a loose particle field
   */
  constructor(canvas, shapeNames, { count, flat = [] } = {}) {
    this.canvas = canvas;
    // Stage numbers of flat shapes (a word, a logo): they swing to face the front as they form, then keep turning.
    this.flat = flat;
    this.small = window.innerWidth < 700; // phones: quicker morphs and moves
    this.spinV = 0.18;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const M = count || (window.innerWidth < 700 ? 3500 : 7000);

    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance' });
    } catch (err) {
      canvas.style.display = 'none';
      this.dead = true;
      return;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camera.position.set(0, 0, 6);

    this.data = shapeNames.map((n, i) => sampleShape(n, M, 1000 + i * 7919));

    const geo = new THREE.BufferGeometry();
    const make = (arr) => new THREE.BufferAttribute(new Float32Array(arr), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', make(this.data[0].pos));
    geo.setAttribute('aB', make(this.data[Math.min(1, this.data.length - 1)].pos));
    geo.setAttribute('aCA', make(this.data[0].col));
    geo.setAttribute('aCB', make(this.data[Math.min(1, this.data.length - 1)].col));
    const seeds = new Float32Array(M * 4);
    const r = rng(42);
    for (let i = 0; i < seeds.length; i++) seeds[i] = r();
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    const halo = new Float32Array(M);
    halo.fill(1, haloStart(M));
    geo.setAttribute('aHalo', new THREE.BufferAttribute(halo, 1));
    this.geo = geo;
    this.loadedPair = 0;

    this.uniforms = {
      uMix: { value: 0 },
      uTime: { value: 0 },
      uDisperse: { value: 0 },
      uPointScale: { value: 1 },
      uWorld: { value: 0.012 },
      uOpacity: { value: 0 },
      uMouse: { value: new THREE.Vector2(99, 99) },
      uMouseStr: { value: 0 },
      uMouseR: { value: 0.4 },
      uLoose: { value: 0 },
      uSpin: { value: 0 },
      uSpinFrom: { value: 0 },
      uSpinTo: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: this.uniforms,
      transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.group = new THREE.Group();
    this.group.add(this.points);
    this.scene.add(this.group);

    this.stage = 0;
    this.target = 0;
    this.disperse = { cur: 0, target: 0 };
    this.molDim = { cur: 1, target: 1 }; // dims only the molecule, not the drawings
    this.layout = { cur: { scale: 1, x: 0, y: 0, opacity: 0 }, target: { scale: 1, x: 0, y: 0, opacity: 1 } };
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    // Cursor repulsion: smoothed position (NDC), strength, and when the cursor last moved.
    this.mouse = { x: 9, y: 9, tx: 9, ty: 9, str: 0, active: false, last: 0 };
    this.spin = 0.6;

    const onMove = (e) => {
      this.pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
      const rect = canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      if (!this.mouse.active) { this.mouse.x = nx; this.mouse.y = ny; } // no sweep in from far away
      this.mouse.tx = nx;
      this.mouse.ty = ny;
      this.mouse.active = true;
      this.mouse.last = performance.now();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onMove, { passive: true });
    const off = () => (this.mouse.active = false);
    const offTouch = (e) => { if (e.pointerType !== 'mouse') off(); };
    window.addEventListener('pointerup', offTouch, { passive: true });
    window.addEventListener('pointercancel', offTouch, { passive: true });
    document.documentElement.addEventListener('pointerleave', off);
    window.addEventListener('blur', off);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();

    this.clock = new THREE.Clock();
    this.tick = this.tick.bind(this);
    requestAnimationFrame(this.tick);
  }

  /** Stop drawing (e.g. while the canvas is off screen). */
  setPaused(p) { this.paused = p; }

  setStage(s) {
    if (this.dead) return;
    this.target = Math.max(0, Math.min(this.data.length - 1, s));
    if (this.reduced) this.stage = this.target;
  }

  /**
   * scale: 1 = default size; x, y: fraction of the half-viewport; opacity 0..1.
   * snap: jump straight to the new size and position (opacity still fades in).
   */
  setLayout(l, snap = false) {
    if (this.dead) return;
    Object.assign(this.layout.target, l);
    if (snap) for (const k of ['scale', 'x', 'y']) this.layout.cur[k] = this.layout.target[k];
  }

  /** 0..1: let every particle (not just the halo) be pushed by the cursor. */
  setLoose(v) {
    if (this.dead) return;
    this.uniforms.uLoose.value = v;
  }

  /**
   * How much the given elements are covering the molecule on screen right now (0..1).
   * Uses the molecule's target position and size, so it doesn't lag behind the smoothing.
   */
  coverage(els) {
    if (this.dead) return 0;
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
    const L = this.layout.target;
    const cx = (0.5 + L.x / 2) * W, cy = (0.5 - L.y / 2) * H;
    const r = 0.36 * Math.min(W, H) * L.scale * 1.15;
    let best = 0;
    for (const el of els) {
      const b = el.getBoundingClientRect();
      const ox = Math.min(b.right, cx + r) - Math.max(b.left, cx - r);
      const oy = Math.min(b.bottom, cy + r) - Math.max(b.top, cy - r);
      if (ox <= 0 || oy <= 0) continue;
      best = Math.max(best, Math.min(1, oy / Math.min(b.height, r)));
    }
    return best;
  }

  /** 0..1 multiplier on the molecule only (layout opacity fades the whole scene, drawings included). */
  setMoleculeDim(v) {
    if (this.dead) return;
    this.molDim.target = v;
  }

  setDisperse(d) {
    if (this.dead) return;
    this.disperse.target = d;
  }

  /** Where a point of the current shape (shape coordinates, z = 0) is on the canvas, in CSS pixels. */
  screenOf(lx, ly) {
    const v = new THREE.Vector3(lx, ly, 0);
    this.group.updateMatrixWorld(true);
    this.points.localToWorld(v);
    v.project(this.camera);
    return { x: ((v.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - v.y) / 2) * this.canvas.clientHeight };
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    this.uniforms.uPointScale.value = (h * this.renderer.getPixelRatio()) / (2 * Math.tan(halfFov));
    this.visH = 2 * this.camera.position.z * Math.tan(halfFov);
    this.visW = this.visH * this.camera.aspect;
  }

  tick() {
    requestAnimationFrame(this.tick);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const k = (rate) => 1 - Math.pow(1 - rate, dt * 60); // frame-rate independent easing

    // Morph progress
    // The morph follows a critically damped spring: it eases in, glides and eases out, with no sudden start,
    // so one shape becomes the next smoothly (a little quicker on phones).
    if (!this.reduced) {
      const w = this.small ? 2.4 : 1.7;
      this.stageV = this.stageV || 0;
      for (let left = dt; left > 1e-6;) {
        const h = Math.min(left, 1 / 120);
        this.stageV += ((this.target - this.stage) * w * w - 2 * w * this.stageV) * h;
        this.stage += this.stageV * h;
        left -= h;
      }
    }
    const last = this.data.length - 1;
    const a = last === 0 ? 0 : Math.min(Math.floor(this.stage), last - 1);
    const mix = last === 0 ? 0 : Math.max(0, Math.min(1, (this.stage - a - 0.1) / 0.8));
    if (a !== this.loadedPair) this.loadPair(a);
    this.uniforms.uMix.value = mix;

    // Layout: size, position, opacity
    const L = this.layout, kk = k(this.small ? 0.11 : 0.06);
    for (const key of ['scale', 'x', 'y', 'opacity']) L.cur[key] += (L.target[key] - L.cur[key]) * kk;
    const base = 0.36 * Math.min(this.visH, this.visW);
    const s = base * L.cur.scale;
    this.group.scale.setScalar(s);
    this.group.position.set((L.cur.x * this.visW) / 2, (L.cur.y * this.visH) / 2, 0);
    this.molDim.cur += (this.molDim.target - this.molDim.cur) * kk;
    this.sceneOpacity = L.cur.opacity; // shared by every drawing, so everything fades as one background
    this.uniforms.uOpacity.value = L.cur.opacity * this.molDim.cur;
    this.uniforms.uWorld.value = 0.013 * s;

    // Cursor: follow smoothly; fade the push out when the cursor rests or leaves.
    const M_ = this.mouse;
    if (M_.active && performance.now() - M_.last > 2500) M_.active = false;
    M_.x += (M_.tx - M_.x) * k(0.18);
    M_.y += (M_.ty - M_.y) * k(0.18);
    M_.str += ((M_.active && !this.reduced ? 1 : 0) - M_.str) * k(0.06);
    this.uniforms.uMouse.value.set((M_.x * this.visW) / 2, (M_.y * this.visH) / 2);
    this.uniforms.uMouseStr.value = M_.str;
    this.uniforms.uMouseR.value = 0.13 * this.visH;

    this.disperse.cur += (this.disperse.target - this.disperse.cur) * k(0.05);
    this.uniforms.uDisperse.value = this.disperse.cur;

    // Rotation: slow spin plus a little parallax from the pointer
    // One steady rotation that never resets, applied per particle in the shader. A flat shape (a logo, the nose) is
    // built face-on: its particles are turned back to the front as they arrive, and turn again as they leave it.
    if (!this.reduced) this.spin += dt * 0.18;
    this.uniforms.uSpin.value = this.spin;
    this.uniforms.uSpinFrom.value = this.flat.includes(a) ? 0 : this.spin;
    this.uniforms.uSpinTo.value = this.flat.includes(a + 1) ? 0 : this.spin;
    let near = 0;
    for (const i of this.flat) near = Math.max(near, 1 - Math.min(1, Math.abs(this.stage - i) / 0.5));
    const sm = near * near * (3 - 2 * near);
    this.pointer.x += (this.pointer.tx - this.pointer.x) * k(0.05);
    this.pointer.y += (this.pointer.ty - this.pointer.y) * k(0.05);
    const live = 1 - 0.85 * sm;
    this.points.rotation.set(this.pointer.y * 0.25 * live, this.pointer.x * 0.4 * live, 0);

    this.uniforms.uTime.value += dt;
    for (const w of this.extras || []) w.update(dt, k);
    // Skip drawing while the scene is switched off or invisible (saves work on the long page).
    if (this.paused || (L.cur.opacity < 0.004 && !(this.extras || []).length)) return;
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Add a flat particle drawing (a word now; an image or SVG logo later) to the same scene.
   * It assembles from loose particles when shown and scatters when hidden.
   * @param {(ctx: CanvasRenderingContext2D, w: number, h: number) => void} draw  paints the shape in black
   */
  addDrawing(draw, opts = {}) {
    if (this.dead) return { show() {}, setLayout() {} };
    const d = new ParticleDrawing(this, draw, opts);
    (this.extras ||= []).push(d);
    return d;
  }

  /** A particle mouse, seen from above, that follows a bright point around. */
  addCritter(opts = {}) {
    if (this.dead) return { show() {} };
    const c = new ParticleCritter(this, opts);
    (this.extras ||= []).push(c);
    return c;
  }

  loadPair(a) {
    const g = this.geo, A = this.data[a], B = this.data[a + 1] || A;
    g.attributes.position.array.set(A.pos);
    g.attributes.aCA.array.set(A.col);
    g.attributes.aB.array.set(B.pos);
    g.attributes.aCB.array.set(B.col);
    for (const n of ['position', 'aCA', 'aB', 'aCB']) g.attributes[n].needsUpdate = true;
    this.loadedPair = a;
  }
}

// ---- Flat particle drawings (e.g. a wordmark) ---------------------------------

const drawingVertex = /* glsl */ `
  attribute vec3 aScatter;
  attribute vec3 aColor;
  attribute vec4 aSeed;
  uniform float uForm;
  uniform float uTime;
  uniform float uPointScale;
  uniform float uWorld;
  uniform vec2 uMouse;
  uniform float uMouseStr;
  uniform float uMouseR;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = aSeed.x;
    float t = clamp((uForm - d * 0.35) / 0.65, 0.0, 1.0);
    float e = t * t * (3.0 - 2.0 * t);
    vec3 p = mix(aScatter, position, e);
    p += (1.0 - e * 0.85) * 0.012 * vec3(sin(uTime * 0.9 + d * 30.0), cos(uTime * 0.7 + d * 21.0), sin(uTime * 0.5 + d * 13.0));

    vec4 world = modelMatrix * vec4(p, 1.0);
    vec2 dm = world.xy - uMouse;
    float dist = length(dm);
    // Like the molecules: a formed drawing holds its shape; only particles still in flight react.
    float push = (1.0 - e) * uMouseStr * pow(clamp(1.0 - dist / uMouseR, 0.0, 1.0), 2.0);
    world.xy += (dm / max(dist, 1e-4)) * push * uMouseR * (0.5 + 0.5 * d);

    vec4 mv = viewMatrix * world;
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uWorld * (0.7 + 0.7 * aSeed.y) * uPointScale / -mv.z;
    vColor = aColor;
    vAlpha = mix(0.0, 1.0, e);
  }
`;

const drawingFragment = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    if (r > 0.5) discard;
    gl_FragColor = vec4(vColor, smoothstep(0.5, 0.32, r) * vAlpha * uOpacity);
  }
`;

class ParticleDrawing {
  /**
   * opts.points: optional (count, rng) => { pos, col } to supply 3D points instead of sampling a 2D drawing.
   * opts.manual: the caller positions this.points itself (e.g. inside a moving group).
   * opts.pointSize: particle size in world units.
   */
  constructor(host, draw, {
    count = window.innerWidth < 700 ? 1600 : 3200, colors = ['#830051', '#f0ab00'], aspect = 5, opacity = 0.7,
    points = null, manual = false, parent = null, pointSize = 0.009, scatter = 1,
    imageColors = false, ownOpacity = false, spin = false, thick = 0.01,
  } = {}) {
    this.ownOpacity = ownOpacity;
    this.spin = spin; // turn slowly around the vertical axis, like the molecules
    this.phase = 0.9;
    this.host = host;
    this.manual = manual;
    this.pointSize = pointSize;
    this.baseOpacity = opacity;
    this.form = { cur: 0, target: 0 };
    this.layout = { x: 0, y: 0, width: 0.4 };
    this.aspect = aspect;
    this.time = 0;
    const r = rng(7 + count);

    let pos, col, placed;
    if (points) {
      ({ pos, col } = points(count, r));
      placed = pos.length / 3;
    } else {
      // Paint the shape offscreen, then place particles on its painted pixels.
      const W = 1000, H = Math.round(W / aspect);
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#000';
      ctx.strokeStyle = '#000';
      draw(ctx, W, H);
      const px = ctx.getImageData(0, 0, W, H).data;
      pos = new Float32Array(count * 3);
      col = new Float32Array(count * 3);
      const ca = hexToRgb(colors[0]), cb = hexToRgb(colors[colors.length - 1]);
      placed = 0;
      let tries = 0;
      while (placed < count && tries < count * 400) {
        tries++;
        const x = (r() * W) | 0, y = (r() * H) | 0;
        const o = (y * W + x) * 4;
        if (px[o + 3] < 128) continue;
        // an image keeps its own colours; its white background and white fills are left empty
        if (imageColors && px[o] > 238 && px[o + 1] > 238 && px[o + 2] > 238) continue;
        pos.set([x / W - 0.5, (0.5 - y / H) / aspect, (r() - 0.5) * thick], placed * 3);
        const f = x / W;
        if (imageColors) col.set([px[o] / 255, px[o + 1] / 255, px[o + 2] / 255], placed * 3);
        else col.set([0, 1, 2].map((i) => (ca[i] + (cb[i] - ca[i]) * f) / 255), placed * 3);
        placed++;
      }
    }
    const scat = new Float32Array(placed * 3);
    for (let i = 0; i < placed; i++) {
      scat.set([
        pos[i * 3] * (1 + 0.8 * scatter) + (r() - 0.5) * 0.6 * scatter,
        pos[i * 3 + 1] * (1 + 2 * scatter) + (r() - 0.5) * 0.5 * scatter,
        (r() - 0.5) * 0.6 * scatter,
      ], i * 3);
    }
    const seeds = new Float32Array(placed * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = r();

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, placed * 3), 3));
    geo.setAttribute('aScatter', new THREE.BufferAttribute(scat, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col.subarray(0, placed * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));

    const hu = host.uniforms;
    this.uniforms = {
      uForm: { value: 0 }, uOpacity: { value: opacity }, uWorld: { value: pointSize },
      uTime: hu.uTime, uPointScale: hu.uPointScale, uMouse: hu.uMouse, uMouseStr: hu.uMouseStr, uMouseR: hu.uMouseR,
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: drawingVertex, fragmentShader: drawingFragment, uniforms: this.uniforms,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    (parent || host.scene).add(this.points);
  }

  show(on) { this.form.target = on ? 1 : 0; }

  /** x, y: fraction of the half-viewport; width: fraction of the viewport width; maxPx: optional cap on width in CSS pixels */
  setLayout(l) { Object.assign(this.layout, l); }

  update(dt, k) {
    const h = this.host;
    this.time += dt;
    this.form.cur += (this.form.target - this.form.cur) * k(h.reduced ? 1 : 0.025);
    this.uniforms.uForm.value = this.form.cur;
    this.points.visible = this.form.cur > 0.002;
    this.uniforms.uWorld.value = this.pointSize;
    this.uniforms.uOpacity.value = this.baseOpacity * (this.ownOpacity ? 1 : (h.sceneOpacity ?? 1));
    if (this.manual) return;

    // Keep the whole drawing inside the visible window: below the nav bar, away from every edge,
    // with room for its bob. Sizes are worked out in screen pixels, then converted to world units.
    const pxH = this.host.canvas.clientHeight || 1;
    const px = h.visH / pxH;                        // world units per CSS pixel
    const navPx = 64, edgePx = 24;
    const bobAmp = h.reduced ? 0 : 0.015;
    const safe = {
      left: -h.visW / 2 + edgePx * px, right: h.visW / 2 - edgePx * px,
      top: h.visH / 2 - (navPx + edgePx) * px, bottom: -h.visH / 2 + edgePx * px,
    };
    // The box is width w and height w / aspect; shrink it if it can't fit.
    let w = Math.min(this.layout.width * h.visW, (this.layout.maxPx || Infinity) * px);
    w = Math.min(w, safe.right - safe.left, (safe.top - safe.bottom - 2 * bobAmp) * this.aspect);
    const hh = w / this.aspect;
    const clampTo = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
    const cx = clampTo((this.layout.x * h.visW) / 2, safe.left + w / 2, safe.right - w / 2);
    const cy = clampTo((this.layout.y * h.visH) / 2, safe.bottom + hh / 2 + bobAmp, safe.top - hh / 2 - bobAmp);
    this.points.scale.setScalar(w);
    // Gentle float: slow, small bob and sway.
    const bob = h.reduced ? 0 : Math.sin(this.time * 0.4) * bobAmp;
    this.points.position.set(cx, cy + bob, 0);
    if (this.spin && !h.reduced) this.points.rotation.set(-0.12, this.phase + this.time * 0.18, 0);
    else this.points.rotation.set(h.reduced ? 0 : Math.sin(this.time * 0.3) * 0.03, h.reduced ? 0 : Math.sin(this.time * 0.23) * 0.06, 0);
  }
}

// ---- A particle mouse, seen from above, chasing a bright point ----------------

/** Top view of a mouse facing right (+x), painted for sampling. Canvas is 1000 x 500. */
function drawMouseTop(ctx) {
  const e = (x, y, rx, ry) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); };
  e(450, 250, 200, 108); // body
  e(668, 250, 96, 80);   // head
  e(758, 250, 52, 38);   // snout
  e(636, 166, 46, 42);   // ears
  e(636, 334, 46, 42);
  // tail: a thin curve trailing behind
  ctx.lineWidth = 15;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(262, 250);
  ctx.bezierCurveTo(160, 252, 120, 160, 24, 196);
  ctx.stroke();
  // eyes: small holes
  ctx.globalCompositeOperation = 'destination-out';
  e(712, 220, 10, 10);
  e(712, 280, 10, 10);
  ctx.globalCompositeOperation = 'source-over';
}

/** A small, dense, bright point: a tight ball of particles, white at the core. */
function brightPoint(colors) {
  return (count, r) => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const ca = hexToRgb(colors[0]).map((v) => v / 255), cb = hexToRgb(colors[1]).map((v) => v / 255);
    for (let i = 0; i < count; i++) {
      const d = randomDir(r);
      const rad = Math.pow(r(), 1.6); // denser towards the centre
      pos.set([d[0] * rad, d[1] * rad, d[2] * rad], i * 3);
      col.set([0, 1, 2].map((k) => cb[k] + (ca[k] - cb[k]) * rad), i * 3);
    }
    return { pos, col };
  };
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

class ParticleCritter {
  constructor(host, { mouseColors = ['#5e4a56', '#9c8792'], pointColors = ['#e8577e', '#fff4f7'], roam = false } = {}) {
    this.host = host;
    this.roam = roam;
    this.ax = 0.8; this.ay = 0.7;
    this.time = 0;
    this.started = false;
    this.mouseGroup = new THREE.Group();
    this.pointGroup = new THREE.Group();
    host.scene.add(this.mouseGroup, this.pointGroup);
    const small = window.innerWidth < 700;
    this.mouse = new ParticleDrawing(host, drawMouseTop, {
      count: small ? 1000 : 1700, colors: mouseColors, aspect: 2, opacity: 0.95,
      manual: true, parent: this.mouseGroup, pointSize: 0.0075, scatter: 0.5,
    });
    this.point = new ParticleDrawing(host, null, {
      count: small ? 140 : 220, opacity: 1, points: brightPoint(pointColors),
      manual: true, parent: this.pointGroup, pointSize: 0.008, scatter: 3,
    });
  }

  show(on) { this.mouse.show(on); this.point.show(on); }

  /** Confine the roaming to a rectangle given in CSS pixels ({left, top, right, bottom}); null = whole window. */
  setArea(rect) { this.area = rect; }

  /**
   * One step of the chase, in units of the molecule radius R, relative to the scene centre.
   * Both the point and the mouse move only forward and steer by smoothly changing their turn rate.
   * The point wanders, keeps inside its area and flees when the mouse gets close; the mouse chases it.
   */
  step(dt, k) {
    const P = this.pt, M = this.ms;
    const tm = this.time;

    // --- the point ---
    let want = 0.55 * Math.sin(tm * 0.37 + 0.4) + 0.35 * Math.sin(tm * 0.83 + 2.2); // gentle wander
    const e = Math.hypot(P.x / this.ax, P.y / this.ay); // 1 = edge of its area
    if (e > 0.55) want += wrapAngle(Math.atan2(-P.y, -P.x) - P.h) * 2.4 * Math.min(1, (e - 0.55) / 0.35);
    const dx = P.x - M.x, dy = P.y - M.y, d = Math.hypot(dx, dy);
    const flee = Math.max(0, 1 - d / 0.32);
    if (flee > 0) want += wrapAngle(Math.atan2(dy, dx) - P.h) * 1.4 * flee;
    want = Math.max(-1.5, Math.min(1.5, want));
    P.turn += (want - P.turn) * k(0.06);
    P.h += P.turn * dt;
    const pWant = 0.36 * (1 + 0.7 * flee) * (0.85 + 0.15 * Math.sin(tm * 0.6));
    P.speed += (pWant - P.speed) * k(0.05);
    P.x += Math.cos(P.h) * P.speed * dt;
    P.y += Math.sin(P.h) * P.speed * dt;

    // --- the mouse ---
    const follow = 0.34; // the gap it likes to keep
    const tx = P.x - M.x, ty = P.y - M.y, dist = Math.hypot(tx, ty);
    const wander = 0.22 * Math.sin(tm * 1.3) + 0.14 * Math.sin(tm * 0.47 + 1.7);
    const err = wrapAngle(Math.atan2(ty, tx) + wander - M.h);
    const mWantTurn = Math.max(-2.6, Math.min(2.6, err * 2.4));
    M.turn += (mWantTurn - M.turn) * k(0.1);
    M.h += M.turn * dt;
    // Match the point's pace, catch up when behind, ease right off when close, slow in sharp turns.
    const gap = Math.max(0.1, Math.min(2, (dist / follow) ** 1.5));
    const mWant = Math.max(0.03, P.speed * gap * (0.45 + 0.55 * Math.max(0, Math.cos(err))));
    M.speed += (mWant - M.speed) * k(0.06);
    M.x += Math.cos(M.h) * M.speed * dt;
    M.y += Math.sin(M.h) * M.speed * dt;
  }

  update(dt, k) {
    const h = this.host;
    this.mouse.update(dt, k);
    this.point.update(dt, k);
    if (!this.mouse.points.visible) { this.started = false; return; }
    // Scale of the scene: the molecule radius, but on narrow portrait screens (phones) use the screen
    // width instead, so the mouse stays a readable size and has room to run.
    // In roam mode the mouse runs over the whole window (centred on the screen), not around the molecule.
    let R, c, size;
    if (this.roam && this.area) {
      // world units per CSS pixel; the area's centre and half-height set the scale of the chase
      const cw = h.canvas.clientWidth || 1, ch = h.canvas.clientHeight || 1;
      const a = this.area, aw = a.right - a.left, ah = a.bottom - a.top;
      R = (ah / ch) * h.visH / 2;
      c = { x: (((a.left + a.right) / 2) / cw - 0.5) * h.visW, y: (0.5 - ((a.top + a.bottom) / 2) / ch) * h.visH };
      size = Math.min(h.visH * 0.1, (aw / cw) * h.visW * 0.28);
      this.ax = 0.8 * aw / ah;
      this.ay = 0.8;
    } else if (this.roam) {
      R = h.visH / 2;
      c = { x: 0, y: 0 };
      size = Math.min(h.visH * 0.1, h.visW * 0.2);
      this.ax = 0.86 * h.visW / h.visH;
      this.ay = 0.8;
    } else {
      const portrait = h.visW / h.visH < 0.8;
      R = portrait ? Math.max(h.group.scale.x, h.visW * 0.36) : h.group.scale.x;
      c = h.group.position;
      size = R * 0.42;
      this.ax = 0.8; this.ay = 0.7;
    }

    if (!this.started) {
      // Start the point heading across its area, with the mouse a little behind it, facing it.
      const a = Math.random() * Math.PI * 2;
      this.pt = { x: Math.cos(a) * 0.3 * this.ax / 0.8, y: Math.sin(a) * 0.25, h: a + Math.PI * 0.6, turn: 0, speed: 0.36 };
      this.ms = {
        x: this.pt.x - Math.cos(this.pt.h) * 0.45, y: this.pt.y - Math.sin(this.pt.h) * 0.45,
        h: this.pt.h, turn: 0, speed: 0.36,
      };
      this.started = true;
    }
    this.time += dt;
    if (!h.reduced) {
      // Fixed small sub-steps keep the motion identical at any frame rate.
      let left = dt;
      while (left > 1e-6) { const s = Math.min(left, 1 / 120); this.step(s, (rate) => 1 - Math.pow(1 - rate, s * 60)); left -= s; }
    }

    const P = this.pt, M = this.ms;
    const mw = size;
    // Lean slightly into turns, plus a faint gait wobble that grows with speed.
    const gait = h.reduced ? 0 : Math.sin(this.time * 10) * 0.035 * Math.min(1, M.speed / 0.6);
    const lean = -M.turn * 0.06;
    this.mouseGroup.position.set(c.x + M.x * R, c.y + M.y * R, 0.25);
    this.mouseGroup.scale.setScalar(mw);
    this.mouseGroup.rotation.set(0, 0, M.h + lean + gait);

    // The point glows softly.
    const pr = (this.roam ? size * 0.1 : R * 0.045) * (1 + (h.reduced ? 0 : 0.12 * Math.sin(this.time * 2.4)));
    this.pointGroup.position.set(c.x + P.x * R, c.y + P.y * R, 0.25);
    this.pointGroup.scale.setScalar(pr);
  }
}

/** Draw a word, for use with addDrawing. */
export function textDrawing(text, weight = 500) {
  return (ctx, W, H) => {
    let size = H * 0.8;
    ctx.font = `${weight} ${size}px "Inter Tight", system-ui, sans-serif`;
    const m = ctx.measureText(text).width;
    if (m > W * 0.96) { size *= (W * 0.96) / m; ctx.font = `${weight} ${size}px "Inter Tight", system-ui, sans-serif`; }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W / 2, H / 2);
  };
}
