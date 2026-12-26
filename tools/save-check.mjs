/* Saved data survives anything stored (#351): the save is read field by field, so a damaged, old, or hand-made
   save loads with defaults where it does not fit, and every writer (recordRace, recordCup, the menus, the driving
   guide, the online name) works on it afterwards. The #moved= import from the old address (src/moved.js) is all or
   nothing: a damaged fragment writes nothing, and a good one merges records without trusting their shapes.
   Run: node tools/save-check.mjs (fast, no browser). Exits non-zero on any failure. */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const store = new Map();
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), key: i => [...store.keys()][i] ?? null, get length() { return store.size; } };
const { Save, cleanSave } = await import('../src/core/save.js');
const { CLASSES } = await import('../src/race/kart.js');
const KEY = 'billionaire-kart-v2';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); };
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const count = v => Number.isInteger(v) && v >= 0;

/** Everything the game later assumes about a loaded save. Returns the first broken assumption, or ''. */
function shapeProblem(d) {
  if (!isObj(d)) return 'not an object';
  const S = d.settings, L = d.last;
  if (!isObj(S)) return 'settings';
  for (const k of ['music', 'sfx']) if (!(Number.isFinite(S[k]) && S[k] >= 0 && S[k] <= 1)) return 'settings.' + k;
  for (const k of ['shake', 'autoGo', 'gasLeft', 'tilt', 'autoTrick', 'flickTrick', 'motionAsked', 'smartSteer', 'touchSteer', 'hudMap', 'nearby']) if (typeof S[k] !== 'boolean') return 'settings.' + k;
  if (!['auto', 'low', 'medium', 'high', 'ultra'].includes(S.quality)) return 'settings.quality';
  if (!['auto', 'km/h', 'mph'].includes(S.speedUnit)) return 'settings.speedUnit';
  if (!['both', 'stick', 'dpad'].includes(S.padSteer)) return 'settings.padSteer';
  if (S.padBinds !== null && !isObj(S.padBinds)) return 'settings.padBinds';
  if (!isObj(L) || !Array.isArray(L.racer) || L.racer.length !== 4 || !L.racer.every(r => typeof r === 'string')) return 'last.racer';
  if (!CLASSES[L.cc] || !CLASSES[L.trialCc]) return 'last.cc';
  if (!['easy', 'normal', 'hard'].includes(L.level)) return 'last.level';
  if (typeof L.cup !== 'string' || typeof L.track !== 'string') return 'last.cup/track';
  if (!isObj(d.stats) || !['races', 'wins', 'coins', 'hitsGiven', 'hitsTaken'].every(k => count(d.stats[k]))) return 'stats';
  if (!isObj(d.best) || !Object.values(d.best).every(b => isObj(b) && (b.race === undefined || (Number.isFinite(b.race) && b.race > 0)) && (b.lap === undefined || (Number.isFinite(b.lap) && b.lap > 0)))) return 'best';
  if (!isObj(d.trophies) || !Object.values(d.trophies).every(t => isObj(t) && Number.isInteger(t.rank) && t.rank >= 1 && count(t.points) && count(t.stars) && t.stars <= 3)) return 'trophies';
  if (!isObj(d.drivingGuide) || !Object.values(d.drivingGuide).every(p => isObj(p) && Object.values(p).every(l => isObj(l) && typeof l.binding === 'string' && count(l.uses) && count(l.shows)))) return 'drivingGuide';
  if (d.online !== undefined && !(isObj(d.online) && (d.online.name === undefined || typeof d.online.name === 'string'))) return 'online';   // online.js reads online?.name || ''
  return '';
}

/* ---------- the "old copy": cleanSave exactly as it was before unknown data was carried through ---------- */
const { OLD } = await import('./save-fixture.mjs');
const canon = v => JSON.stringify(v, (k, x) => (isObj(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
/** `v` cut down to the keys `shape` has, at every depth: the part of a new load the old cleaner knows about. */
const project = (v, shape) => (isObj(v) && isObj(shape) ? Object.fromEntries(Object.keys(shape).filter(k => k in v).map(k => [k, project(v[k], shape[k])])) : v);
/** What Save's constructor hands cleanSave for this stored string. */
const stored = raw => { if (raw === null) return null; if (typeof raw !== 'string') return JSON.parse(JSON.stringify(raw)); try { return JSON.parse(raw); } catch { return null; } };

/** Every writer the game has, as it calls them. Throws if any of them would. */
function writeAll(save) {
  save.recordRace('silicon-valley', 150, 83.2, 27.1, 'elon', true);
  save.recordRace('silicon-valley', 'tt:150', 81.9, 26.4, 'sam', false);
  save.recordRace('davos', 100, Infinity, NaN, 'zuck', false);                     // a race with no finish time
  save.recordCup('seed', 150, 1, 60, 3);
  save.set('music', 0.4);
  const d = save.data, S = save.settings;
  S.music = Math.round(Math.min(1, Math.max(0, S.music + 0.1)) * 100) / 100;         // the Options slider
  d.last.racer[0] = 'bezos'; d.last.cc = 200; d.last.level = 'hard'; d.last.cup = 'seed'; d.last.track = 'davos'; d.last.trialCc = 50;
  const st = d.stats; st.coins += 7; st.hitsGiven += 2; st.hitsTaken += 1;        // App#_finishRace
  const profile = d.drivingGuide.kb ||= {};                                        // DrivingGuide#lesson / #learned
  if (profile.drift?.binding !== 'Space') profile.drift = { binding: 'Space', uses: 0, shows: 0 };
  profile.drift.uses++; profile.drift.shows++;
  save.roomName = 'Pat';                                                           // room-name.js
  save.write();
  return [save.bestFor('silicon-valley', 150), save.trophy('seed', 150)];
}

const huge = 'x'.repeat(200000);
const SHAPES = {
  'nothing stored': null,
  'not JSON': '{"settings": {',
  'null': 'null', 'a number': '42', 'a string': '"x"', 'an array': '[1,2,3]', 'true': 'true',
  'stats: null': { stats: null }, 'stats: "x"': { stats: 'x' }, 'stats: []': { stats: [] },
  'stats with bad numbers': { stats: { races: 'many', wins: -4, coins: 1e400, hitsGiven: null, hitsTaken: [3] } },
  'every section null': { settings: null, last: null, trophies: null, best: null, stats: null, drivingGuide: null, online: null },
  'every section a string': { settings: 'x', last: 'x', trophies: 'x', best: 'x', stats: 'x', drivingGuide: 'x', online: 'x' },
  'every section an array': { settings: [], last: [], trophies: [], best: [], stats: [], drivingGuide: [], online: [] },
  'settings of the wrong types': { settings: { music: 'loud', sfx: 7, quality: huge, shake: 'yes', tilt: 1, gasLeft: 'true', padSteer: 'feet', padBinds: 'A', keyBinds: [] } },
  'last of the wrong types': { last: { racer: 'elon', cc: 999, trialCc: '150', level: 'impossible', cup: 4, track: huge } },
  'last.racer too short and mixed': { last: { racer: ['sam', 7, null] } },
  'best entries of the wrong shapes': { best: { 'silicon-valley:150': 'fast', 'davos:100': { race: -3, lap: 'x', racer: 9 }, 'a:1': null, 'b:2': [1], [huge]: { race: 50 } } },
  'trophies of the wrong shapes': { trophies: { 'seed:150': { rank: 0 }, 'x:1': { rank: 'first' }, 'y:2': 'gold', 'z:3': { rank: 2, points: 'lots', stars: 99 } } },
  'drivingGuide of the wrong shapes': { drivingGuide: { kb: 5, pad0xbox: { drift: 'Space', item: { binding: 9 } }, kb1: [] } },
  'online.name too long': { online: { name: huge } },
  'extra keys everywhere': { zzz: 1, settings: { zzz: { deep: 1 } }, stats: { zzz: 5, races: 3 }, last: { zzz: [] } },
  'an old save (v1 shape, no new sections)': { settings: { music: 0.5 }, best: { 'silicon-valley:tt': { race: 90.5, lap: 30.1, racer: 'elon' } }, stats: { races: 12, wins: 3 } },
  // saved before #351 (11 to 19 Nov 2026), when the load kept every stored name: retired names are still in them
  'a save from before #351, with retired names': { settings: { music: 0.6, sfx: 0.9, quality: 'auto', shake: true, autoGas: true, tilt: false, autoTrick: false, smartSteer: false, hudMap: true }, last: { racer: ['elon', 'sam', 'zuck', 'bezos'], cc: 150, level: 'normal', cup: 'seed', track: 'davos' }, trophies: { 'seed:150': { rank: 2, points: 40, stars: 1 } }, best: { 'davos:150': { race: 88.5, lap: 28.25, racer: 'elon' } }, stats: { races: 7, wins: 2, coins: 30, hitsGiven: 5, hitsTaken: 4 }, seenHowTo: true, touchRaces: 3 },
  'online data without a name': { online: { id: 'abc', rating: 1200 } },
  'a prototype-polluting save': JSON.parse('{"__proto__": {"polluted": 1}, "best": {"__proto__": {"race": 1}}, "stats": {"__proto__": {"races": 1}}, "settings": {"__proto__": {"x": 1}}}'),
};

for (const [name, raw] of Object.entries(SHAPES)) {
  store.clear();
  if (raw !== null) store.set(KEY, typeof raw === 'string' ? raw : JSON.stringify(raw));
  let save, problem = '', results;
  try { save = new Save(); problem = shapeProblem(save.data); } catch (e) { problem = 'load threw ' + e.message; }
  ok(!problem, `${name}: loads to a usable save${problem ? ` (${problem})` : ''}`);
  if (!save) continue;
  try { results = writeAll(save); problem = shapeProblem(JSON.parse(store.get(KEY))); } catch (e) { problem = 'a writer threw ' + e.message; }
  ok(!problem, `${name}: every writer works and the result stays usable${problem ? ` (${problem})` : ''}`);
  ok(results?.[0]?.race === 83.2 && results?.[1]?.rank === 1, `${name}: records written and read back`);
  ok(({}).polluted === undefined && ({}).race === undefined && ({}).races === undefined && ({}).x === undefined, `${name}: nothing leaks onto every object`);
}

/* Settings the game has learned since the old copy, with their defaults, in the order cleanSave writes them: a save
   that does not hold one gets its default, which is the only difference from the old copy's result. */
const ADDED = { rumble: true, gasLeft: false, touchSteer: true, touchHandling: 'classic', speedUnit: 'auto' };
const GONE = 'pausePortrait';      // Options: Pause in portrait. A phone held upright races on now; the new setting stands where it stood
const OLD_NOW = x => {
  const d = OLD(x), at = Object.keys(d.settings).indexOf(GONE), e = Object.entries(d.settings);
  const settings = [...e.slice(0, at), ...Object.entries(ADDED), ...e.slice(at + 1)];
  settings.splice(settings.findIndex(([k]) => k === 'hudMap') + 1, 0, ['nearby', true]);
  return { ...d, settings: Object.fromEntries(settings) };
};

store.clear();
const host = new Save();
host.set('nearby', false);
host.set('gasLeft', true);
host.set('touchHandling', 'smooth');
host.set('speedUnit', 'mph');
ok(new Save().settings.touchHandling === 'smooth' && cleanSave({ settings: { touchHandling: 'unknown' } }).settings.touchHandling === 'classic', 'Touch handling persists and unknown choices fall back to Classic');
{
  // every new player is given a steering at random, once, and what they were given stays on record when they choose another
  const { giveSteering } = await import('../src/game/steering-given.js'), { HANDLING } = await import('../src/core/steering.js');
  const kept = store.get(KEY), nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), browser = webdriver => Object.defineProperty(globalThis, 'navigator', { value: { webdriver }, configurable: true });
  const newcomer = (pick, cookie = '') => { store.clear(); globalThis.document = { cookie }; const s = new Save(); giveSteering(s, () => pick); return s; };
  browser(false);
  ok(HANDLING.every((mode, i) => { const { settings } = newcomer((i + .5) / HANDLING.length); return settings.touchHandling === mode && settings.steeringGiven === mode; }), 'A new player can be given each of the steerings');
  newcomer(.99).set('touchHandling', 'smooth');
  const later = new Save(); giveSteering(later, () => 0);
  ok(later.settings.touchHandling === 'smooth' && later.settings.steeringGiven === 'grip', 'Whoever has played keeps their choice, and what they were given stays on record');
  ok(newcomer(0, 'a=1; bk_steering=fixed').settings.touchHandling === 'fixed' && newcomer(0, 'bk_steering=toString').settings.touchHandling === 'classic', 'A browser that forgot the save gives the same steering again');
  store.clear(); store.set(KEY, '{"stats":{"races":4}}'); const old = new Save(); giveSteering(old, () => .99);
  ok(old.settings.touchHandling === 'classic' && !('steeringGiven' in old.settings), 'Players from before the test are left alone');
  browser(true); ok(!('steeringGiven' in newcomer(.99).settings), 'An automated browser keeps the default');
  delete globalThis.document; if (nav) Object.defineProperty(globalThis, 'navigator', nav); store.clear(); store.set(KEY, kept);
}
ok(host.settings.touchSteer && !host.settings.smartSteer, 'Only touch steering is assisted by default');
host.set('touchSteer', false);
host.set('smartSteer', true);
writeAll(host);
ok(!new Save().settings.touchSteer && new Save().settings.smartSteer, 'Touch and controller steering choices survive a reload independently');
ok(new Save().settings.gasLeft === true, 'Left gas pedal survives a race, a settings change, and a reload');
ok(new Save().settings.nearby === false, 'Invited only survives a race, a settings change, and a reload');
ok(new Save().settings.speedUnit === 'mph' && cleanSave({ settings: { speedUnit: 'bogus' } }).settings.speedUnit === 'auto', 'Speed units persist across races and reloads. Unknown units fall back to automatic.');
store.clear();

/* ---------- old saves load exactly as before ---------- */
// Every shape above, and the healthy save below, gives the game the same data the old cleaner gave it; only a save that
// holds fields the game does not know loads differently, and then only by keeping those fields.
const HAS_UNKNOWN = new Set(['extra keys everywhere', 'online data without a name']);
for (const [name, raw] of Object.entries(SHAPES)) {
  const x = stored(raw), now = cleanSave(x), then = OLD_NOW(x);
  if (HAS_UNKNOWN.has(name)) ok(canon(project(now, then)) === canon(then) && canon(OLD_NOW(now)) === canon(then), `${name}: every known field loads as before`);
  else ok(canon(now) === canon(then) && JSON.stringify(now) === JSON.stringify(then), `${name}: loads exactly as before`);
}
{
  const now = cleanSave(SHAPES['extra keys everywhere']);
  ok(now.zzz === 1 && now.settings.zzz === undefined && now.stats.zzz === 5 && now.stats.races === 3 && now.last.zzz.length === 0,
    'extra keys everywhere: the unknown section, stats counter, and field are kept, the object-valued setting is not');
  const retired = cleanSave(SHAPES['a save from before #351, with retired names']);
  ok(!('autoGas' in retired.settings) && !('seenHowTo' in retired) && !('touchRaces' in retired), 'a save from before #351: retired names are dropped, not kept as unknown data');
  ok(canon(cleanSave(SHAPES['online data without a name']).online) === canon({ id: 'abc', rating: 1200 }), 'online data without a name: kept, so a newer copy\'s online data survives before a name is chosen');
}

/* good data is kept as it was */
const good = { settings: { music: 0.3, sfx: 0, quality: 'low', shake: false, padSteer: 'dpad', padBinds: { accelerate: [7] }, keyBinds: { kb: { gas: ['KeyW'] } } }, last: { racer: ['sam', 'zuck', 'elon', 'bill'], cc: 200, trialCc: 50, level: 'hard', cup: 'big-tech', track: 'davos' },
  best: { 'davos:200': { race: 95.25, lap: 30.5, racer: 'sam' }, 'davos:tt:50': { race: 120.75, lap: 39.5, racer: 'sam' } }, trophies: { 'seed:100': { rank: 2, points: 44, stars: 0 } },
  stats: { races: 40, wins: 9, coins: 812, hitsGiven: 77, hitsTaken: 66 }, drivingGuide: { kb: { drift: { binding: 'Space', uses: 3, shows: 2 } } }, online: { name: 'Pat' } };
ok(canon(cleanSave(good)) === canon({ ...good, settings: { ...cleanSave(null).settings, ...good.settings } }), 'a healthy save loads unchanged');
ok(JSON.stringify(cleanSave(good)) === JSON.stringify(OLD_NOW(good)), 'a healthy save loads exactly as the old cleaner loaded it (plus the default of each setting added since)');


/* ---------- the #moved= import (src/moved.js) ---------- */
const MOVED = readFileSync(new URL('../src/moved.js', import.meta.url), 'utf8');
const pack = obj => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** Opens the new address with this fragment over this storage; returns the storage afterwards. */
function arrive(fragment, existing = {}) {
  store.clear(); for (const [k, v] of Object.entries(existing)) store.set(k, v);
  const location = { hostname: 'billionaire-kart.okgodoit.com', hash: '#moved=' + fragment, search: '', pathname: '/' };
  let threw = null;
  try {
    runInNewContext(MOVED, { window: {}, location, localStorage, history: { replaceState: () => { location.hash = ''; } }, atob: s => Buffer.from(s, 'base64').toString('binary'), btoa: s => Buffer.from(s, 'binary').toString('base64'),
      escape, unescape, fetch: () => Promise.reject(new Error('offline')), JSON, Object, Array, Error, isFinite, Math });
  } catch (e) { threw = e; }
  ok(!threw, `moved: ${fragment.slice(0, 24)}… runs without throwing${threw ? ` (${threw.message})` : ''}`);
  ok(location.hash === '', 'moved: the address bar is tidied');
  return Object.fromEntries(store);
}
const mainTheirs = JSON.stringify({ best: { 'davos:150': { race: 80, lap: 25, racer: 'elon' } }, trophies: { 'seed:150': { rank: 1, points: 60, stars: 3 } }, stats: { races: 50, wins: 20 } });
const ghost = JSON.stringify({ racer: 'elon', step: 0.1, time: 80, d: [1, 2, 3] });

let out = arrive(pack({ [KEY]: mainTheirs, [KEY + ':ghost:davos:150']: ghost }));
ok(out[KEY] === mainTheirs && out[KEY + ':ghost:davos:150'] === ghost, 'moved: a good save arrives whole on an empty address');

const before = { [KEY]: JSON.stringify({ settings: { music: 0.2 }, best: { 'davos:150': { race: 85 } }, stats: { races: 60, wins: 'x' } }) };
out = arrive(pack({ [KEY]: mainTheirs, [KEY + ':ghost:davos:150']: '{"cut off' }), before);
ok(JSON.stringify(out) === JSON.stringify(before), 'moved: one damaged entry writes nothing at all');

out = arrive(pack({ [KEY]: mainTheirs }), before);
const merged = JSON.parse(out[KEY]);
ok(merged.settings.music === 0.2 && merged.best['davos:150'].race === 80 && merged.stats.races === 60 && merged.stats.wins === 20 && merged.trophies['seed:150'].rank === 1, 'moved: progress on both addresses keeps these settings and the better of each record');

out = arrive(pack({ [KEY]: JSON.stringify({ best: 'x', trophies: [1], stats: null }) }), { [KEY]: '"not a save"' });
ok(isObj(JSON.parse(out[KEY])), 'moved: an unreadable save here is replaced by the one that came');
ok(!shapeProblem(new Save().data), 'moved: and the game loads it to a usable save');

out = arrive(pack({ [KEY]: '{"__proto__":{"race":1},"best":{"__proto__":{"race":1}},"stats":{"__proto__":5}}' }), before);
ok(({}).race === undefined, 'moved: a prototype-polluting save leaks onto nothing');

for (const junk of ['!!!not-base64', pack('just a string'), pack([1, 2]), pack(null), pack({ [KEY]: 5 }), pack({ [KEY]: '[]' })]) {
  out = arrive(junk, before);
  ok(JSON.stringify(out) === JSON.stringify(before), `moved: junk fragment ${junk.slice(0, 16)} writes nothing`);
}

/* ---------- unknown data survives (data a newer copy of the game wrote) ---------- */
const NEWER = {
  settings: { music: 0.5, glow: false, theme: 'night', fov: 72.5 },
  last: { racer: ['sam', 'zuck', 'elon', 'bill'], cc: 150, trialCc: 150, level: 'hard', cup: 'seed', track: 'davos', mirror: true },
  best: { 'davos:150': { race: 80, lap: 25, racer: 'elon', ghostId: 'g-1', splits: [20, 40, 60] } },
  trophies: { 'seed:150': { rank: 1, points: 60, stars: 3, at: 1765700000000 } },
  stats: { races: 50, wins: 20, coins: 9, hitsGiven: 4, hitsTaken: 2, 'ach:x': 1, 'racer:y': 4 },
  drivingGuide: { kb: { drift: { binding: 'Space', uses: 3, shows: 2, mastered: true } } },
  online: { name: 'Pat', color: 3 },
  achievements: { first: { at: 1765700000000 } }, pins: ['a', 'b'],
};
const UNKNOWN_PATHS = [['settings', 'glow'], ['settings', 'theme'], ['settings', 'fov'], ['last', 'mirror'], ['best', 'davos:150', 'ghostId'], ['best', 'davos:150', 'splits'],
  ['trophies', 'seed:150', 'at'], ['stats', 'ach:x'], ['stats', 'racer:y'], ['drivingGuide', 'kb', 'drift', 'mastered'], ['online', 'color'], ['achievements'], ['pins']];
const at = (o, path) => path.reduce((v, k) => (isObj(v) ? v[k] : undefined), o);
const keeps = (d, paths = UNKNOWN_PATHS) => paths.filter(p => canon(at(d, p)) !== canon(at(NEWER, p))).map(p => p.join('.'));
{
  store.clear(); store.set(KEY, JSON.stringify(NEWER));
  const save = new Save();
  ok(!shapeProblem(save.data), 'round trip: a save with unknown data loads to a usable save');
  ok(canon(project(save.data, NEWER)) === canon(NEWER), 'round trip: everything it holds loads unchanged, unknown data and all');
  writeAll(save);
  const lost = keeps(JSON.parse(store.get(KEY)), UNKNOWN_PATHS.filter(p => p[0] !== 'stats' || !['races', 'wins'].includes(p[1])));
  ok(!lost.length, `round trip: every writer keeps the unknown data${lost.length ? ` (lost ${lost.join(', ')})` : ''}`);
  const again = new Save().data;
  ok(!keeps(again).length && !shapeProblem(again), 'round trip: and it loads again with the unknown data in place');
  ok(canon(cleanSave(cleanSave(NEWER))) === canon(cleanSave(NEWER)) && canon(cleanSave(again)) === canon(again), 'round trip: cleaning twice changes nothing');
}

/* ---------- garbage among the unknown data is still cleaned ---------- */
{
  const big = n => 'x'.repeat(n);
  const many = (n, v) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${String(i).padStart(3, '0')}`, v]));
  const d = cleanSave({
    ...many(17, 1),                                           // 17 unknown sections: 16 kept
    [big(41)]: 1, huge: big(70000),                          // key too long; section over 64 KB
    settings: { quality: 'potato', music: 'loud', obj: { a: 1 }, arr: [1], long: big(201), nan: NaN, ok: 'yes', n: 3, b: true, ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`s${i}`, true])) },
    last: { ...many(40, 1), fat: big(5000) },
    best: { 'davos:150': { race: -3, lap: 'x', racer: 'elon', fat: big(5000), keep: 1 }, 'x:1': 'fast' },
    trophies: { 'seed:150': { rank: 0, note: 'kept?' }, 'seed:100': { rank: 2, points: 'lots', stars: 99, note: 'kept' } },
    stats: { races: 'many', neg: -4, zero: 0, str: '9', frac: 1.7, inf: Infinity, obj: { a: 1 }, [big(121)]: 5, ...Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`c${i}`, 1])) },
    drivingGuide: { kb: { drift: { binding: 9, extra: 1 }, item: { binding: 'KeyE', uses: -1, shows: 'x', extra: 1 } } },
    online: { name: big(41), color: 3 },
  });
  const sectionKeys = Object.keys(d).filter(k => !['settings', 'last', 'trophies', 'best', 'stats', 'drivingGuide', 'online'].includes(k));
  ok(!shapeProblem(d), 'garbage: still loads to a usable save');
  ok(sectionKeys.length === 16 && !sectionKeys.includes('huge') && sectionKeys.every(k => k.length <= 40), 'garbage: at most 16 unknown sections, none too long or too big');
  const S = d.settings, unknownSettings = Object.keys(S).filter(k => !(k in cleanSave(null).settings));
  ok(S.quality === 'auto' && S.music === 0.7 && S.ok === 'yes' && S.n === 3 && S.b === true && !('obj' in S) && !('arr' in S) && !('long' in S) && !('nan' in S) && unknownSettings.length === 32,
    'garbage: bad known settings still fall back, unknown settings are kept only as short plain values, 32 at most');
  ok(Object.keys(d.last).length === 6 + 32 && !('fat' in d.last), 'garbage: at most 32 unknown fields per object, none over 4 KB');
  ok(canon(d.best['davos:150']) === canon({ keep: 1 }) && !('x:1' in d.best), 'garbage: a bad best time is still dropped, its known fields never pass as unknown');
  ok(!('seed:150' in d.trophies) && canon(d.trophies['seed:100']) === canon({ rank: 2, points: 0, stars: 3, note: 'kept' }), 'garbage: a bad trophy is still dropped whole, a good one keeps its note');
  const st = d.stats, extra = Object.keys(st).filter(k => !['races', 'wins', 'coins', 'hitsGiven', 'hitsTaken'].includes(k));
  ok(st.races === 0 && st.frac === 1 && !['neg', 'zero', 'str', 'inf', 'obj'].some(k => k in st) && extra.length === 512 && extra.every(k => k.length <= 120),
    'garbage: unknown stats keep only positive finite counts (floored), 512 at most, keys up to 120 characters');
  ok(!('drift' in d.drivingGuide.kb) && canon(d.drivingGuide.kb.item) === canon({ binding: 'KeyE', uses: 0, shows: 0, extra: 1 }), 'garbage: a bad lesson is still dropped, a good one keeps its extra field');
  ok(canon(d.online) === canon({ color: 3 }), 'garbage: an unusable online name is still dropped, the unknown field beside it is kept');
  const p = cleanSave(JSON.parse('{"__proto__":{"polluted":1},"zz":{"__proto__":{"polluted":1}},"settings":{"__proto__":{"polluted":1}},"last":{"__proto__":{"polluted":1}},"stats":{"__proto__":5},"best":{"a:1":{"__proto__":{"polluted":1}}}}'));
  ok(({}).polluted === undefined && Object.getPrototypeOf(p) === Object.prototype && Object.getPrototypeOf(p.settings) === Object.prototype && Object.getPrototypeOf(p.last) === Object.prototype && Object.getPrototypeOf(p.best['a:1']) === Object.prototype,
    'garbage: a prototype-polluting key in unknown data reaches nothing');
}

/* ---------- unknown data has one size limit across the whole save ---------- */
// Each object has its own limits, but there are thousands of records, so a crafted save (a #moved= link, a native
// snapshot) could pass them all and still outgrow storage, after which Save.write fails silently. 256 K in all.
{
  const fat = n => Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`f${i}`, `${n}`.padEnd(4000, 'x')]));
  const raw = { best: {}, trophies: {}, drivingGuide: { kb: {} } };
  for (let i = 0; i < 16; i++) raw[`sec${i}`] = 'y'.repeat(60000);
  for (let i = 0; i < 150; i++) {
    raw.best[`t${i}:150`] = { race: 90 + i, ...fat(i) };
    raw.trophies[`c${i}:150`] = { rank: 1, points: 60, stars: 3, ...fat(i) };
    raw.drivingGuide.kb[`l${i}`] = { binding: 'Space', uses: 1, shows: 1, ...fat(i) };
  }
  const rawSize = JSON.stringify(raw).length, d = cleanSave(raw), size = JSON.stringify(d).length;
  const known = JSON.stringify(OLD(raw)).length;
  ok(rawSize > 50e6 && size - known <= 262144 && size - known > 200000, `size: ${(rawSize / 1e6).toFixed(0)} MB of unknown data cleans to ${Math.round((size - known) / 1024)} K beside the known data (256 K at most)`);
  ok(Object.keys(d.best).length === 150 && Object.keys(d.trophies).length === 150 && Object.keys(d.drivingGuide.kb).length === 150 && canon(OLD(d)) === canon(OLD(raw)), 'size: every record is still kept; only unknown data is cut');
  ok(canon(cleanSave(d)) === canon(d), 'size: cleaning the result again changes nothing');
}

/* ---------- unlocks and racer counts outlast every other unknown data ---------- */
// stats['ach:<id>'] and stats['racer:<id>'] must survive every copy of the game: unknown data that fills the room,
// or 512 number-like counters (which come first in key order), must not push them out.
{
  const mine = { 'ach:first_race': 1734000000000, 'racer:elon': 12 };
  const full = { stats: { races: 40, ...mine } };
  for (let i = 0; i < 4; i++) full[`sec${i}`] = 'y'.repeat(65530);
  const a = cleanSave(full);
  ok(a.stats['ach:first_race'] === mine['ach:first_race'] && a.stats['racer:elon'] === 12 && a.stats.races === 40, 'stats: unknown sections that fill the 256 K room leave the unlocks and racer counts: ' + JSON.stringify(a.stats));
  const nums = { races: 1 }; for (let i = 0; i < 512; i++) nums[String(i)] = 1;
  const b = cleanSave({ stats: { ...nums, ...mine } });
  ok(b.stats['ach:first_race'] === mine['ach:first_race'] && b.stats['racer:elon'] === 12 && !('0' in b.stats) && !('511' in b.stats), 'stats: 512 number-like counters are dropped, the unlocks and racer counts kept');
  const many = { ...Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`c${i}`, 1])), ...mine };
  const c = cleanSave({ stats: many }), kept = Object.keys(c.stats).filter(k => !['races', 'wins', 'coins', 'hitsGiven', 'hitsTaken'].includes(k));
  ok(kept.length === 512 && c.stats['ach:first_race'] && c.stats['racer:elon'] === 12, 'stats: past 512 unknown counters, the unlocks and racer counts are kept first');
  ok(canon(cleanSave(a)) === canon(a) && canon(cleanSave(c)) === canon(c), 'stats: cleaning again changes nothing');
}

/* ---------- the shared merge: src/moved.js exposes it as window.BKSaveMerge ---------- */
const exposed = { location: { hostname: 'billionaire-kart.okgodoit.com', hash: '', search: '', pathname: '/' }, window: {} };
runInNewContext(MOVED, { ...exposed, localStorage, history: { replaceState() {} }, atob: s => Buffer.from(s, 'base64').toString('binary'), btoa: s => Buffer.from(s, 'binary').toString('base64'), escape, unescape, JSON, Object, Array, Error, isFinite, Math });
const { better, unpack } = exposed.window.BKSaveMerge || {};
ok(typeof better === 'function' && typeof unpack === 'function', 'merge: moved.js exposes BKSaveMerge.better and .unpack on every address');
ok(canon(unpack(pack(NEWER))) === canon(NEWER), 'merge: unpack reads what the #moved= packer wrote');

/* ---------- two tabs of the game at once ---------- */
// Each has the whole save in memory and writes all of it. One left open from before must not write away what the other
// saved since: it did, and the name typed for friends' rooms was gone at the next visit.
{
  globalThis.BKSaveMerge = exposed.window.BKSaveMerge;
  const load = () => new Save(), now = () => JSON.parse(localStorage.getItem('billionaire-kart-v2'));
  store.clear();
  load().set('music', 0.5);
  const old = load(), tab = load();
  tab.roomName = 'Roger'; tab.recordRace('davos', 150, 80, 25, 'elon', true); tab.recordCup('seed', 150, 1, 60, 3); tab.set('sfx', 0.1); tab.data.last.track = 'davos'; tab.write();
  ok(old.roomName === 'Roger', 'two tabs: a room in the tab from before shows the name typed in the other');
  old.recordRace('wework', 150, 90, 30, 'sam', false); old.set('music', 0.2);
  const s = now();
  ok(s.online.name === 'Roger' && s.best['davos:150']?.race === 80 && s.best['wework:150']?.race === 90 && s.trophies['seed:150']?.rank === 1 && s.settings.sfx === 0.1 && s.settings.music === 0.2 && s.last.track === 'davos',
    'two tabs: the older one keeps the other\'s name, best times, cup, setting, and track, and adds its own: ' + JSON.stringify([s.online, s.best, s.settings.sfx, s.settings.music]));
  old.roomName = ''; ok(tab.roomName === '' && load().roomName === '', 'two tabs: a cleared name is cleared in both, and stays so');
  tab.roomName = 'Roger'; old.roomName = null; tab.set('sfx', 0.3);
  ok(!('name' in now().online) && tab.roomName === '', 'two tabs: a name forgotten in one (Delete my data) does not come back from the other');
  // a copy of the game from before names had a time writes what it read, then a new name
  tab.roomName = 'Roger'; const was = now(); was.online.name = 'Rog'; localStorage.setItem('billionaire-kart-v2', JSON.stringify(was));
  ok(tab.roomName === 'Rog' && load().roomName === 'Rog', 'two tabs: a name typed in an older copy of the game counts too');
  store.clear();
  const fast = load(), slow = load();
  const run = { racer: 'sam', time: 68, d: [1, 2, 3, 0, 2, 3, 4, 0] };
  fast.recordRace('davos', 'tt:100', run.time, 21, run.racer, false);
  fast.setGhost('davos', 100, run);
  const later = slow.recordRace('davos', 'tt:100', 71, 22, 'elon', false);
  if (later.newBestRace) slow.setGhost('davos', 100, { ...run, time: 71 });
  ok(!later.newBestRace && !later.newBestLap && slow.ghost('davos', 100)?.time === 68 && now().stats.races === 2,
    'two tabs: a slower finish counts without announcing a record or replacing the faster ghost');
  ok(slow.ghost('davos', 100)?.d[4] === 2, 'a legacy ghost with no sample interval still plays');
  const invalid = [{ d: '12345678' }, { d: [...run.d, 5] }, { d: [1, 2, 3, 0, null, 3, 4, 0] }, { d: Array(16004).fill(0) }, { time: -1 }];
  ok(invalid.every(bad => {
    localStorage.setItem(KEY + ':ghost:davos:100', JSON.stringify({ ...run, ...bad }));
    return !load().ghost('davos', 100) && load().bestFor('davos', 'tt:100').race === 68;
  }), 'damaged replays do not reach the renderer or cost the player their best time');
  store.clear(); delete globalThis.BKSaveMerge;
}

/* ---------- version skew: an older copy of the game writes the shared save ---------- */
// The newer copy (live) wrote NEWER. An older copy (bundled) then loads it, plays one race, and writes; the newer copy
// meets both and merges them as reconcile does (src/platform/store.js, architecture 5.4): cleanSave(better(newer, older)).
const plays = d => { d.stats.races++; d.best['davos:100'] = { race: 91, lap: 30, racer: 'sam' }; d.settings.music = 0.2; return d; };
const merge = (newer, older) => cleanSave(better(JSON.parse(JSON.stringify(newer)), JSON.parse(JSON.stringify(older))));
{
  // a copy from before this change (the fixture): the unknown data is gone from what it writes...
  const written = plays(OLD(NEWER));
  ok(keeps(written).length === UNKNOWN_PATHS.length, 'skew, pre-passthrough copy: it drops every unknown field it loads (the hole this change closes)');
  // ...and the merge brings back every numeric stats counter and every record, which is why new records are stats keys
  const m = merge(written, NEWER);
  ok(m.stats['ach:x'] === 1 && m.stats['racer:y'] === 4 && m.stats.races === 51 && m.best['davos:150'].race === 80 && m.best['davos:100'].race === 91 && m.trophies['seed:150'].rank === 1 && m.settings.music === 0.2,
    'skew, pre-passthrough copy: the merge keeps every stats counter, record, and trophy, and the older copy\'s settings');
  ok(!shapeProblem(m), 'skew, pre-passthrough copy: the merged save is usable');
  // a known loss: a setting added since (Vibration) is not carried by a pre-passthrough copy, so it comes back as its default
  const off = { ...NEWER, settings: { ...NEWER.settings, rumble: false } };
  const back = merge(plays(OLD(off)), off);
  ok(back.settings.rumble === true && cleanSave(plays(OLD(off))).settings.rumble === true,
    'skew, pre-passthrough copy (known loss): Vibration turned off comes back on once that copy writes the save');
}
{
  // a copy with this change, older than the data: what it writes keeps everything, and so does the merge either way round
  store.clear(); store.set(KEY, JSON.stringify(NEWER));
  const save = new Save(); plays(save.data); save.write();
  const written = JSON.parse(store.get(KEY));
  const lost = keeps(written, UNKNOWN_PATHS.filter(p => p.join('.') !== 'stats.races'));
  ok(!lost.length, `skew, passthrough copy: what it writes keeps every unknown field${lost.length ? ` (lost ${lost.join(', ')})` : ''}`);
  for (const [label, m] of [['its write is newer', merge(written, NEWER)], ['the native save is newer', merge(NEWER, written)]]) {
    const gone = keeps(m);
    ok(!gone.length && m.stats.races === 51 && m.best['davos:100'].race === 91 && !shapeProblem(m), `skew, passthrough copy, ${label}: the merge keeps everything${gone.length ? ` (lost ${gone.join(', ')})` : ''}`);
  }
}

{
  // a copy with this change sets new records over records a newer copy wrote: the fields inside a record describe
  // that record only. A new best keeps the old run's extra fields (now stale); a new trophy replaces the whole entry.
  store.clear(); store.set(KEY, JSON.stringify(NEWER));
  const save = new Save();
  save.recordRace('davos', 150, 79, 24, 'sam', true);
  save.recordCup('seed', 150, 1, 70, 3);
  const written = JSON.parse(store.get(KEY));
  for (const [label, m] of [['its write is newer', merge(written, NEWER)], ['the native save is newer', merge(NEWER, written)]]) {
    const b = m.best['davos:150'], t = m.trophies['seed:150'];
    ok(b.race === 79 && b.lap === 24 && b.racer === 'sam' && b.ghostId === 'g-1' && canon(t) === canon({ rank: 1, points: 70, stars: 3 }) && m.stats['ach:x'] === 1 && !shapeProblem(m),
      `skew, passthrough copy sets new records, ${label}: the new records win, a best time keeps its old extra fields, a trophy loses them`);
  }
}

// Public presets, offline seats, and the private friends' name have separate lifetimes.
{
  const { handleId, handleTitle, validHandle, numberFor, words } = await import('../src/content/handles.js');
  const { lineup, localChoice, rememberPublic, saveNickname, seatName } = await import('../src/game/local-names.js');
  const all = new Set([...words.title, ...words.first.flatMap(a => words.last.map(b => a + ' ' + b))]);
  ok(all.size === 10225 && handleId('Stealth Founder') === 6 && [...all].every(t => handleTitle(handleId(t)) === t), 'each visible title has one stable ID, including overlaps');
  const full = new Set(Array.from({ length:9999 }, (_, i) => i + 1));
  ok(numberFor(1, full, true) === null, 'no duplicate when a title fills');
  full.delete(9999);
  ok(numberFor(1, full, true) === 9999, 'a full short range falls back to the last free number');
  store.set(KEY, JSON.stringify({ racerNames: { online:{ title:1000, number:42 }, 3:{ title:'freeform', number:4 } } }));
  const app = { flow:{}, save:new Save() };
  app.save.roomName = 'Private';
  const guests = lineup(app);
  ok(guests.every(validHandle) && new Set(guests.map(x => x.title)).size === 4, 'bad local data is replaced with four distinct presets');
  rememberPublic(app.save, { title:1098, number:89 });
  app.flow = {};
  ok(lineup(app)[0].title === 1098, 'a confirmed public name defaults to P1');
  localChoice(app, 1).save({ title:1098, number:89 });
  localChoice(app, 0).save({ title:6, number:77 });
  const reload = { flow:{}, save:new Save() }, seats = lineup(reload);
  ok(seats[0].title === 6 && seats[1].title === 1098 && seats[1].number !== 89 && reload.save.data.racerNames.online.number === 89 && reload.save.roomName === 'Private', 'offline edits survive reload, resolve a collision, and stay off both online names');
  saveNickname(reload.save, 1, 'Morgan');
  saveNickname(reload.save, 2, 'Casey');
  const group = () => ({ save:new Save(), flow:{ privatePlay:true }, input:{} });
  const next = group();
  ok([0,1,2].map(i => seatName(next,i)).join() === 'Private,Morgan,Casey', 'private names survive a new game on all three seats');
  const { default:platform } = await import('../src/platform/platform.js');
  platform.communicationRestricted = true;
  ok(seatName(next,0).endsWith(' #89') && seatName(next,1) !== 'Morgan', 'restricted play uses presets without displaying saved private names');
  platform.communicationRestricted = false;
  next.flow.privateSeats = [0,2];
  ok(seatName(next,1) === 'Casey', 'removing the middle seat keeps the remaining names');
  saveNickname(next.save, 0, '');
  saveNickname(next.save, 1, '');
  const again = group();
  ok(seatName(again,0).endsWith(' #89') && seatName(again,1) !== 'Morgan' && seatName(again,2) === 'Casey',
    'clearing private names restores the public handle and seat preset without touching other names');
  const tab = new Save();
  saveNickname(again.save, 1, 'Pat');
  saveNickname(tab, 3, 'Robin');
  ok(privateNames() === 'Pat,Casey,Robin', 'editing private names in two tabs preserves all three seats');
  function privateNames() { return Object.values(new Save().data.racerNames.private || {}).join(); }
  const other = { flow: {}, save: new Save() };
  localChoice(again, 1).save({ title: 1010, number: 78 });
  again.save.roomName = null;
  localChoice(other, 2).save({ title: 1011, number: 79 });
  const after = new Save();
  ok(!privateNames() && !after.data.racerNames.online && !after.roomName && after.data.racerNames[1].number === 78 && after.data.racerNames[2].number === 79,
    'editing a different seat in another tab keeps both edits and does not restore forgotten names');
  rememberPublic(after, { title: 6, number: 11 });
  other.save.roomName = null;
  ok(!new Save().data.racerNames.online, 'deletion forgets a public preset picked in a second tab');
}

console.log(fails ? `\nsave-check: ${fails} FAILED` : '\nsave-check: ok');
process.exit(fails ? 1 : 0);
