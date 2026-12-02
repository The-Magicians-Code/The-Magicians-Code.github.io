// iOS card sheet: animates the open and close (uninterruptibly) and, when a drag scrolls the
// card away, closes the dialog without a slide. Opening needs no JS:
// <button commandfor="…" command="show-modal">.
// Load with <script type="module" src="components/ios-sheet/script.js"></script>.

const root = document.documentElement;
const sheets = [...document.querySelectorAll('dialog.ios-sheet')];

for (const sheet of sheets) {
  const card = sheet.querySelector('.ios-sheet-card');
  const busy = () => sheet.hasAttribute('data-opening') || sheet.hasAttribute('data-closing');

  // ── Drag progress: 0 = card in place, 1 = dismissed. Feeds the page shrink and the dim. ──────
  const setDrag = (d) => {
    root.style.setProperty('--ios-sheet-drag', d.toFixed(4));
    root.toggleAttribute('data-ios-sheet-dragging', d > 0);
  };
  sheet.addEventListener('scroll', () => {
    if (!sheet.open || busy()) return;
    // scrollTop is at its max on the card and 0 on the spacer.
    const range = sheet.scrollHeight - sheet.clientHeight;
    setDrag(range > 0 ? Math.min(1, Math.max(0, (range - sheet.scrollTop) / range)) : 0);
  }, { passive: true });

  // Settled on the spacer: the card is already off-screen, so close with no slide. The page is
  // already back at full size (drag = 1); `instant` keeps its close transition from replaying.
  sheet.addEventListener('scrollend', () => {
    if (!sheet.open || busy()) return;
    if (card.getBoundingClientRect().top < innerHeight - 1) return;
    root.setAttribute('data-ios-sheet-instant', '');
    sheet.close();
    setDrag(0);
    requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-ios-sheet-instant')));
  });

  // ── Open and close: uninterruptible slides ───────────────────────────────────────────────
  const transitionsDone = () => Promise.allSettled(
    sheet.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished));

  // Safari has no `overlay` transition, so a closing dialog would leave the top layer at once.
  // Intercept the close (× via command="close", or Esc), play the transition, then close.
  const closeAnimated = () => {
    if (!sheet.open || busy()) return;
    sheet.setAttribute('data-closing', '');
    transitionsDone().then(() => {
      sheet.close();
      sheet.removeAttribute('data-closing');
      setDrag(0);
    });
  };

  sheet.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') { sheet.removeAttribute('data-opening'); return; }
    sheet.setAttribute('data-opening', '');
    // The page's scroll offset, for the page shrink's pivot (the page is locked while open).
    root.style.setProperty('--ios-sheet-page-y', `${scrollY}px`);
    // First frame of the open, before it's painted: back on the card, the end of the scroll (a
    // drag-dismissed dialog may remember the spacer; scrollTop can't be set while display: none,
    // as it still is during beforetoggle), then release input when the open transition ends.
    requestAnimationFrame(() => {
      sheet.scrollTop = sheet.scrollHeight;
      setDrag(0);
      transitionsDone().then(() => sheet.removeAttribute('data-opening'));
    });
  });

  sheet.addEventListener('command', (e) => {
    if (e.command === 'close') { e.preventDefault(); closeAnimated(); }
  });
  // Esc: handled on keydown, because `cancel` can only be prevented after a user activation.
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !sheet.matches(':modal')) return;
    e.preventDefault();
    closeAnimated();
  });
  // Other close requests (e.g. a platform back gesture) still arrive as `cancel`.
  sheet.addEventListener('cancel', (e) => { e.preventDefault(); closeAnimated(); });
}
