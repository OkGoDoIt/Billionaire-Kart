/* Safari on an iPhone or iPad zooms into a page that asks it not to (it ignores user-scalable=no), and a page that takes every
   touch for itself (touch-action: none) then has no way out: a pinch does nothing, and only closing the tab helps. Safari
   checks touch-action against the picture as it was drawn last, so on a busy phone a pinch or a double tap can slip through.
   So here a zoom is refused once more, and one that happens all the same is undone as soon as the fingers are off.

   The game's apps and the Home Screen game keep their page at its size by themselves; nothing here gets in their way. */
import P from './platform.js';

const TRIES = 5;
const zoomed = () => Math.abs((globalThis.visualViewport?.scale ?? 1) - 1) > 0.01;

/** `tell({ scale, back, tries })`: a zoom got through all the same. `back`: the page is at its size again. */
export function keepSize(tell) {
  const view = globalThis.visualViewport, meta = document.querySelector('meta[name=viewport]');
  if (P.native || !view || !meta) return;
  const asked = meta.content, safari = P.os === 'ios';
  let fingers = 0, timer = 0, tries = 0, busy = false, from = 0;

  // Pinching. Not once the page is zoomed: then it is the way back.
  if (safari) for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, e => { if (!zoomed()) e.preventDefault(); }, { passive: false });
  for (const type of ['touchstart', 'touchend', 'touchcancel']) addEventListener(type, e => { fingers = e.touches.length; look(); }, { capture: true, passive: true });

  /* There is no call for this. But Safari goes back to a page's smallest size when the page stands at its smallest size and
     that changes (WebPage::viewportConfigurationChanged in WebKit): so the zoom it is at is made the smallest, and then the
     page's own size again. */
  function out() {
    busy = true;
    meta.content = `width=device-width, initial-scale=1, viewport-fit=cover, minimum-scale=${view.scale}, maximum-scale=10`;
    setTimeout(() => { meta.content = asked; setTimeout(() => { busy = false; look(); }, 250); }, 120);
  }
  const said = back => safari && tell?.({ scale: Math.round(from * 100) / 100, back, tries: Math.min(tries, TRIES) });
  function look() {
    const on = zoomed();
    document.documentElement.classList.toggle('zoomed', on);   // styles/main.css: a pinch works while it is there
    clearTimeout(timer);
    if (!on) {
      if (from) said(true);
      from = tries = 0;
      return;
    }
    from ||= view.scale;
    // Elsewhere a zoom was asked for (Android's own setting for it, or a trackpad), and can be taken back the same way.
    if (!safari || busy || document.activeElement?.matches('input, textarea')) return;
    if (tries >= TRIES) { if (tries++ === TRIES) said(false); return; }
    // A finger can lift unheard (the button under it is gone): it is waited for, but not forever.
    timer = setTimeout(() => { if (zoomed() && !busy) { tries++; out(); } }, fingers ? 1200 : 80);
  }
  view.addEventListener('resize', look);
  addEventListener('pageshow', look);   // Safari keeps a zoom over a reload
  addEventListener('focusout', look);
  look();
}
