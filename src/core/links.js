/* Whose link is it: every link the game hands out carries a short code (?i=…), so a visit that comes by it can be traced
   to the person who sent it, and to the one time they sent it (docs/analytics.md, "Who told whom"). A code is made up
   for the purpose and says nothing about anyone; what it belongs to is only in the statistics. While a player has
   statistics turned off there are no codes. */
import P from '../platform/platform.js';
import { locale } from '../i18n/index.js';
import { keptAt, roomOf } from './server.js';
import { ownCode, newCode, track } from './tally.js';

/** Room QR codes, invitations, and SharePlay use the sender's preview even without attribution.
    Unlike lang, hl never chooses the language the recipient plays in. */
export function roomPreview(url) {
  const u = new URL(url);
  u.searchParams.set('hl', locale);
  return u.href;
}

/** Add a room's preview language and, when available, this tap's attribution code. */
export function coded(url, code) {
  try {
    const u = new URL(url, globalThis.location?.href);
    const invite = u.pathname.startsWith('/r/') && roomOf(u.href);
    if (code) u.searchParams.set('i', code);
    return invite ? roomPreview(u) : code ? u.href : url;
  } catch { return url; }
}
/** The code in an address, or undefined. */
export function codeIn(url) {
  try { const i = new URL(url, location.href).searchParams.get('i'); return /^[A-Za-z0-9]{8,16}$/.test(i || '') ? i : undefined; } catch { return undefined; }
}
export { newCode };

/** Put this player's own code in the page's address, so a friend who is sent a copy of it can be traced too: in the
    address bar, and in the address a phone's Share menu takes (the canonical link). From the first press on, because a
    page nobody has touched may be a search engine's. An app has no address bar, and a kept version's address is its way
    back into a room. */
export function markAddress() {
  if (P.native || keptAt || navigator.webdriver) return;
  const mark = () => {
    for (const ev of ['pointerdown', 'keydown']) removeEventListener(ev, mark, true);
    const code = ownCode(); if (!code) return;
    try {
      history.replaceState(history.state, '', coded(location.href, code).replace(location.origin, ''));
      const canonical = document.querySelector('link[rel=canonical]');
      if (canonical) canonical.href = coded(canonical.href, code);
    } catch { /* the address stays as it was */ }
  };
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, mark, { capture: true, passive: true });
}

/** An app was opened by a link, or handed one while it ran: there is no address bar to read it from. */
export function linkOpened(url, launch) {
  try {
    const u = new URL(url), share = /^\/s\/([A-Za-z0-9]{10,16})\/?$/.exec(u.pathname)?.[1] || u.searchParams.get('c') || undefined;
    track('link_open', { launch, code: codeIn(url), room: roomOf(u.href) || undefined, share: share?.slice(0, 16) });
  } catch { /* not an address */ }
}
