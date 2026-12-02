// Overlay scroll: picks the photo's dominant colour and animates the sheet open and closed
// (uninterruptibly). Opening needs no JS: <button commandfor="…" command="show-modal">.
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
  const scroller = sheet.querySelector('.os-scroll') ?? sheet; // the layer that scrolls

  // Colour (the photo loads even while the sheet is closed).
  if (img) {
    img.decode().then(() => {
      const color = dominantColor(img);
      sheet.style.setProperty('--os-picked', color);
      sheet.dispatchEvent(new CustomEvent('os:color', { detail: { color }, bubbles: true }));
    }).catch(() => { /* unreadable (file://, cross-origin) or failed: keep the fallback */ });
  }

  // ── Open and close: uninterruptible slides ───────────────────────────────────────────────
  // While the sheet slides in or out it carries data-opening / data-closing; style.css makes it
  // ignore pointers and scrolling then, and closeAnimated() ignores × and Esc.
  const transitionsDone = () => Promise.allSettled(
    sheet.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished));

  // Safari has no `overlay` transition, so a closing dialog would leave the top layer at once.
  // Intercept the close (× via command="close", or Esc), play the transition, then close.
  const closeAnimated = () => {
    if (!sheet.open || sheet.hasAttribute('data-closing') || sheet.hasAttribute('data-opening')) return;
    sheet.setAttribute('data-closing', '');
    transitionsDone().then(() => {
      sheet.close();
      sheet.removeAttribute('data-closing');
    });
  };

  // Stretchy hero: WebKit rubber-bands this scroller, so scrollTop goes negative while you pull past
  // the top, and everything inside (including the sticky hero frame) rides down with the bounce.
  // Cancel that shift on the frame so it stays pinned to the sheet's top (no background bar), and
  // scale the photo up from its top edge by the pull distance. The bounce-back brings scrollTop
  // (and both transforms) home on release. `transform` composes with the drift's `translate`.
  if (hero && img) {
    scroller.addEventListener('scroll', () => {
      const pull = Math.max(0, -scroller.scrollTop);
      hero.style.transform = pull ? `translateY(${-pull}px)` : '';
      img.style.transform = pull ? `scale(${1 + pull / scroller.clientHeight})` : '';
    }, { passive: true });
  }

  // showModal() focuses the first control (the ×), which can draw its focus ring on open. Park
  // focus on the dialog itself, ring-free; Tab still reaches the × and Esc still closes.
  sheet.tabIndex = -1;

  sheet.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') { sheet.removeAttribute('data-opening'); return; }
    sheet.setAttribute('data-opening', '');
    // First frame of the open, before it's painted: start at the top, then release input when
    // the open transition ends. Closing leaves the scroll position alone; the reset happens here
    // because Safari keeps a closed dialog's position and scrollTop can't be set while it is
    // display: none (it still is during beforetoggle).
    requestAnimationFrame(() => {
      scroller.scrollTop = 0;
      sheet.focus({ focusVisible: false });
      transitionsDone().then(() => sheet.removeAttribute('data-opening'));
    });
  });

  sheet.addEventListener('command', (e) => {
    if (e.command === 'close') { e.preventDefault(); closeAnimated(); }
  });
  // Esc: handled on keydown, because `cancel` can only be prevented after a user activation
  // (a click or tap). Before one — e.g. a sheet opened on load — Esc would close it instantly.
  // Cancelling the keydown stops the browser's own close request.
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !sheet.matches(':modal')) return;
    e.preventDefault();
    closeAnimated();
  });
  // Other close requests (e.g. a platform back gesture) still arrive as `cancel`.
  sheet.addEventListener('cancel', (e) => { e.preventDefault(); closeAnimated(); });
}
