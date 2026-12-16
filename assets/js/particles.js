// Molecules drawn as thousands of particles (Three.js points).
// Between shapes, particles burst outwards, swirl, then settle into the next molecule.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';
import { SHAPES, ELEMENTS, hexToRgb, mixHex } from './shapes.js';

const BOND_TINT = '#d8bfc8';
const CLOUD_TINT = '#dcc3cb';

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

// Spread M particles over a shape: fuzzy spheres for atoms, thin lines for bonds.
function sampleShape(name, M, seed) {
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
    items.push({ kind: 'bond', a, b, w: len * 0.07, c: hexToRgb(mixHex(mixHex(ca, cb, 0.5), BOND_TINT, 0.55)) });
  }
  const total = items.reduce((s, it) => s + it.w, 0);

  // Shuffle which particle goes where so transitions criss-cross instead of sliding.
  const order = Array.from({ length: M }, (_, i) => i);
  for (let i = M - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [order[i], order[j]] = [order[j], order[i]]; }

  let item = 0, acc = items[0].w;
  for (let n = 0; n < M; n++) {
    const u = ((n + 0.5) / M) * total;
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
    const k = order[n] * 3;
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
  uniform float uMix;
  uniform float uTime;
  uniform float uDisperse;
  uniform float uPointScale;
  uniform float uWorld;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = aSeed.x;
    // Each particle starts its journey with a small delay, so the molecule dissolves gradually.
    float t = clamp((uMix - d * 0.4) / 0.6, 0.0, 1.0);
    float e = t * t * (3.0 - 2.0 * t);
    float burst = sin(3.14159265 * t);

    vec3 p = mix(position, aB, e);
    vec3 dir = normalize(aSeed.yzw * 2.0 - 1.0 + 1e-4);
    p += dir * burst * (0.25 + 0.6 * d);

    // Swirl around the vertical axis while in flight.
    float ang = burst * (1.2 + 2.4 * d);
    float c = cos(ang), s = sin(ang);
    p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);

    // Gentle shimmer at rest, and an optional drift apart.
    float tt = uTime * 0.6;
    p += 0.008 * vec3(sin(tt * 1.3 + d * 40.0), cos(tt * 1.1 + d * 31.0), sin(tt * 0.9 + d * 17.0));
    p += dir * uDisperse * (0.4 + 1.6 * d);

    vColor = mix(aCA, aCB, e);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uWorld * (0.6 + 0.8 * aSeed.y) * uPointScale / -mv.z;
    vAlpha = (1.0 - 0.4 * burst) * (1.0 - 0.55 * uDisperse);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    if (r > 0.5) discard;
    float a = smoothstep(0.5, 0.15, r) * vAlpha * uOpacity;
    gl_FragColor = vec4(vColor, a);
  }
`;

export class ParticleMolecule {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {string[]} shapeNames  e.g. ['cloud', 'vanillin', 'dna']; 'cloud' is a loose particle field
   */
  constructor(canvas, shapeNames, { count } = {}) {
    this.canvas = canvas;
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
    this.geo = geo;
    this.loadedPair = 0;

    this.uniforms = {
      uMix: { value: 0 },
      uTime: { value: 0 },
      uDisperse: { value: 0 },
      uPointScale: { value: 1 },
      uWorld: { value: 0.012 },
      uOpacity: { value: 0 },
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
    this.layout = { cur: { scale: 1, x: 0, y: 0, opacity: 0 }, target: { scale: 1, x: 0, y: 0, opacity: 1 } };
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    this.spin = 0.6;

    window.addEventListener('pointermove', (e) => {
      this.pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
    }, { passive: true });
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();

    this.clock = new THREE.Clock();
    this.tick = this.tick.bind(this);
    requestAnimationFrame(this.tick);
  }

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

  setDisperse(d) {
    if (this.dead) return;
    this.disperse.target = d;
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
    if (!this.reduced) this.stage += (this.target - this.stage) * k(0.045);
    const last = this.data.length - 1;
    const a = last === 0 ? 0 : Math.min(Math.floor(this.stage), last - 1);
    const mix = last === 0 ? 0 : Math.max(0, Math.min(1, (this.stage - a - 0.1) / 0.8));
    if (a !== this.loadedPair) this.loadPair(a);
    this.uniforms.uMix.value = mix;

    // Layout: size, position, opacity
    const L = this.layout, kk = k(0.06);
    for (const key of ['scale', 'x', 'y', 'opacity']) L.cur[key] += (L.target[key] - L.cur[key]) * kk;
    const base = 0.36 * Math.min(this.visH, this.visW);
    const s = base * L.cur.scale;
    this.group.scale.setScalar(s);
    this.group.position.set((L.cur.x * this.visW) / 2, (L.cur.y * this.visH) / 2, 0);
    this.uniforms.uOpacity.value = L.cur.opacity;
    this.uniforms.uWorld.value = 0.011 * s;

    this.disperse.cur += (this.disperse.target - this.disperse.cur) * k(0.05);
    this.uniforms.uDisperse.value = this.disperse.cur;

    // Rotation: slow spin plus a little parallax from the pointer
    if (!this.reduced) this.spin += dt * 0.18;
    this.pointer.x += (this.pointer.tx - this.pointer.x) * k(0.05);
    this.pointer.y += (this.pointer.ty - this.pointer.y) * k(0.05);
    this.points.rotation.set(-0.15 + this.pointer.y * 0.25, this.spin + this.pointer.x * 0.4, 0);

    this.uniforms.uTime.value += dt;
    this.renderer.render(this.scene, this.camera);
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
