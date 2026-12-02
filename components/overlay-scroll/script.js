// Overlay scroll: picks the photo's dominant colour, animates the sheet closed, and adds
// Apple Music's pull-to-zoom. Opening needs no JS: <button commandfor="…" command="show-modal">.
// Load with <script type="module" src="components/overlay-scroll/script.js"></script>.
//
// Colour: works when the page is served over http(s) and the photo is same-origin (or served
// with CORS + crossorigin). Browsers block reading pixels on file:// pages; the sheet then
// keeps its dark fallback (#141414).

const sheets = [...document.querySelectorAll('dialog.os')];

// ── Dominant colour ─────────────────────────────────────────────────────────────────────────
// Shrink to 48×48, bucket similar colours (16 levels per channel), weight vivid pixels more
// (a red coat beats a grey sky; a black-and-white photo still gets grey) and near-black /
// near-white less (a dark stage doesn't win over the light on it), then average the pixels of
// the heaviest bucket. Runs once per photo.
function dominantColor(img) {
  const N = 48;
  const canvas = Object.assign(document.createElement('canvas'), { width: N, height: N });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, N, N);
  const d = ctx.getImageData(0, 0, N, N).data; // throws if the image can't be read
  const buckets = new Map();
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const sat = (max - min) / 255;
    const extreme = max < 28 || min > 235 ? 0.1 : 1;
    const w = (0.15 + sat * sat * 4) * extreme;
    const key = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
    const e = buckets.get(key) ?? { w: 0, r: 0, g: 0, b: 0 };
    e.w += w; e.r += r * w; e.g += g * w; e.b += b * w;
    buckets.set(key, e);
  }
  let best = null;
  for (const e of buckets.values()) if (!best || e.w > best.w) best = e;
  return `rgb(${Math.round(best.r / best.w)} ${Math.round(best.g / best.w)} ${Math.round(best.b / best.w)})`;
}

for (const sheet of sheets) {
  const hero = sheet.querySelector('.os-hero');
  const img = hero?.querySelector('img');
  const content = sheet.querySelector('.os-content');
  const scroller = sheet.querySelector('.os-scroll') ?? sheet; // the layer that scrolls

  // Colour (the photo loads even while the sheet is closed).
  if (img) {
    img.decode().then(() => {
      const color = dominantColor(img);
      sheet.style.setProperty('--os-picked', color);
      sheet.dispatchEvent(new CustomEvent('os:color', { detail: { color }, bubbles: true }));
    }).catch(() => { /* unreadable (file://, cross-origin) or failed: keep the fallback */ });
  }

  // ── Close with the slide-down ─────────────────────────────────────────────────────────────
  // Safari has no `overlay` transition, so a closing dialog would leave the top layer at once.
  // Intercept the close (× via command="close", or Esc), play the transition, then close.
  const closeAnimated = () => {
    if (!sheet.open || sheet.hasAttribute('data-closing')) return;
    sheet.setAttribute('data-closing', '');
    const transitions = sheet.getAnimations().filter((a) => a instanceof CSSTransition);
    Promise.all(transitions.map((a) => a.finished)).finally(() => {
      sheet.close();
      sheet.removeAttribute('data-closing');
    });
  };
  sheet.addEventListener('command', (e) => {
    if (e.command === 'close') { e.preventDefault(); closeAnimated(); }
  });
  sheet.addEventListener('cancel', (e) => { e.preventDefault(); closeAnimated(); });
  // Reopen at the top.
  sheet.addEventListener('close', () => { scroller.scrollTop = 0; if (hero) hero.style.transform = ''; });

  // ── Pull-to-zoom ──────────────────────────────────────────────────────────────────────────
  // Measured from Apple Music: when the scrolling layer rubber-bands past its top (scrollTop < 0), the
  // photo's top stays pinned and it grows from its top centre so its bottom stays attached to
  // the content: scale = 1 + pull / visible photo height. Reads only scrollTop per event; the
  // photo height is measured when the sheet opens and on resize.
  if (hero && content) {
    let photoH = 1, lastPull = 0;
    const measure = () => { photoH = parseFloat(getComputedStyle(content).paddingTop) || innerHeight * 0.6; };
    sheet.addEventListener('toggle', (e) => { if (e.newState === 'open') measure(); });
    addEventListener('resize', () => { if (sheet.open) measure(); });
    scroller.addEventListener('scroll', () => {
      const pull = Math.round(Math.max(0, -scroller.scrollTop) * 2) / 2; // half-pixel steps
      if (pull === lastPull) return;
      lastPull = pull;
      hero.style.transform = pull ? `translateY(${-pull}px) scale(${1 + pull / photoH})` : '';
    }, { passive: true });
  }
}
