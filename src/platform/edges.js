/* Where the page ends, for the margins that keep the controls clear of a notch (--safe-l and --safe-r, styles/main.css).

   A phone held sideways says how far its notch reaches in, and Safari gives a page that asks for it the whole width, notch
   and all. Chrome on an iPhone does not: it starts the page beside the notch and puts its own bar on the other side. It
   still says how far the notch reaches in, so the game kept clear of it a second time: everything sat 47 points too far
   in, with a strip of the race showing beside it.

   Nothing says where on the screen a page begins. But what the page does not cover is known: if that is enough for the
   notch and for a bar as well, the page is beside the notch already. */
import P from './platform.js';

const BAR = 44;   // the least a browser's own bar takes, in points

/** Do the side margins still have to be kept by the page? page: its width; long: the screen's long side; l and r: the
    insets the browser names. Pure, for the tests. */
export const insidePage = (page, long, l, r) => !(l || r) || long - page < l + (r || BAR);

export function watchEdges() {
  // Safari names its version; the others on an iPhone, and browsers inside other apps, do not
  if (P.native || P.os !== 'ios' || /Version\//.test(navigator.userAgent)) return;
  const root = document.documentElement, probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:0 env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)';
  document.body.append(probe);
  const look = () => {
    const s = getComputedStyle(probe), l = parseFloat(s.paddingLeft) || 0, r = parseFloat(s.paddingRight) || 0;
    const keep = innerWidth <= innerHeight || insidePage(innerWidth, Math.max(screen.width, screen.height), l, r);
    for (const side of ['l', 'r']) { if (keep) root.style.removeProperty('--safe-' + side); else root.style.setProperty('--safe-' + side, '0px'); }
  };
  // the bars slide away a moment after the turn, and only then is the page its final size
  const soon = () => { look(); requestAnimationFrame(look); setTimeout(look, 400); };
  for (const ev of ['resize', 'orientationchange', 'pageshow']) addEventListener(ev, soon);
  visualViewport?.addEventListener('resize', soon);
  look();
}
