// Small looping diagrams that explain the main idea of each paper. Plain SVG + CSS animation;
// an animation (re)starts whenever its diagram scrolls into view.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};
const text = (parent, x, y, str, cls, anchor = 'start') => {
  const t = el('text', { x, y, class: cls, 'text-anchor': anchor }, parent);
  t.textContent = str;
  return t;
};
// Small deterministic random numbers, so the dots are the same on every visit.
function rng(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

// Diversity beats size scaling: scaling flattens out, diversifying the data keeps adding hits.
function scaling(svg) {
  svg.setAttribute('viewBox', '0 0 340 170');
  el('path', { d: 'M34 18 V138 H322', class: 'd-axis' }, svg);
  text(svg, 322, 156, 'model / data size →', 'd-small', 'end');
  text(svg, 34, 12, 'hits', 'd-small');
  // the plateau the scaling curve reaches
  el('line', { x1: 150, y1: 138, x2: 150, y2: 62, class: 'd-guide' }, svg);
  el('path', { d: 'M34 130 C70 82 110 64 150 62 L318 58', class: 'd-line d-grey', pathLength: 1 }, svg);
  el('path', { d: 'M150 62 C200 56 248 38 318 20', class: 'd-line d-hot', pathLength: 1 }, svg);
  el('circle', { cx: 150, cy: 62, r: 3.5, class: 'd-fork' }, svg);
  el('circle', { cx: 318, cy: 20, r: 4.5, class: 'd-end d-hot-fill' }, svg);
  text(svg, 318, 76, 'just scale up', 'd-label d-grey-t', 'end');
  text(svg, 150, 26, 'diversify', 'd-label d-hot-t');
}

// Uncertainty-aware RL: standard RL wanders into chemistry the model does not know;
// the uncertainty-aware agent stays where its predictions can be trusted.
function uncertainty(svg) {
  svg.setAttribute('viewBox', '0 0 340 200');
  const r = rng(11);
  const panels = [
    { x: 0, title: 'standard RL', good: false, bar: 0.5, label: '0.50' },
    { x: 180, title: 'uncertainty-aware', good: true, bar: 0.75, label: '0.75' },
  ];
  for (const p of panels) {
    const g = el('g', { transform: `translate(${p.x} 0)` }, svg);
    text(g, 80, 12, p.title, 'd-label', 'middle');
    el('ellipse', { cx: 80, cy: 76, rx: 46, ry: 34, class: 'd-known' }, g);
    text(g, 80, 136, 'known chemistry', 'd-small', 'middle');
    el('circle', { cx: 80, cy: 76, r: 2.5, class: 'd-start' }, g);
    for (let i = 0; i < 16; i++) {
      const a = r() * Math.PI * 2;
      // good: stay inside the ellipse; standard: drift mostly outside of it
      const k = p.good ? 0.15 + 0.8 * Math.sqrt(r()) : 1.1 + 1.1 * r();
      const dx = Math.max(-72, Math.min(72, Math.cos(a) * 46 * k)), dy = Math.max(-44, Math.min(44, Math.sin(a) * 34 * k));
      const c = el('circle', { cx: 80, cy: 76, r: 3.4, class: 'd-dot ' + (p.good ? 'good' : 'bad') }, g);
      c.style.setProperty('--dx', dx.toFixed(1) + 'px');
      c.style.setProperty('--dy', dy.toFixed(1) + 'px');
      c.style.animationDelay = (i * 0.1).toFixed(2) + 's';
    }
    text(g, 0, 160, 'true hit rate', 'd-small');
    text(g, 160, 160, p.label, 'd-label', 'end');
    el('rect', { x: 0, y: 168, width: 160, height: 6, rx: 3, class: 'd-track' }, g);
    el('rect', { x: 0, y: 168, width: 160 * p.bar, height: 6, rx: 3, class: 'd-bar ' + (p.good ? 'good' : 'bad') }, g);
  }
}

// Barcoded AAV libraries: long reads are filtered and clustered into peptide-barcode pairs (a look-up table),
// then each sample's barcode counts are compared as rank-frequency curves. Read counts are from the report;
// the curves only sketch the expected shapes.
function barcodes(svg) {
  svg.setAttribute('viewBox', '0 0 340 262');
  const rows = [
    ['7.0M', 'long reads (PacBio, ~10 kb)', 7.0, 'neutral'],
    ['5.5M', 'peptide and barcode found', 5.5, 'neutral'],
    ['1.8M', 'unique sequences', 1.8, 'neutral'],
    ['1.5M', 'peptide–barcode pairs after clustering', 1.5, 'good'],
  ];
  rows.forEach(([n, label, v, kind], i) => {
    const y = 4 + i * 29;
    text(svg, 0, y + 9, label, 'd-small');
    text(svg, 340, y + 9, n, 'd-label', 'end');
    el('rect', { x: 0, y: y + 14, width: 340, height: 6, rx: 3, class: 'd-track' }, svg);
    const b = el('rect', { x: 0, y: y + 14, width: 340 * (v / 7), height: 6, rx: 3, class: 'd-bar ' + kind }, svg);
    b.style.animationDelay = (0.2 + i * 0.55) + 's';
  });
  // rank-frequency curves
  el('path', { d: 'M34 134 V246 H326', class: 'd-axis' }, svg);
  text(svg, 326, 260, 'barcode rank →', 'd-small', 'end');
  text(svg, 34, 130, 'counts', 'd-small');
  const curves = [
    ['M38 152 C120 154 200 158 250 172 C285 184 302 214 312 244', 'd-grey', 'plasmid', 296, 212, 'end'],
    ['M38 146 C110 150 170 158 205 176 C230 190 240 218 248 244', 'd-grey2', 'AAV', 232, 236, 'end'],
    ['M38 138 C68 142 88 162 103 192 C110 210 116 228 120 244', 'd-hot', 'in vivo', 130, 236, 'start'],
  ];
  curves.forEach(([d, cls, name, lx, ly, anchor], i) => {
    const path = el('path', { d, class: 'd-line ' + cls, pathLength: 1 }, svg);
    path.style.animationDelay = (2.5 + i * 0.7) + 's';
    const t = text(svg, lx, ly, name, 'd-label d-late ' + (cls === 'd-hot' ? 'd-hot-t' : 'd-grey-t'), anchor);
    t.style.animation = 'd-pop 0.4s ' + (3.4 + i * 0.7) + 's forwards';
  });
}

// Two everyday bench readouts: a Western blot (bands appear lane by lane) and qPCR amplification curves
// that cross a threshold earlier when there is more template. Purely illustrative, not data.
function bench(svg) {
  svg.setAttribute('viewBox', '0 0 340 250');
  text(svg, 0, 10, 'Western blot', 'd-small');
  el('rect', { x: 0, y: 16, width: 340, height: 74, rx: 10, class: 'd-membrane' }, svg);
  text(svg, 10, 44, 'target', 'd-small');
  text(svg, 10, 76, 'control', 'd-small');
  const strengths = [0.25, 0.9, 0.4, 1, 0.55, 0.15, 0.8, 0.6];
  strengths.forEach((k, i) => {
    const x = 78 + i * 32;
    const t = el('rect', { x, y: 36, width: 24, height: 5 + 5 * k, rx: 3, class: 'd-band' }, svg);
    t.style.opacity = 0.25 + 0.75 * k;
    t.style.animationDelay = (0.2 + i * 0.22) + 's';
    const c = el('rect', { x, y: 69, width: 24, height: 7, rx: 3, class: 'd-band d-ctrl' }, svg);
    c.style.animationDelay = (0.2 + i * 0.22) + 's';
  });
  // qPCR
  text(svg, 0, 116, 'qPCR', 'd-small');
  el('path', { d: 'M34 124 V236 H334', class: 'd-axis' }, svg);
  text(svg, 334, 249, 'cycles →', 'd-small', 'end');
  el('line', { x1: 34, y1: 190, x2: 334, y2: 190, class: 'd-guide' }, svg);
  text(svg, 36, 184, 'threshold', 'd-small');
  const curve = (x0) => {
    let d = '';
    for (let x = 36; x <= 332; x += 6) {
      const y = 232 - 96 / (1 + Math.exp(-(x - x0) / 11));
      d += (d ? ' L' : 'M') + x + ' ' + y.toFixed(1);
    }
    return d;
  };
  [[236, 'd-grey', 0], [246, 'd-grey', 0.15], [168, 'd-hot', 0.5], [178, 'd-hot', 0.65]].forEach(([x0, cls, delay]) => {
    const path = el('path', { d: curve(x0), class: 'd-line ' + cls, pathLength: 1 }, svg);
    path.style.animationDelay = (2.4 + delay) + 's';
    path.style.strokeWidth = 2;
  });
  // the earlier crossing (more template) is marked on the threshold
  const dot = el('circle', { cx: 168 + 11 * 0.0, cy: 190, r: 0, class: 'd-end d-hot-fill' }, svg);
  dot.setAttribute('cx', '176'); dot.setAttribute('r', '3.5');
}

const BUILD = { scaling, uncertainty, barcodes, bench };

export function initDiagrams(root = document) {
  const items = [...root.querySelectorAll('[data-diagram]')];
  const plays = [...root.querySelectorAll('[data-play]')]; // plain elements that only need a .play class
  for (const svg of items) {
    svg.classList.add('diagram');
    svg.setAttribute('role', 'img');
    BUILD[svg.dataset.diagram](svg);
  }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      e.target.classList.remove('play');
      if (e.isIntersecting) { void e.target.getBoundingClientRect(); e.target.classList.add('play'); }
    }
  }, { threshold: 0.4 });
  [...items, ...plays].forEach((s) => io.observe(s));
}
