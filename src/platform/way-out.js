/* The way out of another app's browser. A link pressed in Threads or Instagram opens in a small browser of theirs, where the
   game cannot be installed and does not play well. No standard way out exists, so each app has its own; these are what
   people found to work on real phones in 2026 (docs/in-app-browsers.md has the sources, and what is unproven):

   - Threads and Instagram on an iPhone open the phone's own browser for an address of their own: `extbrowser`.
   - Facebook on an iPhone lets Safari's address (x-safari-https) through only from a window the visitor opens. The other
     apps there let it through from a link, or ignore it.
   - Android takes an intent, which any app may pass on. A browser that knows no intents shows an error page instead,
     so only the apps known to pass them on are sent one.
   - LINE and KakaoTalk document theirs.

   From Threads, Instagram, and most of the others nobody gets this far: the server's own small page (Web/WayOut.cs) shows them
   out as they arrive. This is for a press on Play in the ones that want a press (Facebook on an iPhone), and in the game. */
import { device, inAppBrowser } from './browser.js';

const APPS = [['threads', /Barcelona/], ['instagram', /Instagram/], ['messenger', /MessengerForiOS|Orca-Android/], ['facebook', /FBAN|FBAV|FB_IAB/], ['line', /\bLine\//],
  ['kakaotalk', /KAKAOTALK/], ['linkedin', /LinkedInApp/], ['tiktok', /TikTok|musical_ly|BytedanceWebview/], ['snapchat', /Snapchat/], ['wechat', /MicroMessenger/], ['zalo', /Zalo/]];
const HELD = new Set(['tiktok', 'snapchat', 'wechat']);   // nothing gets out of these but their own menu
const INTENTS = new Set(['threads', 'instagram', 'messenger', 'facebook']);

/** The app whose browser this is, 'other' for one we have no name for, or null in a browser of its own. */
export const appAround = (ua = navigator.userAgent || '') => inAppBrowser(ua) ? APPS.find(([, is]) => is.test(ua))?.[0] || 'other' : null;

/** How a press gets `address` into the phone's own browser: { href, window }, or null where nothing can. It says which app it
    came from (?out=), because the browser it opens in is not told. */
export function wayOut(address, ua = navigator.userAgent || '') {
  const app = appAround(ua), system = device({ userAgent: ua });
  if (!app || HELD.has(app) || system !== 'ios' && system !== 'android') return null;
  const u = new URL(address);
  if (!/^https?:$/.test(u.protocol)) return null;
  u.searchParams.set('out', app + '-tap');
  if (app === 'line') { u.searchParams.set('openExternalBrowser', '1'); return { href: u.href }; }
  if (app === 'kakaotalk') return { href: 'kakaotalk://web/openExternal?url=' + encodeURIComponent(u.href) };
  if (system === 'android') {
    return INTENTS.has(app) ? { href: `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.slice(0, -1)};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end` } : null;
  }
  if (app === 'threads') return { href: 'barcelona://extbrowser/?url=' + encodeURIComponent(u.href) };
  if (app === 'instagram') return { href: 'instagram://extbrowser/?url=' + encodeURIComponent(u.href) };
  return { href: 'x-safari-' + u.href, window: app === 'facebook' };
}

/** Whether Play leads out by itself: only from an app that is known to let its visitors go, and for someone who has not chosen to stay
    (the server's page keeps that for half an hour). Elsewhere the game's own sheet offers it, and has the steps if nothing happens. */
export function playLeads() {
  const app = appAround();
  let stays = false; try { stays = /(^|; )bk_stay=1/.test(document.cookie); } catch { /* no cookies */ }
  return !!app && app !== 'other' && app !== 'zalo' && !stays;
}

/** An app says nothing when it ignores an address. Calls `still` if the visitor is here after a while: a phone may take two
    seconds to open a browser that was closed, and only then hides this page. A question the app asks first ("Leave Facebook?") takes its focus. */
let watching = null;
function ifStill(still) {
  watching?.();
  let last = Date.now();
  const stop = () => { clearInterval(beat); clearTimeout(end); removeEventListener('blur', stop); removeEventListener('pagehide', stop); document.removeEventListener('visibilitychange', stop); watching = null; };
  const beat = setInterval(() => { if (Date.now() - last > 900) stop(); last = Date.now(); }, 250);
  const end = setTimeout(() => { stop(); still(); }, 2500);
  addEventListener('blur', stop); addEventListener('pagehide', stop); document.addEventListener('visibilitychange', stop);
  watching = stop;
}

/** A press on `link` leads out, with `address` or its own. Call it from the click itself. `still` runs if the app ignored it. False where there is no way. */
export function leaveBy(event, link, still, address = link.href) {
  const way = wayOut(address);
  if (!way) return false;
  if (way.window) { event.preventDefault(); open(way.href, '_blank'); }
  else {
    // The browser follows the address the link has once every listener is done.
    const own = link.getAttribute('href');
    link.href = way.href;
    setTimeout(() => { if (own == null) link.removeAttribute('href'); else link.setAttribute('href', own); });
  }
  ifStill(still);
  return true;
}
