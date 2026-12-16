// Molecule geometry. Each shape is { atoms: [{x, y, z, e, color?}], bonds: [[i, j]] },
// built in angstrom-like units and normalised to fit inside a unit sphere.

// Atom radii in normalised units; colours tuned for a light background.
export const ELEMENTS = {
  C: { r: 0.1,   color: '#4a3342' }, // carbon: plum ink
  O: { r: 0.11,  color: '#e8577e' }, // oxygen: rose
  N: { r: 0.105, color: '#7a64e0' }, // nitrogen: violet
  P: { r: 0.075, color: '#ee9a6c' }, // DNA backbone: peach
  B: { r: 0.065, color: '#b994e0' }, // DNA base: lilac
  A: { r: 0.06,  color: '#7a64e0' }, // protein alpha carbon (recoloured along the chain)
};

const deg = (d) => (d * Math.PI) / 180;

// ---- Small molecules: flat skeletal geometry around a benzene ring ----------
function flatMolecule(build) {
  const atoms = [];
  const bonds = [];
  const add = (x, y, e, from) => {
    atoms.push({ x, y, z: 0, e });
    const i = atoms.length - 1;
    if (from != null) bonds.push([from, i]);
    return i;
  };
  const ext = (from, angle, e, len = 1.45) => {
    const a = atoms[from];
    return add(a.x + len * Math.cos(deg(angle)), a.y + len * Math.sin(deg(angle)), e, from);
  };
  const ring = [];
  for (let i = 0; i < 6; i++) {
    const a = deg(90 + 60 * i);
    ring.push(add(1.4 * Math.cos(a), 1.4 * Math.sin(a), 'C'));
    if (i > 0) bonds.push([ring[i - 1], ring[i]]);
  }
  bonds.push([ring[5], ring[0]]);
  build(ring, ext);
  return { atoms, bonds };
}

// Ring positions: r[0] at the top, then counter-clockwise every 60 degrees.
const aspirin = () => flatMolecule((r, ext) => {
  const c = ext(r[0], 90, 'C');
  ext(c, 30, 'O');
  ext(c, 150, 'O');
  const o = ext(r[1], 150, 'O');
  const c2 = ext(o, 210, 'C');
  ext(c2, 270, 'O');
  ext(c2, 150, 'C');
});

const paracetamol = () => flatMolecule((r, ext) => {
  const n = ext(r[0], 90, 'N');
  const c = ext(n, 30, 'C');
  ext(c, 90, 'O');
  ext(c, 330, 'C');
  ext(r[3], 270, 'O');
});

const vanillin = () => flatMolecule((r, ext) => {
  const c = ext(r[0], 90, 'C');
  ext(c, 30, 'O');
  const o = ext(r[2], 210, 'O');
  ext(o, 150, 'C');
  ext(r[3], 270, 'O');
});

// ---- Protein: three-helix bundle, alpha-carbon trace -------------------------
function protein() {
  const atoms = [];
  const bonds = [];
  const perHelix = 14;
  const centres = [90, 210, 330].map((a) => [5.5 * Math.cos(deg(a)), 5.5 * Math.sin(deg(a))]);
  const helices = centres.map(([cx, cz], k) => {
    const dir = k % 2 === 0 ? 1 : -1;
    const pts = [];
    for (let j = 0; j < perHelix; j++) {
      const t = deg(j * 100);
      pts.push({ x: cx + 2.3 * Math.cos(t), y: dir * (j - (perHelix - 1) / 2) * 1.5, z: cz + 2.3 * Math.sin(t) });
    }
    return pts;
  });
  helices.forEach((pts, k) => {
    pts.forEach((p) => atoms.push({ ...p, e: 'A' }));
    if (k < helices.length - 1) {
      const a = pts[pts.length - 1];
      const b = helices[k + 1][0];
      const bulge = Math.sign(a.y) * 3.5;
      for (let s = 1; s <= 3; s++) {
        const f = s / 4;
        atoms.push({
          x: a.x + (b.x - a.x) * f,
          y: a.y + (b.y - a.y) * f + bulge * Math.sin(Math.PI * f),
          z: a.z + (b.z - a.z) * f,
          e: 'A',
        });
      }
    }
  });
  for (let i = 1; i < atoms.length; i++) bonds.push([i - 1, i]);
  // Violet to rose along the chain, N- to C-terminus.
  atoms.forEach((a, i) => (a.color = mixHex('#7a64e0', '#e8577e', i / (atoms.length - 1))));
  return { atoms, bonds };
}

// ---- DNA: double helix with base-pair rungs ----------------------------------
function dna() {
  const atoms = [];
  const bonds = [];
  const pairs = 12;
  const idx = [];
  for (let i = 0; i < pairs; i++) {
    const t = deg(i * 36);
    const y = (i - (pairs - 1) / 2) * 3.4;
    const A = { x: 10 * Math.cos(t), y, z: 10 * Math.sin(t) };
    const B = { x: 10 * Math.cos(t + deg(155)), y, z: 10 * Math.sin(t + deg(155)) };
    const lerp = (f) => ({ x: A.x + (B.x - A.x) * f, y, z: A.z + (B.z - A.z) * f });
    const base = atoms.length;
    atoms.push({ ...A, e: 'P' }, { ...lerp(0.34), e: 'B' }, { ...lerp(0.66), e: 'B' }, { ...B, e: 'P' });
    bonds.push([base, base + 1], [base + 1, base + 2], [base + 2, base + 3]);
    idx.push(base);
  }
  for (let i = 1; i < pairs; i++) bonds.push([idx[i - 1], idx[i]], [idx[i - 1] + 3, idx[i] + 3]);
  return { atoms, bonds };
}

export function mixHex(a, b, t) {
  const pa = hexToRgb(a), pb = hexToRgb(b);
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
export function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Centre on the origin and scale so the farthest atom sits at radius 1.
function normalise(shape) {
  const n = shape.atoms.length;
  const c = shape.atoms.reduce((m, a) => ({ x: m.x + a.x / n, y: m.y + a.y / n, z: m.z + a.z / n }), { x: 0, y: 0, z: 0 });
  let max = 0;
  for (const a of shape.atoms) max = Math.max(max, Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z));
  shape.atoms = shape.atoms.map((a) => ({ ...a, x: (a.x - c.x) / max, y: (a.y - c.y) / max, z: (a.z - c.z) / max }));
  return shape;
}

export const SHAPES = {
  protein: () => normalise(protein()),
  dna: () => normalise(dna()),
  aspirin: () => normalise(aspirin()),
  paracetamol: () => normalise(paracetamol()),
  vanillin: () => normalise(vanillin()),
};
