// The KTH chapter is about smell (the D2Smell project): the background becomes a nose, and odorant particles
// drift through the whole section and are breathed in. This file has the nose shape and the air simulation.

// Where the nostril is in the picture (pixels of the 350 × 350 source, before mirroring), and where to breathe in.
const NOSTRIL = { x: 135, y: 172 };

/** Load the nose picture and describe it as a particle shape: skin and lips only, mirrored so it faces the text. */
export async function loadNose(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.translate(w, 0); g.scale(-1, 1); // face left
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h);
  const p = d.data;
  const fade = 26; // the picture is cut off at the left, top and bottom: dissolve those edges instead of a hard line
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = p[i], gr = p[i + 1];
      const skin = r > gr + 14; // the yellow background and the green wisps have green >= red
      const edge = Math.min(w - 1 - x, y, h - 1 - y) / fade; // mirrored: the cut edge is now on the right
      if (!skin || Math.random() > Math.min(1, Math.pow(Math.max(edge, 0), 1.3))) p[i + 3] = 0;
    }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.putImageData(d, 0, 0);
  const norm = Math.hypot(0.5, 0.5);
  const offsetX = 0.28; // shift the nose to the right of the shared position (in shape units)
  return {
    shape: { draw: (ctx, W, H) => { ctx.imageSmoothingEnabled = true; ctx.drawImage(c, 0, 0, W, H); }, aspect: w / h, imageColors: true, thick: 0.1, offsetX },
    // nostril position in the shape's own coordinates (what ParticleMolecule.screenOf expects)
    nostril: { x: ((w - NOSTRIL.x) / w - 0.5) / norm + offsetX, y: (0.5 - NOSTRIL.y / h) / norm },
  };
}

function randn() { // Gaussian noise (Box-Muller)
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
}

/**
 * Odorant particles carried to the nose along shared streamlines, like the wisps in the picture.
 *  - lanes: a handful of curved paths sweep in from the left half of the section and converge on the nostril
 *  - along a lane a particle is carried at a speed that grows towards the nose (a sink flow, ~1/r) and surges
 *    with each sniff; it has slow air currents and thermal jostling on top, so streams stay soft and alive
 *  - the stream narrows as it nears the nose; a particle that arrives is breathed in (fades) and a new one
 *    fades in at the far end of a lane
 */
export class SmellAir {
  constructor(canvas, { count = 150, lanes = 9, colors = ['#c8416f', '#7a64e0', '#e06a8c'] } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.colors = colors;
    this.lanes = Array.from({ length: lanes }, (_, i) => ({ phi: (-0.95 + (1.9 * i) / (lanes - 1)) , bend: i % 2 ? 1 : -1, P: [[0, 0], [0, 0], [0, 0], [0, 0]], len: 800 }));
    this.t = 0; this.vis = 0; this.want = 0; this.drawn = false;
    this.target = { x: -1, y: -1, s: 300 };
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.size();
    this.parts = Array.from({ length: count }, () => this.spawn(Math.random()));
    this.frame = this.frame.bind(this);
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = this.canvas.clientWidth; this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * dpr); this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  spawn(u = 0) {
    return {
      lane: (Math.random() * this.lanes.length) | 0, u, o: (Math.random() - 0.5) * 30, sp: 0.75 + Math.random() * 0.5,
      r: 1.1 + Math.random() * 1.9, c: this.colors[(Math.random() * this.colors.length) | 0], ph: Math.random() * 6.28,
    };
  }

  /** x, y: the nostril on screen; s: the nose's size in pixels; want: 0..1 how visible the air should be. */
  setNose(x, y, s, want) {
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(s) && s > 1)) return; // not laid out yet
    this.target.x = x; this.target.y = y; this.target.s = s; this.want = want;
  }

  // Curved lanes ending at the nostril, arriving from the lower left like the wisps in the picture.
  layout() {
    const { x: nx, y: ny, s } = this.target;
    const L = Math.max(nx * 1.1, s * 1.6);
    for (const l of this.lanes) {
      const P0 = [nx - L * Math.cos(l.phi), ny + L * Math.sin(l.phi) * 0.9];
      const P3 = [nx - s * 0.015, ny + s * 0.012];
      const P2 = [nx - s * 0.55, ny + s * 0.16 + l.phi * s * 0.05];
      const dx = P3[0] - P0[0], dy = P3[1] - P0[1], n = Math.hypot(dx, dy) || 1;
      const P1 = [P0[0] + dx * 0.4 - (dy / n) * l.bend * L * 0.12, P0[1] + dy * 0.4 + (dx / n) * l.bend * L * 0.12];
      l.P = [P0, P1, P2, P3];
      l.len = n * 1.12;
    }
  }

  static at(P, u) { // point and unit tangent of a cubic Bezier
    const v = 1 - u, a = v * v * v, b = 3 * v * v * u, c = 3 * v * u * u, d = u * u * u;
    const x = a * P[0][0] + b * P[1][0] + c * P[2][0] + d * P[3][0], y = a * P[0][1] + b * P[1][1] + c * P[2][1] + d * P[3][1];
    const tx = 3 * v * v * (P[1][0] - P[0][0]) + 6 * v * u * (P[2][0] - P[1][0]) + 3 * u * u * (P[3][0] - P[2][0]);
    const ty = 3 * v * v * (P[1][1] - P[0][1]) + 6 * v * u * (P[2][1] - P[1][1]) + 3 * u * u * (P[3][1] - P[2][1]);
    const n = Math.hypot(tx, ty) || 1;
    return [x, y, tx / n, ty / n];
  }

  frame(now) {
    requestAnimationFrame(this.frame);
    const dt = Math.max(0, Math.min((now - this.last) / 1000, 0.05)); // the first frame's timestamp can precede `last`
    this.last = now;
    this.vis += (this.want - this.vis) * (1 - Math.pow(0.05, dt));
    if (this.vis < 0.01 && this.want === 0) { if (this.drawn) { this.ctx.clearRect(0, 0, this.w, this.h); this.drawn = false; } return; }
    if (this.target.x < 0) return;
    if (this.canvas.clientWidth !== this.w || this.canvas.clientHeight !== this.h) this.size();
    this.t += dt;
    const t = this.t, ctx = this.ctx;
    this.layout();
    // breaths: a sniff roughly every 3 s, with a calmer gap in between
    const sniff = Math.pow(Math.max(0, Math.sin((2 * Math.PI * t) / 3.2)), 2);
    ctx.clearRect(0, 0, this.w, this.h);
    this.drawn = true;
    const sq = Math.sqrt(dt);
    for (const q of this.parts) {
      const lane = this.lanes[q.lane];
      if (!this.reduced) {
        // progress along the lane (fraction per second): a quick drift far away, accelerating towards the nostril and
        // surging with each sniff, so a particle goes from the far end to the nose in about 4-5 seconds
        const v = (0.14 + 0.55 * q.u * q.u) * (0.6 + 0.8 * sniff) * q.sp;
        q.u += v * dt + (Math.random() - 0.5) * 0.0015 * sq;
        // sideways: a soft wiggle of the stream plus thermal jostling, pulled back towards the lane
        const want = 16 * (1 - q.u) * Math.sin(9 * q.u + q.ph + 0.5 * t);
        q.o += (want - q.o) * 1.8 * dt + 11 * (1 - 0.75 * q.u) * randn() * sq;
      }
      if (q.u >= 1) { Object.assign(q, this.spawn(0)); continue; } // breathed in; a new one starts far away
      const [x, y, tx, ty] = SmellAir.at(lane.P, Math.max(0, q.u));
      const px = x - ty * q.o, py = y + tx * q.o;
      const a = Math.min(1, q.u * 14) * Math.min(1, (1 - q.u) * 12) * this.vis * 0.85;
      if (a < 0.01 || px < -40 || px > this.w + 40 || py < -40 || py > this.h + 40) continue;
      ctx.globalAlpha = a;
      ctx.fillStyle = q.c;
      ctx.beginPath();
      ctx.arc(px, py, q.r * (1 - 0.35 * q.u), 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
