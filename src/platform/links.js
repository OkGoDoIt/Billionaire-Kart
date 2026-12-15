/* Links into the game inside an app (architecture 5.6): a room link, a friend's challenge (/?c=<id> or /s/<id>), a
   shared track (/t/<id>/), the online hub (?go=online), and progress brought from a browser (#moved=). They arrive as
   the app's launch link (BKShell.launchUrl, handled once after the title is up) or as link.open while the game runs.
   Loaded only inside an app (src/main.js); a browser reads its own address as it always has.

   A link never interrupts a race, its results, a cup, or an online room: one that arrives then is held (busy, hold), and
   taken once the player is back in the menus. Imports nothing from the game or its screens: it
   drives them through the App it is given. */
import P from './platform.js';
import { shell } from './bridge.js';
import { importMoved, movedChanges } from './store.js';
import { TRACKS } from '../content/tracks.js';
import { RACERS } from '../content/racers.js';

/* The room code's letters, as src/ui/install.js ROOM_RE has them (this layer imports nothing from src/ui/). */
const ROOM_RE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
const CHALLENGE_RE = /^[A-Za-z0-9]{10,16}$/;
const MARK = '#moved=';
/** The ids a #moved= link may name: listed tracks (its ghosts) and racers (its racer counts). */
const KNOWN = { tracks: TRACKS.map(t => t.id), racers: RACERS.map(r => r.id) };
/** The origins a link may name: the app's live origin (a local server in a debug build) and the public site. */
const ORIGINS = new Set([P.liveOrigin, 'https://billionaire-kart.okgodoit.com'].filter(Boolean));

/** What a link asks for ({ room } | { challenge } | { track } | { go: 'online' } | { moved }), or null. */
export function parseGameLink(url) {
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  if (!ORIGINS.has(u.origin)) return null;
  const path = u.pathname;
  if (path === '/' || path === '') {
    if (u.hash.startsWith(MARK) && u.hash.length > MARK.length) return { moved: u.hash.slice(MARK.length) };
    const room = (u.searchParams.get('room') || '').trim().toUpperCase();
    if (ROOM_RE.test(room)) return { room };
    const c = u.searchParams.get('c') || '';
    if (CHALLENGE_RE.test(c)) return { challenge: c };
    if (u.searchParams.get('go') === 'online') return { go: 'online' };
    return null;
  }
  let m = /^\/s\/([^/]+)\/?$/.exec(path);
  if (m) return CHALLENGE_RE.test(m[1]) ? { challenge: m[1] } : null;
  m = /^\/t\/([^/]+)\/?$/.exec(path);
  if (m) return TRACKS.some(t => t.id === m[1]) ? { track: m[1] } : null;   // listed tracks only (never the lab)
  return null;
}

/** The results of a local race: a Quick Race's over the podium, a time trial's, a cup race's, or a cup's final
    standings (or a screen opened from one of them). */
const RESULTS = new Set(['results', 'cupResults']);
const onResults = M => RESULTS.has(M.screen?.spec.name) || M.stack.some(x => RESULTS.has(x.name));

/** A link waits while it would take the player out of something under way. Every link waits while a race is on (or a
    screen is changing) and while the player is in an online room (the room's own messages own those screens, and only
    the room's Back leaves it). Links that change screens also wait while a race's scene or its results are up, so a
    cup is never ended and results never vanish under the player, and while "Bring in your progress?" asks; progress
    from a browser opens over results. */
function busy(app, link) {
  const s = app.session, M = app.menus;
  if (!M.visible || app.online?.room) return true;
  if (s && !app.attract && (!!s.net || s.race?.state !== 'done')) return true;
  return !link.moved && ((!!s && !app.attract) || onResults(M) || M.screen?.spec.name === 'bringProgress');
}

let held = null;   // the interval that looks for the end of the race while a link waits
/** Keep a link for later: the latest progress link, and apart from it the latest link that changes screens. The
    progress question goes first when both wait (the other waits for its answer). */
function hold(app, link) {
  if (link.moved) app.pendingMoved = link; else app.pendingLink = link;
  if (held) return;
  held = setInterval(() => {
    const next = [app.pendingMoved, app.pendingLink].find(l => l && !busy(app, l));
    if (next === app.pendingMoved) app.pendingMoved = null; else if (next) app.pendingLink = null;
    if (!app.pendingLink && !app.pendingMoved) { clearInterval(held); held = null; }
    if (next) routeLink(app, next);
  }, 400);
}

/** The link needs the race server, and this is the bundled copy, which has none: say so on the main menu. */
function unreachable(app) {
  const M = app.menus;
  if (M.screen?.spec.name === 'linkUnreachable') return;   // the same link again: one screen, so Back still leaves it
  if (M.screen?.spec.name === 'title') M.reset('main');
  M.open('linkUnreachable');
}

/** A room or challenge link on the bundled copy: when the app can load the live game with it (amendment 11), go back to
    the main menu and ask for that, once; the app takes it only from the title or the main menu. If the live game turns
    out to be gone (the app says so), or the app cannot take a link, say the server cannot be reached. */
function viaLive(app, link) {
  if (!P.liveAvailable || !P.has('liveLink')) { unreachable(app); return; }
  const M = app.menus;
  if (M.screen?.spec.name !== 'main' || M.stack.length) M.reset('main');
  const url = new URL(link.room ? `/?room=${link.room}` : `/?c=${link.challenge}`, P.liveOrigin).href;
  P.goLive('title', url);
  let timer = 0;
  const stop = P.on('liveAvailable', () => {
    stop(); clearTimeout(timer);
    if (!P.liveAvailable && M.screen?.spec.name === 'main' && !M.stack.length) unreachable(app);
  });
  timer = setTimeout(stop, 20000);
}

/** Take the game to what a parsed link asks for. Returns true if it was handled (or held for after the race). */
export function routeLink(app, link) {
  if (!app || !link || typeof link !== 'object') return false;
  if (link.room && app.online?.room?.code === link.room) return true;   // the room the player is in already
  if (busy(app, link)) { hold(app, link); return true; }
  const M = app.menus, bundled = P.mode === 'bundled';
  if (link.moved) {
    // checked before anything shows: a damaged or empty link shows nothing; nothing is written before the player says so
    const peek = importMoved(null, link.moved, KNOWN);
    if (!peek.ok || !M.s_bringProgress) return false;
    if (!peek.records && !peek.trophies && !peek.races) return false;   // nothing the question could name (a ghost comes only with its record)
    if (!movedChanges(app.save, link.moved, KNOWN)) return false;     // all of it is in this save already: no question
    M.open('bringProgress', { packed: link.moved, ...peek });
    return true;
  }
  if (link.room) {
    if (bundled) { viaLive(app, link); return true; }
    app.openRoomLink(link.room);
    return true;
  }
  if (link.challenge) {
    if (bundled) { viaLive(app, link); return true; }
    // the title shows the challenge and its tap races it (src/ui/menus.js s_title)
    const u = new URL(location.href);
    u.searchParams.delete('room'); u.searchParams.set('c', link.challenge);
    history.replaceState(history.state, '', u);
    app.challengeAsk = null;
    M.reset('title');
    return true;
  }
  if (link.track) {
    app.flow = { mode: 'vs', players: 1, devices: ['any'] };
    app.save.data.last.track = link.track; app.save.write();
    M.reset('main'); M.open('racers', { player: 0 });
    return true;
  }
  if (link.go === 'online') {
    if (bundled) { if (P.liveAvailable) P.goLive('online'); else unreachable(app); return true; }
    if (M.screen?.spec.name === 'title') M.reset('main');
    app.goOnline();
    return true;
  }
  return false;
}

let started = false;
/** Once the title is up (src/main.js): take the launch link, a ?go=online the app loaded this page with, every link
    that arrived during boot (platform.js keeps them until this listens), and each one after. Once per page. */
export function startLinks(app) {
  if (started || !P.native) return;
  started = true;
  const take = url => { const link = parseGameLink(url); if (link) routeLink(app, link); };
  const here = new URL(location.href);
  if (here.searchParams.get('go') === 'online') {
    here.searchParams.delete('go');
    history.replaceState(history.state, '', here.pathname + here.search + here.hash);
    routeLink(app, { go: 'online' });
  }
  if (here.hash.startsWith(MARK)) {   // progress in this page's own address (src/moved.js leaves it to the game in an app)
    const packed = here.hash.slice(MARK.length);
    history.replaceState(history.state, '', location.pathname + location.search);
    routeLink(app, { moved: packed });
  }
  if (typeof shell?.launchUrl === 'string' && shell.launchUrl) take(shell.launchUrl);
  P.on('link', d => take(d.url));
}
