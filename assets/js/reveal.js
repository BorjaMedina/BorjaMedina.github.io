// Scroll reveals: elements with [data-reveal] fade and rise into view;
// [data-split] headings reveal word by word.

export function initReveals(root = document) {
  for (const el of root.querySelectorAll('[data-split]')) {
    const words = el.textContent.trim().split(/\s+/);
    el.setAttribute('aria-label', el.textContent.trim());
    el.innerHTML = words
      .map((w, i) => `<span class="w" aria-hidden="true"><span style="transition-delay:${i * 60}ms">${w}</span></span>`)
      .join(' ');
  }
  const els = root.querySelectorAll('[data-reveal], [data-split]');
  if (!('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('in'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      }
    },
    { rootMargin: '0px 0px -12% 0px', threshold: 0.1 }
  );
  els.forEach((el) => io.observe(el));
}

// Words of [data-scrub] light up one by one as the element scrolls through the viewport.
export function initScrub(el) {
  const words = el.textContent.trim().split(/\s+/);
  el.setAttribute('aria-label', el.textContent.trim());
  el.innerHTML = words.map((w) => `<span aria-hidden="true">${w}</span>`).join(' ');
  const spans = [...el.children];
  const update = () => {
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight;
    // 0 when the block's top is at 100% of the screen, 1 when its bottom reaches 60%: lights up early and quickly.
    const p = Math.max(0, Math.min(1, (vh - r.top) / (r.height + vh * 0.4)));
    const lit = p * spans.length;
    spans.forEach((s, i) => (s.style.opacity = String(0.14 + 0.86 * Math.max(0, Math.min(1, lit - i)))));
  };
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  update();
}

export const clamp01 = (v) => Math.max(0, Math.min(1, v));
