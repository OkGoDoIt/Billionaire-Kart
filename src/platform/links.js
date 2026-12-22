/* Links into the game inside an app (architecture 5.6): a room link (/r/BCDF, or /?room=BCDF), a friend's challenge (/?c=<id> or /s/<id>), a
   shared track (/t/<id>/), a place in the game (?go=, from the app's icon menu and the like: go.js), a race on a track or
   with a racer (?race=, ?racer=, the website's), and progress brought from a browser (#moved=). The game's own address,
   /play, is the same as /, and bkart://open/… the same as the site. They arrive as the app's launch link (BKShell.launchUrl, handled once after the title is up) or as link.open while the game runs.
   Loaded only inside an app (src/main.js); a browser reads its own address as it always has.

   A link never interrupts a race, its results, a cup, or an online room: one that arrives then is held (busy, hold), and
   taken once the player is back in the menus. Imports nothing from the game or its screens: it
   drives them through the App it is given. */
import P from './platform.js';
import { languageTag, requestedLanguage } from '../i18n/index.js';
import { shell } from './bridge.js';
import { goLink, roomIn, roomOf, screenIn, howIn, ROOM_RE } from '../core/server.js';
import { goTo } from './go.js';
import { importMoved, movedChanges } from './store.js';
import { linkOpened } from '../core/links.js';
import { TRACKS } from '../content/tracks.js';
import { RACERS } from '../content/racers.js';

const CHALLENGE_RE = /^[A-Za-z0-9]{10,16}$/;
const MARK = '#moved=';
/** The ids a #moved= link may name: listed tracks (its ghosts) and racers (its racer counts). */
const KNOWN = { tracks: TRACKS.map(t => t.id), racers: RACERS.map(r => r.id) };
/** The origins a link may name: the app's live origin (a local server in a debug build) and the public site. */
const PUBLIC = 'https://billionaire-kart.okgodoit.com', ORIGINS = new Set([P.liveOrigin, PUBLIC].filter(Boolean));

/** What a link asks for ({ room } | { challenge } | { track } | { race, racer } | { go, room, party, track, cc } | { pad } | { moved }), or null. */
export function parseGameLink(url) {
  let u;
  try { u = new URL(String(url).replace(/^bkart:\/\/open\/?/i, PUBLIC + '/')); } catch { return null; }
  if (!ORIGINS.has(u.origin) || u.username || u.password) return null;
  const target = destination(u);
  const lang = languageTag(u.searchParams.get('lang'));
  if (!lang) return target;
  if (!target && !/^\/(play\/?)?$/.test(u.pathname)) return null;
  return { ...target, lang };
}

function destination(u) {
  const path = u.pathname, screen = screenIn(u.searchParams);
  if (/^\/?(play\/?)?$/.test(path)) {
    if (u.hash.startsWith(MARK) && u.hash.length > MARK.length) return { moved: u.hash.slice(MARK.length) };
    const go = goLink(u.searchParams);
    if (go) return go;
    const room = roomIn(u.searchParams);
    if (room) { const how = howIn(u.searchParams); return { room, ...(how && { how }), ...(screen && { screen }) }; }
    const c = u.searchParams.get('c') || '';
    if (CHALLENGE_RE.test(c)) return { challenge: c };
    const race = KNOWN.tracks.find(id => id === u.searchParams.get('race')), racer = KNOWN.racers.find(id => id === u.searchParams.get('racer'));
    return race || racer ? { race, racer } : null;
  }
  if (path.startsWith('/r/')) { const room = roomOf(u.href); return room ? { room, ...(screen && { screen }) } : null; }
  if (/^\/pad\/?$/.test(path)) { const pad = u.hash.slice(1).toUpperCase(); return ROOM_RE.test(pad) ? { pad } : null; }   // this phone as a controller for another screen
  let m = /^\/s\/([^/]+)\/?$/.exec(path);
  if (m) return CHALLENGE_RE.test(m[1]) ? { challenge: m[1] } : null;
  m = /^\/t\/([^/]+)\/?$/.exec(path);
  if (m) return TRACKS.some(t => t.id === m[1]) ? { track: m[1] } : null;   // listed tracks only (never the lab)
  return null;
}

/** The results of a local race: a Quick Race's over the podium, a time trial's, a cup race's, or a cup's final
    standings (or a screen opened from one of them). */
const RESULTS = new Set(['results', 'cupResults']);
/** A place the player asked the app for (its icon menu, Siri) may leave the results of a race that is over and saved. */
const leavesResults = (app, link) => !!link.go && !app.online?.room && (!app.gp || app.menus.screen?.spec.name === 'cupResults');
const onResults = M => RESULTS.has(M.screen?.spec.name) || M.stack.some(x => RESULTS.has(x.name));

/** A link waits while it would take the player out of something under way. Every link waits while a race is on (or a
    screen is changing) and while the player is in an online room (the room's own messages own those screens, and only
    the room's Back leaves it). Links that change screens also wait while a race's scene or its results are up, so a
    cup is never ended and results never vanish under the player, and while "Bring in your progress?" asks; progress
    from a browser opens over results. */
function busy(app, link) {
  const s = app.session, M = app.menus;
  // A controller covers a still-mounted menu. Only another controller link can act on it.
  if (app.pad || !M.visible || app.online?.room) return true;
  if (s && !app.attract && (!!s.net || s.race?.state !== 'done')) return true;
  if (link.lang && link.sourceUrl) return !!app.gp || (!!s && !app.attract) || onResults(M) || M.screen?.spec.name === 'bringProgress';
  if (leavesResults(app, link)) return !!s && !app.attract;   // (hold leaves the finished race first)
  return !link.moved && ((!!s && !app.attract) || onResults(M) || M.screen?.spec.name === 'bringProgress');
}

let held = null;   // the interval that looks for the end of the race while a link waits
/** Keep a link for later: the latest progress link, and apart from it the latest link that changes screens. The
    progress question goes first when both wait (the other waits for its answer). */
function hold(app, link) {
  if (link.moved) app.pendingMoved = link; else app.pendingLink = link;
  if (held) return;
  held = setInterval(() => {
    if (app.pendingLink?.go && !app.pendingLink.lang && !step(app, app.pendingLink)) app.pendingLink = null;
    const next = [app.pendingMoved, app.pendingLink].find(l => l && !busy(app, l));
    if (next === app.pendingMoved) app.pendingMoved = null; else if (next) app.pendingLink = null;
    if (!app.pendingLink && !app.pendingMoved) { clearInterval(held); held = null; }
    if (next) routeLink(app, next);
  }, 400);
}

const GO_MS = 120000;
/** A ?go= link that waits. The player asked for it just now, so a race pauses, and they see what stands in the way; going
    on with the race is their answer, and so is leaving the link alone. A race that is over makes way. False: forget it. */
function step(app, link) {
  const s = app.session, M = app.menus;
  link.at ||= Date.now();
  if (Date.now() - link.at > GO_MS) return false;
  if (app.pad || !s || app.attract || app.wipe?.active) return true;
  if (s.race?.state === 'done' && !s.net) { if (M.visible && leavesResults(app, link)) app.quitToMenu(); return true; }
  if (M.visible) link.asked = true;                       // paused already
  else if (link.asked) return false;                      // resumed
  else if (s.phase === 'racing') { link.asked = true; app.pause(); }
  return true;
}

/** A challenge is kept by the server, and it cannot be reached: say so on the main menu. */
function unreachable(app) {
  const M = app.menus;
  if (M.screen?.spec.name === 'linkUnreachable') return;   // the same link again: one screen, so Back still leaves it
  if (M.screen?.spec.name === 'title') M.reset('main');
  M.open('linkUnreachable');
}

/** Take the game to what a parsed link asks for. Returns true if it was handled (or held for after the race). */
export function routeLink(app, link) {
  if (!app || !link || typeof link !== 'object') return false;
  if (P.multiplayerRestricted && (link.room || ['friends', 'create', 'join', 'find', 'online'].includes(link.go))) return false;
  if (link.lang) {
    // A warm link may need all sign textures, typefaces, UI, and audio rebuilt.
    // Wait for a safe menu first. Keep the entire destination in this history
    // entry for one reload, never in the address, save, or language preference.
    const { lang, sourceUrl, ...target } = link;
    if (lang !== requestedLanguage && sourceUrl) {
      if (busy(app, link)) {
        hold(app, link);
        return true;
      }
      try {
        history.replaceState({ ...history.state, bkLanguageLink: sourceUrl }, '');
        location.reload();
        return true;
      } catch { /* A restricted web view can still open the original destination. */ }
    }
    link = target;
    if (!Object.keys(link).length) {
      if (app.menus.screen?.spec.name === 'title') app.menus.reset('main');
      return true;
    }
  }
  if (!link.moved) app.checkingChallenge = null;   // a later destination supersedes a pending challenge
  if (link.room && app.online?.room?.code === link.room) return true;   // the room the player is in already
  // a room with friends is open already, or is being looked at: nothing to open
  if (['friends', 'create'].includes(link.go) && app.online?.room && !app.online.room.public && (!link.party || app.online.party === link.party)) return true;
  if (link.pad && app.openPad?.(link.pad)) return true;
  if (busy(app, link)) { hold(app, link); return true; }
  const M = app.menus;
  if (link.moved) {
    // checked before anything shows: a damaged or empty link shows nothing; nothing is written before the player says so
    const peek = importMoved(null, link.moved, KNOWN);
    if (!peek.ok || !M.s_bringProgress) return false;
    if (!peek.records && !peek.trophies && !peek.races) return false;   // nothing the question could name (a ghost comes only with its record)
    if (!movedChanges(app.save, link.moved, KNOWN)) return false;     // all of it is in this save already: no question
    M.open('bringProgress', { packed: link.moved, ...peek });
    return true;
  }
  if (link.go) {
    app.titleOffers();
    goTo(app, link);
    return true;
  }
  if (link.room) {
    // straight in: the title's tap is a browser's, for its sound
    app.titleOffers();
    if (M.screen?.spec.name === 'title') M.reset('main');
    app.goOnline({ room: link.room, ...(link.screen && { screen:link.screen }), ...(link.how && { how: link.how }) });
    return true;
  }
  if (link.challenge) {
    // Both outcomes return through the busy check. A slow failure must not open an
    // error panel over a race or a room that began while we waited for the answer.
    if (!link.checked) {
      app.checkingChallenge = link;
      app.checkOnline().then(state => {
        if (app.checkingChallenge === link) routeLink(app, { ...link, checked: state });
      });
      return true;
    }
    if (link.checked === 'down') { unreachable(app); return true; }
    // the title shows the challenge and its tap races it (src/ui/menus.js s_title)
    app.titleOffers({ c: link.challenge });
    M.reset('title');
    return true;
  }
  if (link.track) {
    app.titleOffers();
    app.flow = { mode: 'vs', players: 1, devices: ['any'] };
    app.save.data.last.track = link.track; app.save.write();
    M.reset('main'); M.open('racers', { player: 0 });
    return true;
  }
  if (link.race || link.racer) {   // as src/main.js reads them
    app.titleOffers();
    app.flow = { mode: 'vs', players: 1, devices: ['any'], track: link.race };
    M.reset('main'); M.open('racers', { player: 0, current: link.racer });
    return true;
  }
  return false;
}

let started = false;
// A native launch can select a pack before any game artwork is built. Treat
// history.state as untrusted and revalidate it just like a fresh system link.
const replay = P.native && typeof history !== 'undefined' && history.state?.bkLanguageLink;
const launchUrl = typeof replay === 'string' && parseGameLink(replay)?.lang ? replay : shell?.launchUrl;
export const launchLanguage = typeof launchUrl === 'string' ? parseGameLink(launchUrl)?.lang : undefined;
/** Once the title is up (src/main.js): take the launch link, every link that arrived during
    boot (platform.js keeps them until this listens), and each one after. Once per page. */
export function startLinks(app) {
  if (started || !P.native) return;
  started = true;
  const take = (url, launch = false) => {
    const link = parseGameLink(url);
    if (!link) return;
    // A warm link belongs to the current visit. Only a launch can establish its origin.
    const route = link.room ? 'room' : link.challenge ? 'challenge' : link.pad ? 'pad'
      : link.go ? 'shortcut' : link.track || link.race || link.racer ? 'tracklink' : 'app';
    linkOpened(url, launch ? route : undefined);
    // Pass the URL to the reload path only on a newly delivered link.
    // A failed download on startup must never cause a reload loop.
    if (link.lang && !launch) link.sourceUrl = url;
    routeLink(app, link);
  };
  const here = new URL(location.href);
  if (here.hash.startsWith(MARK)) {   // progress in this page's own address (src/moved.js leaves it to the game in an app)
    const packed = here.hash.slice(MARK.length);
    history.replaceState(history.state, '', location.pathname + location.search);
    routeLink(app, { moved: packed });
  }
  if (replay) {
    const { bkLanguageLink, ...state } = history.state;
    history.replaceState(state, '');
  }
  if (typeof launchUrl === 'string' && launchUrl) take(launchUrl, true);
  P.on('link', d => take(d.url));
}
