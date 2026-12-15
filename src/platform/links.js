/* Links into the game (architecture 5.6): room, challenge, and track links, the online hub, and progress brought
   from a browser, arriving as an app's launch link or link.open event. Filled in by package W3; until then no link
   is recognised and nothing is routed, which is the browser's behaviour (the page reads its own address). */

/** What a link asks for ({ room } | { challenge } | { track } | { go: 'online' } | { moved }), or null. */
export function parseGameLink(url) {
  return null;
}

/** Take the game to what a parsed link asks for. Returns true if it was handled. */
export function routeLink(app, link) {
  return false;
}
