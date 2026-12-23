/* What playing on a TV tells the tally (src/core/tally.js): that a TV is there, each move to it and how it went, each time
   on it and how that ended, and how the two guides were used. The fields are listed in docs/analytics.md.

   The app says what happened ('display.changed'), and why where it can tell. An app from before it could sends less, and
   then the reason stays out: a TV that is gone may have been unplugged, or the phone was only locked. The words from the app
   are fixed codes, and anything else is dropped: the name of a TV must never get this far. In a browser none of this ever
   starts. */
import { track, context, recording, inFront, upFor, onVisit, whenEnding } from '../core/tally.js';
import { onTv } from '../core/flight.js';
import P from '../platform/platform.js';

const LAUNCH_MS = 5000;      // a TV that is there this soon after the start was connected before it
const FLICKER_MS = 2000;     // gone and back within this is the same connection: a screen does that while it settles
const LATE_MS = 3000;        // the app's word on a move that the page has given up on by itself
const LOCK_MS = 5000;        // a phone that is being locked looks like a lost TV at first
const RETURN_MS = 10000;     // the player is back in the app: a TV that went with it is there again by now
const IDLE_MS = 45000, TICK_MS = 1000, SLEPT_MS = 10000;
const DROPS = 3;             // the TV lost this often in one visit is a problem of its own
const MOST = 30;             // times on the TV, and TVs found, that one visit tells of: a loose cable can go on and off all night
const words = list => { const all = new Set(list.split(' ')); return v => (all.has(v) ? v : undefined); };
const linkOf = words('cable airplay miracast cast other'), byOf = words('auto player');
const failOf = words('no_scene no_window no_move controller gone not_ready'), homeOf = words('play_here game lost closed controller background page_ended');
const stepOf = words('found gone resized asked auto ready opening open moved home front behind timeout refused controller page_ended');
const stepsOf = list => (Array.isArray(list) ? list.slice(-20).filter(s => Array.isArray(s) && Number.isFinite(s[0]) && stepOf(s[1])).map(([ms, code]) => [Math.round(ms), code]) : undefined);
const now = () => Date.now(), whole = v => (Number.isFinite(v) && v > 0 ? Math.round(v) : undefined), secs = since => Math.round((now() - since) / 1000);

let app = null;
let there = false, told = false, goneAt = -Infinity, tv = {}, link;   // the TV that is connected, or was last
let held = null;             // a TV that was lost, until it is clear that the phone was not just locked (home)
let behind = false, put = false, cameBack = 0;   // the app has left the screen; and it took the TV along, which an iPhone does: that one was never unplugged
let heard = false;           // a message has come at all
let asked = null;            // the player chose the TV in the guide: { at }, and `over` once the page stopped waiting for it
let stay = null;             // this time on the TV
let tries = 0, finds = 0, lost = 0, lostAt = 0;   // in this visit

/** The game is on a TV at this moment (undefined when not, so that it stays out of the details). */
export const onTV = () => P.display.using === 'external' || undefined;
const racing = () => !!app?.session && !app.attract && app.session.race?.state !== 'done';
const screen = () => app?.menus?.screen?.spec.name || (racing() ? 'race' : undefined);
const controls = () => (P.display.handset ? 'handset' : 'pad');

/** A TV is told of once each time it is connected. */
function look() {
  if (!there || told || !recording()) return;
  told = true;
  if (++finds > MOST) return;
  track('tv_found', { ...tv, link, screen: screen(), racing: racing(), launch: upFor() < LAUNCH_MS });
}

function changed(d) {
  const ext = P.display.external, away = !!onTV(), first = !heard;
  heard = true;
  if (asked?.over && now() - asked.over > LATE_MS) asked = null;
  if (ext && !there) settle('lost');
  if (ext) {
    const same = there || now() - goneAt <= FLICKER_MS || (put && (behind || now() - cameBack <= RETURN_MS));
    if (!same) { told = false; link = undefined; }
    there = true; put = false; tv = { w: whole(ext.w), h: whole(ext.h), hz: whole(ext.hz) }; link = linkOf(d.link) || link;
  } else if (there) { there = false; put = behind; goneAt = now(); }
  if (!recording()) return;
  look();
  const was = stay;
  if (stay && !away) home(d);
  if (d.failed || (asked && !asked.over && !there)) failed(d, was);
  if (away && !stay) begin(d, first && !d.by);
  else if (stay) { Object.assign(stay.tv, tv, { link }); onTv(stay.tv); }
}

/** The game is on the TV. `again`: it was there already when this page was loaded, which is no move. */
function begin(d, again = false) {
  const t = now(), by = again ? undefined : byOf(d.by) || (asked ? 'player' : 'auto');
  if (!again) tries++;
  const mute = tries > MOST;
  if (!mute) track('tv_on', { by, ms: Number.isFinite(d.ms) ? Math.max(0, Math.round(d.ms)) : asked ? t - asked.at : undefined,
    ...tv, link, controls: controls(), racing: racing(), nth: again ? undefined : tries, again: again || undefined });
  context({ tv: true });
  stay = { by, nth: tries, tv: { ...tv, link }, seconds: 0, at: t, quiet: t, races: 0, finished: 0, first: null, mute, idle: mute, timer: setInterval(tick, TICK_MS) };
  asked = null;
  onTv(stay.tv);
  // the visit can be over while the game stays there: then nobody can say more than that
  if (!mute) whenEnding((over, visit) => { const last = ['tv_off', ending(visit ? undefined : 'page_ended')]; if (over) close(); return last; });
}
function close() {
  clearInterval(stay?.timer); stay = null;
  onTv(null); whenEnding(null);
}
function ending(why, steps) {
  clock();
  return { why, seconds: Math.round(stay.seconds), races: stay.races, finished: stay.finished, first_input: stay.first, racing: racing(), link: stay.tv.link, steps };
}

/** The game is on the phone again. Locking a phone turns a TV off as well, up to two seconds before the app hears that it is off
    the screen, and an iPhone brings the app to the front once more in between. So every loss waits for what comes next, and one
    that ends with the phone locked or the app left was none. */
function home(d) {
  const why = homeOf(d.why), said = ending(why, why === 'lost' || why === 'closed' ? stepsOf(d.steps) : undefined), { mute } = stay;
  close();
  held = { said, mute, at: now() };
  if (why !== 'lost') return settle(why);
  if (behind) return settle('background');
  held.timer = setTimeout(() => settle('lost'), LOCK_MS);
  whenEnding(over => { const last = ['tv_off', held.said]; if (over) drop(); return last; });
}
function drop() { clearTimeout(held?.timer); held = null; }
/** What the held ending was. */
function settle(why) {
  if (!held) return;
  const { said, mute, at, timer } = held;
  drop();
  if (timer) whenEnding(null);
  if (!mute) track('tv_off', why === said.why ? said : { ...said, why, steps: undefined }, at);
  if (why !== 'lost') return;
  if (!lost++) lostAt = at;
  if (lost === DROPS) track('tv_drops', { times: lost, seconds: Math.round((at - lostAt) / 1000), link: said.link, steps: said.steps });
}

/** A move that did not work. `was`: the game had been on the TV, and came back because the controller on the phone failed. */
function failed(d, was) {
  const mine = asked, by = byOf(d.by) || (was ? was.by : mine ? 'player' : 'auto');
  asked = null;
  if (mine?.over && by === 'player') return;   // told already
  if (!was) tries++;
  const why = failOf(d.why) || 'unknown', known = there || why !== 'not_ready';   // with no TV there, it is not the last one's fault
  track('tv_fail', { why, by, ms: Number.isFinite(d.ms) ? Math.max(0, Math.round(d.ms)) : mine ? now() - mine.at : undefined,
    w: known ? tv.w : undefined, h: known ? tv.h : undefined, link: known ? link : undefined, steps: stepsOf(d.steps), nth: was?.nth ?? tries });
}

/* The guide's part (src/ui/play-on-tv.js): the player chose the TV; the page stopped waiting for it; the player called it off. */
export function tvAsked() { asked = { at: now() }; }
export function tvGaveUp() { const { at } = asked || {}; failed({}); asked = { at, over: now() }; }
export function tvCalledOff() { asked = null; }

/** The time on the TV, without the time the game was off the screen. */
function clock() {
  const t = now();
  if (inFront()) stay.seconds += Math.min(Math.max(0, t - stay.at), SLEPT_MS) / 1000;
  stay.at = t;
}
function tick() {
  try {
    clock();
    if (!inFront() || !app?.menus?.visible) stay.quiet = stay.at;   // nothing is waiting for the player
    else if (!stay.idle && stay.at - stay.quiet >= IDLE_MS) { stay.idle = true; track('tv_idle', { screen: screen(), controls: controls() }); }
  } catch { /* never the game's problem */ }
}
/** The player did something: that, and never what. */
function pressed() {
  if (!stay) return;
  stay.quiet = now();
  if (stay.first === null) { clock(); stay.first = Math.round(stay.seconds * 10) / 10; }
}

/** From the race's own tally: races begun on the TV, and those finished there, wherever they began. */
export function raceBegan() { if (stay) stay.races++; }
export function raceEnded(outcome) { if (stay && outcome === 'finished') stay.finished++; }

/** One look at a guide: 'tv' or 'together', opened from the screen `from`. */
export function guideTally(guide, from) {
  const at = now(), tabs = [];
  let did = 'none';
  return {
    tab(id) { if (tabs.at(-1) !== id && tabs.length < 8) tabs.push(id); },
    did(what) { did = what; },
    close() { track('guide_close', { guide, from, tabs, seconds: secs(at), tv: there || goneAt >= at, did }); },
  };
}

// Listening begins with the module: the app says where the game is as soon as the page says hello, before there is an App.
P.on('display', d => { try { changed(d); } catch { /* never the game's problem */ } });
P.on('pause', d => {
  if (d.reason !== 'background') return;
  behind = true; settle('background');
  if (!there && now() - goneAt < FLICKER_MS) put = true;
});
P.on('resume', d => { if (d.reason === 'background') { behind = false; cameBack = now(); } });
P.on('displayInput', d => { if (d.action ? d.action !== 'mirror' : d.steer || d.gas || d.brake || d.fire) pressed(); });
onVisit(same => {
  if (same) settle('lost'); else drop();
  tries = finds = lost = 0; told = false;
  if (!there) { put = false; link = undefined; }
  if (!same) asked = null;   // statistics were turned on or off: nothing from before counts
  if (stay) close();
  look();
  if (recording() && onTV()) begin({}, true);   // a game that is on a TV now starts from here
});

/** The game itself, once there is one (src/game/app.js). */
export function tvTally(game) {
  app = game;
  if (!P.native) return;
  const { onAnyInput } = game.input;
  game.input.onAnyInput = () => { pressed(); onAnyInput?.(); };   // a gamepad's or a keyboard's first moment of each press
}
