/* The game's analytics (src/core/tally.js) are best effort: they must never break or hold up the game, and they
   must not lose what they can keep. This loads the module in a fake browser and checks that it stays silent where
   there is no server, sends what was tracked, survives storage and network failures, keeps unsent events for a
   later visit, stops when told there is nothing to send to, and in the App Store's edition stops and forgets who the
   player is when they turn it off.
   Run: node tools/tally-check.mjs (fast, no browser). Exits non-zero on any failure. */

import { registerHooks } from 'node:module';

// every page has its own copy of the trail's module and the TV's, as it has of the tally's
registerHooks({ resolve: (spec, context, next) => { const page = /[?]visit=\d+$/.exec(context.parentURL || '')?.[0]; return next(['./flight.js', './tv-tally.js', '../core/tally.js', '../core/flight.js'].includes(spec) && page ? spec + page : spec, context); } });

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); };
const settle = () => new Promise(r => setImmediate(r));

/** A fake page: its storage and clock survive between loads of the module, like a browser between visits. */
const store = new Map();
let clock = 1_800_000_000_000, n = 0;
Date.now = () => clock;

const tab = new Map();   // this tab's own storage, which outlives a page but not the tab
async function visit({ host = 'localhost:5210', respond = () => 204, brokenStorage = false, search = '?utm_source=check', path, referrer = 'https://example.com/a', site = false, type = 'navigate', hints = null, net = null, died = false, locks = undefined } = {}) {
  const trails = () => [...store.keys()].filter(k => k.startsWith('billionaire-kart-tally:trail:'));
  if (!died) for (const k of trails()) store.delete(k);   // the page before this one is taken to have ended in an orderly way
  const page = { sent: [], listeners: {}, tick: null, hidden: false };
  const g = globalThis;
  g.window = g;
  g.location = { host, search, pathname: path || (site ? '/' : '/play'), hash: '', origin: `http://${host}` };
  g.BKTallyPage = site ? 'site' : undefined;
  g.sessionStorage = { getItem: k => tab.get(k) ?? null, setItem: (k, v) => tab.set(k, String(v)), removeItem: k => tab.delete(k) };
  Object.defineProperty(g, 'performance', { configurable: true, value: { now: () => 0, getEntriesByType: () => [{ type }] } });
  g.document = { referrer, get hidden() { return page.hidden; }, addEventListener: (ev, fn) => { page.listeners[ev] = fn; } };
  g.addEventListener = (ev, fn) => { page.listeners[ev] = fn; };
  Object.defineProperty(g, 'navigator', { configurable: true, value: { language: 'en-US', hardwareConcurrency: 8, userAgentData: hints && { getHighEntropyValues: async () => hints }, connection: net, locks } });
  g.screen = { width: 390, height: 844 }; g.innerWidth = 390; g.innerHeight = 700; g.devicePixelRatio = 3;
  g.matchMedia = () => ({ matches: true });
  const fail = () => { throw new Error('storage is closed'); };
  g.localStorage = brokenStorage ? { getItem: fail, setItem: fail, removeItem: fail, key: fail, get length() { return fail(); } }
    : { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), key: i => [...store.keys()][i] ?? null, get length() { return store.size; } };
  g.setInterval = (fn, ms) => { page[ms < 5000 ? 'second' : 'tick'] = fn; return ms; }; g.clearInterval = ms => { if (ms < 5000) page.second = null; };
  let timers = new Map(), timer = 0;
  g.setTimeout = (fn, ms = 0) => { timers.set(++timer, { fn, at: clock + ms }); return timer; }; g.clearTimeout = id => { timers.delete(id); };
  /** The timers that are due by now, and what they start in turn. */
  page.due = async () => { for (let i = 0; i < 40; i++) { const [id, t] = [...timers].find(([, t]) => t.at <= clock) || []; if (!id) return; timers.delete(id); t.fn(); await settle(); } };
  g.fetch = async (url, init) => {
    if (url !== '/api/tally') return { ok: false, status: 404, text: async () => '' };
    const status = respond(page.sent.length);
    if (status === 0) throw new TypeError('offline');
    page.sent.push(JSON.parse(init.body));
    return { ok: status < 300, status };
  };
  const mod = await import(`../src/core/tally.js?visit=${++n}`);
  /** Let time pass, a tick at a time, as the page's timer would. */
  page.pass = async seconds => { for (let s = 0; s < seconds; s += 5) { clock += 5000; page.tick?.(); await settle(); await page.due(); } };
  await settle();
  return { ...mod, page };
}

// 1. no server beside the game (a plain file server, the old address): nothing is recorded, nothing is asked
{
  const { track, context, page } = await visit({ host: '127.0.0.1:8765' });
  track('screen', { name: 'main' }); context({ quality: 'high' });
  ok(page.tick === null && page.sent.length === 0 && store.size === 0, 'no server here: no timer, no request, nothing stored');
}

// 2. the ordinary case
let visitor;
{
  const { track, context, page } = await visit();
  context({ quality: 'high', standalone: false });
  track('screen', { name: 'main' }); track('race_start', { track: 'davos' }); track('race_end', { track: 'davos', rank: 2 });
  await page.pass(5);
  ok(page.sent.length === 0, 'events wait for the next send, not one request each');
  await page.pass(10);
  const b = page.sent[0];
  visitor = b?.v.visitor;
  ok(page.sent.length === 1 && b.e.length === 3 && b.e.map(e => e.s).join() === '1,2,3' && b.e[1].p.track === 'davos', 'the three events go in one batch, numbered in order');
  ok(b.live === true && b.v.quality === 'high' && b.v.device === 'phone' && b.v.utm_source === 'check' && b.v.landing === 'home' && /^[0-9a-f-]{36}$/.test(b.v.visit) && b.v.nth === 1, 'the batch describes the visit');
  ok(b.active >= 10 && b.active <= 20 && clock - b.sent <= 5000, 'it says how long the game has been on screen and when it was sent');
  await page.pass(30);
  ok(page.sent.length === 1, 'with nothing new, nothing is sent');
  await page.pass(40);
  ok(page.sent.length === 2 && page.sent[1].e.length === 0, 'a visible game says it is still open about once a minute');
  page.hidden = true;
  await page.pass(120);
  ok(page.sent.length === 2, 'a hidden game stays quiet');
  // tracked oddities never throw
  const loop = {}; loop.self = loop;
  let threw = false;
  try { track('odd', loop); track('big', { text: 'x'.repeat(10000) }); track(null); context(loop); } catch { threw = true; }
  track('last', { ok: true });
  page.listeners.pagehide();
  await settle();
  const last = page.sent.at(-1);
  ok(!threw && last.e.some(e => e.n === 'big' && e.p.cut > 10000) && !last.e.some(e => e.n === 'odd') && last.e.at(-2).n === 'last' && last.e.at(-1).n === 'away', 'details that cannot be sent are cut or dropped, and leaving the page sends what is queued, ending with the leaving');
}

// 2b. leaving and coming back: a short absence is the same visit; half an hour away starts a new one
{
  const { track, whenLeaving, page } = await visit();
  whenLeaving(() => ({ screen: 'results', racing: false }));
  track('screen', { name: 'results' });
  page.hidden = true; page.listeners.visibilitychange();
  await settle();
  const one = page.sent.at(-1);
  ok(one.e.at(-1).n === 'away' && one.e.at(-1).p.screen === 'results', 'leaving the screen says what the game was showing');
  await page.pass(300);
  page.hidden = false; page.listeners.visibilitychange();
  track('screen', { name: 'main' });
  await page.pass(15);
  const two = page.sent.at(-1);
  ok(two.v.visit === one.v.visit && two.e.some(e => e.n === 'back' && e.p.after >= 300), 'back after five minutes is the same visit');
  page.hidden = true; page.listeners.visibilitychange();
  await page.pass(2400);
  page.hidden = false; page.listeners.visibilitychange();
  track('screen', { name: 'tracks' });
  await page.pass(15);
  const three = page.sent.at(-1);
  ok(three.v.visit !== one.v.visit && three.v.visitor === one.v.visitor && three.v.nth === one.v.nth + 1 && three.v.landing === 'resume' && three.e[0].s === 1 && three.e[0].p.name === 'tracks' && three.active < 60,
    'back after forty minutes is a new visit by the same visitor, numbered from one');
  page.listeners.error({ target: { tagName: 'IMG', src: 'http://localhost:5210/assets/tracks/davos.webp' } });
  page.listeners.error({ target: globalThis, message: 'boom', filename: 'http://localhost:5210/src/x.js', lineno: 3, colno: 9 });
  await page.pass(15);
  const four = page.sent.flatMap(b => b.e), boom = four.find(e => e.n === 'error');
  ok(four.some(e => e.n === 'load_fail' && e.p.tag === 'img') && boom?.p.where === '/src/x.js:3:9' && boom.p.message === 'Error' && boom.p.doing === 'menu' && boom.p.steps.at(-1)[1] === 'load_fail', 'a file that would not load and a script error are told apart, each with what the game was doing');
  page.listeners.error({ target: { tagName: 'LINK', rel: 'prefetch', href: 'http://localhost:5210/src/ahead.js' } });
  page.listeners.error({ target: { tagName: 'LINK', rel: 'stylesheet', href: 'http://localhost:5210/styles/main.css' } });
  await page.pass(15);
  const links = page.sent.flatMap(b => b.e).filter(e => e.n === 'load_fail' && e.p.tag === 'link').map(e => e.p.src);
  ok(links.join() === '/styles/main.css', 'a style sheet that would not load counts, and a file only fetched ahead does not: ' + links.join(', '));
  // WebKit fails a film that is still arriving as the page is left, a moment before it says the page is going
  const film = file => page.listeners.error({ target: { tagName: 'SOURCE', src: 'http://localhost:5210/assets/site/' + file } });
  film('gone.mp4');
  await page.pass(15);
  film('left.mp4'); page.listeners.pagehide(); await settle();
  page.listeners.pageshow({ persisted: true });
  await page.pass(15);
  const films = page.sent.flatMap(b => b.e).filter(e => e.n === 'load_fail' && e.p.tag === 'source').map(e => e.p.src);
  ok(films.join() === '/assets/site/gone.mp4', 'a film that would not load counts, and one the page let go of as it was left does not: ' + films.join(', '));
}

// Long pauses used to strand the next lap and finish on a new visit with no matching start.
{
  const { page, track, nextRaceNumber } = await visit();
  const race = nextRaceNumber(), trackId = 'silicon-valley';
  const pause = async () => {
    page.hidden = true; page.listeners.visibilitychange(); await settle();
    clock += 74 * 60000;
    page.hidden = false; page.listeners.visibilitychange(); await settle();
  };
  track('race_start', { race, track: trackId });
  await pause();
  track('lap', { race, track: trackId, lap: 1 });
  await page.pass(15);
  track('race_end', { race, track: trackId, outcome: 'finished' });
  await page.pass(15);
  const rows = page.sent.flatMap(b => b.e.map(e => ({ ...e, visit: b.v.visit })));
  const driving = rows.filter(e => e.p?.race === race);
  ok(driving.map(e => e.n).join() === 'race_start,lap,race_end' && driving.every(e => e.visit === driving[0].visit) &&
    page.sent.at(-1).active < 60, 'the same race resumes on its original visit after 74 minutes, with the break excluded');
  await pause();
  track('screen', { name: 'main' }); await page.pass(15);
  ok(page.sent.at(-1).v.visit !== driving[0].visit && page.sent.at(-1).v.landing === 'resume',
    'a long break after the finish starts another visit');
}

// 2c. the website's front page, then the game: one visit, arriving the way the front page was arrived at
const before = new Map(store);   // the checks after these two go on with the browser as it was
{
  store.clear(); tab.clear();
  const front = await visit({ site: true, referrer: 'https://news.ycombinator.com/item?id=1', search: '?utm_campaign=launch' });
  front.whenLeaving(() => ({ screen: 'front', part: 'tracks' }));
  front.track('page', { name: 'front' });
  await front.page.pass(15);
  const first = front.page.sent[0];
  ok(first.v.site === true && !first.v.game && first.active === 0 && first.v.nth === 1 && JSON.parse(store.get('billionaire-kart-tally')).visits === 0, 'reading the front page is reported, and does not count as having played');
  front.track('press', { to: '/play?race=bliss-hills&racer=demis&quick=1', play: true, entry: 'racer', racer: 'demis', track: 'bliss-hills' });
  front.page.hidden = true; front.page.listeners.pagehide();   // the request may or may not make it out; the game carries the rest either way
  const game = await visit({ referrer: 'http://localhost:5210/', search: '' });
  game.track('boot', { ms: 900 });
  await game.page.pass(15);
  const b = game.page.sent.at(-1), all = [...first.e, ...front.page.sent.slice(1).flatMap(x => x.e), ...game.page.sent.flatMap(x => x.e)];
  ok(b.v.visit === first.v.visit && b.v.started === first.v.started && b.v.game === true && !b.v.site && b.v.nth === 1, 'the game carries the same visit on, as its first');
  ok(b.v.ref === 'https://news.ycombinator.com/item?id=1' && b.v.utm_campaign === 'launch' && b.v.landing === 'home', 'and still says who sent the visitor to the front page');
  ok([...new Map(all.map(e => [e.s, e.n])).entries()].sort((x, y) => x[0] - y[0]).map(([, name]) => name).join() === 'page,press,away,boot', 'its events carry on the numbering, none lost and none numbered twice');
  ok(b.v.entry?.kind === 'racer' && b.v.entry.racer === 'demis' && b.v.entry.track === 'bliss-hills', 'the race knows which racer card started it');
  ok(!tab.has('bk-visit'), 'the hand-over is used once');
  ok(game.nextRaceNumber() === 1, 'this visit starts a first race');
  game.page.hidden = true; game.page.listeners.pagehide();
  const again = await visit({ site: true, referrer: 'https://news.ycombinator.com/item?id=1', search: '?utm_campaign=launch', type: 'back_forward' });
  again.track('page', { name: 'front' }); await again.page.pass(15);
  ok(again.page.sent.at(-1).v.visit === first.v.visit && again.page.sent.at(-1).e.at(-1).s > 4 && JSON.parse(store.get('billionaire-kart-tally')).visits === 1, 'Back to the front page is still the same visit');
  again.track('press', { play: true, entry: 'track', track: 'davos' });
  again.page.hidden = true; again.page.listeners.pagehide();
  ok(again.page.sent.at(-1).v.entry.kind === 'racer', 'a second choice does not change which Play link was first');
  const next = await visit({ referrer: 'http://localhost:5210/', search: '?race=davos&quick=1' });
  ok(next.nextRaceNumber() === 2, 'a new game page in the visit cannot reuse the first race’s result');
  next.page.hidden = true; next.page.listeners.pagehide();
  const reload = await visit({ referrer: 'http://localhost:5210/', search: '', type: 'reload' });
  reload.track('boot', {}); await reload.page.pass(15);
  ok(reload.page.sent.at(-1).v.visit !== first.v.visit && reload.page.sent.at(-1).v.nth === 2 && !reload.page.sent.at(-1).v.entry, 'loading the game again is a new visit');
  reload.page.hidden = true; reload.page.listeners.pagehide(); clock += 3600000;
  const late = await visit({ referrer: 'http://localhost:5210/', search: '' });
  late.track('boot', {}); await late.page.pass(15);
  ok(late.page.sent.at(-1).v.visit !== reload.page.sent.at(-1).v.visit, 'and an hour later it is another, whatever the tab remembers');
  store.clear(); tab.clear();
}

// A tap before the site's import completed is counted once on the matching navigation.
{
  const search = '?race=davos&quick=1', referrer = 'http://localhost:5210/tracks/davos/';
  const early = JSON.stringify({ at: clock, page: { name: 'guide' }, press: { play: true, entry: 'guide', track: 'davos', to: '/play' + search } });
  for (const type of ['navigate', 'reload']) {
    tab.set('bk-early-play', early);
    const game = await visit({ referrer, search, type });
    game.track('boot'); await game.page.pass(15);
    const b = game.page.sent.at(-1);
    ok(!tab.has('bk-early-play') && (type === 'navigate' ? b.v.entry?.kind === 'guide' && b.e.map(e => e.n).join() === 'page,press,boot' : !b.v.entry && b.e.length === 1), 'early Play handoff on ' + type);
    store.clear(); tab.clear();
  }
}

// A site navigation, a second website page, and Play are one arrival. The
// click can beat the first import and a later app link cannot rewrite it.
{
  store.clear(); tab.clear();
  const referrer = 'http://localhost:5210/';
  tab.set('bk-early-play', JSON.stringify({ at: clock, page: { name: 'front' }, press: { on: 'front', to: '/tracks/' } }));
  const directory = await visit({ site: true, path: '/tracks/', referrer, search: '' });
  directory.track('page', { name: 'directory' });
  directory.track('press', { to: '/tracks/davos/' });
  directory.page.hidden = true; directory.page.listeners.pagehide();
  const guide = await visit({ site: true, path: '/tracks/davos/', referrer: referrer + 'tracks/', search: '' });
  guide.track('page', { name: 'guide', track: 'davos' });
  guide.track('press', { play: true, entry: 'guide', track: 'davos' });
  guide.page.hidden = true; guide.page.listeners.pagehide();
  const game = await visit({ referrer: referrer + 'tracks/davos/', search: '?race=davos&quick=1' });
  game.track('game_open', { route: 'quick' }); game.track('link_open', { room: 'BCDF' });
  await game.page.pass(5);
  const b = game.page.sent.at(-1);
  ok(b.v.first_page === 'front' && b.v.visit === directory.page.sent[0].v.visit && b.v.entry.kind === 'guide' && b.v.nth === 1, 'a fast directory click and a guide retain the first page, Play link, and one game visit');
  game.page.hidden = true; game.page.listeners.pagehide();
  tab.set('bk-came-from', JSON.stringify({ query: 'utm_campaign=old' }));
  const external = await visit({ referrer: referrer + 't/davos/', search: '?race=davos' });
  external.track('game_open', { route: 'tracklink' }); await external.page.pass(5);
  const direct = external.page.sent.at(-1).v;
  ok(direct.first_page === 'tracklink' && direct.visit !== b.v.visit && !direct.entry && !direct.utm_campaign, 'a shared track redirect in an existing tab starts fresh');
  external.page.hidden = true; external.page.listeners.pagehide();
  const fresh = await visit({ referrer: referrer + 'r/BCDF?utm_campaign=invite', search: '?room=BCDF&i=abcdefghij' });
  fresh.track('game_open', { route: 'room' }); await fresh.page.pass(5);
  const v = fresh.page.sent.at(-1).v;
  ok(v.first_page === 'room' && v.via === 'abcdefghij' && !v.entry && v.visit !== direct.visit && v.utm_campaign === 'invite', 'an external invitation is a new direct arrival with its own sending code');
  const launch = await visit({ search: '' });
  launch.track('link_open', { launch: 'room', code: 'abcdefghij', room: 'BCDF' });
  launch.track('link_open', { share: 'mnopqrstuv', code: 'zyxwvutsrq' });
  launch.track('boot'); await launch.page.pass(5);
  const from = launch.page.sent.at(-1).v;
  ok(from.first_page === 'room' && from.launch_code === 'abcdefghij' && !from.via, 'the launch code survives a warm link without counting the sender twice');
  for (const [code, expected] of [['000-443', 'room'], ['CCH-HHC', 'home'], ['invalid', 'home'], ['BCDFGH2345', 'challenge']]) {
    const arrival = await visit({ search: '?c=' + code });
    arrival.track('boot'); await arrival.page.pass(5);
    const context = arrival.page.sent.at(-1).v;
    ok(context.landing === expected && (context.share === code) === (expected === 'challenge'), 'distinguish party, room, and result links for ' + code);
  }
  store.clear(); tab.clear();
}

// No milestone twice after losing ground, no missing quarters on a slow frame.
{
  store.clear(); tab.clear();
  const { page, whenLeaving } = await visit();
  const { RaceTally } = await import(`../src/game/race-tally.js?visit=${n}`);
  const kart = { racer: { id: 'demis' }, raceDistance: 0, lapTimes: [22], rank: 1 };
  const race = { time: 0, distance: 1000, players: [kart], karts: [kart] };
  kart.race = race;
  const tally = new RaceTally({ race, app: { input: {}, gfx: {} }, phase: 'racing', config: { quick: true, quickAction: 'entry', trackId: 'bliss-hills' } });
  whenLeaving(() => tally.snapshot());
  tally.drive([{ steer: 0.5, steering: 'classic' }]);
  tally.drive([{ steer: 0, steering: 'linear' }]); // just cycling the picker
  tally.event('kart', { type: 'lap', data: 2 }, kart);
  tally.drive([{ steer: -0.8, steering: 'smooth' }]);
  tally.drive([{ steer: -0.7, steering: 'instant' }]);
  tally.event('kart', { type: 'lap', data: 3 }, kart);
  tally.drive([{ steer: -1, steering: 'grip' }]);
  tally.event('kart', { type: 'lap', data: 4 }, kart);
  for (const d of [0, 52, 10, 52, 600, 761, 752]) {
    kart.raceDistance = d; race.time += .5; tally.frame(.016);
  }
  page.hidden = true; page.listeners.pagehide(); await settle();
  const events = page.sent.flatMap(b => b.e);
  ok(events.filter(e => e.n === 'lap').map(e => e.p.steering).join() === 'classic,mixed,grip' &&
    tally.per.get(kart).steering === 'mixed' && tally.per.get(kart).lap_steering.join() === 'classic,mixed,grip',
    'a mixed race keeps single-setting laps and ignores unused selections');
  ok(events[0].p.action === 'entry' && events.filter(e => e.n === 'race_progress').map(e => e.p.percent).join() === '0,5,25,50,75', 'each milestone fires once, even across a rescue or a jump in distance');
  ok(events.at(-1).p.progress === .752 && events.every(e => e.p.race === 1), 'a tab closed between milestones keeps the actual distance for the same race');
  store.clear(); tab.clear();
}

// Only a race by touch puts the steering that a new player was given on record.
{
  store.clear(); tab.clear();
  const { page } = await visit(), { RaceTally } = await import(`../src/game/race-tally.js?visit=${n}`);
  const race = { time: 0, distance: 1000, players: [{ racer: { id: 'demis' } }], karts: [{}] };
  const given = async active => {
    new RaceTally({ race, app: { input: { touch: { active } }, gfx: {}, save: { settings: { steeringGiven: 'linear' } } }, touch: { handling: 'smooth' }, config: { trackId: 'davos' } });
    await page.pass(11); return page.sent.at(-1).v.steering_given;
  };
  ok(await given(false) === undefined, 'a race with the keyboard is not in the steering test');
  ok(await given(true) === 'linear', 'a race by touch says which steering the player was given');
  store.clear(); tab.clear();
}

// 2d. what the device says of itself arrives a moment later, and a device that will not say is no trouble
{
  let changed = null;
  const net = { type: 'wifi', effectiveType: '4g', downlink: 10, rtt: 50, addEventListener: (_, fn) => { changed = fn; } };
  const { track, page } = await visit({ hints: { model: 'Pixel 10', platform: 'Android', platformVersion: '16.0.0' }, net });
  track('boot', {}); await page.pass(15);
  const v = page.sent.at(-1).v;
  ok(v.ua.model === 'Pixel 10' && v.ua.version === '16.0.0' && v.net_type === 'wifi', 'the model, the system, and the connection go with the visit');
  net.rtt = 90; changed(); await page.pass(15);
  ok(!page.sent.some(b => b.e.some(e => e.n === 'device')), 'a slower moment on the same Wi-Fi is not a change');
  net.type = 'cellular'; changed(); await page.pass(15);
  ok(page.sent.at(-1).v.net_type === 'cellular' && page.sent.at(-1).e.some(e => e.n === 'device' && e.p.network === 'cellular'), 'going from Wi-Fi to mobile data is recorded when it happens');
  store.clear(); tab.clear();
  for (const [k, v] of before) store.set(k, v);
}

// 3. storage that throws and a network that is down: the game hears nothing of it, and the events wait
{
  const back = clock + 600_000;
  const { track, page } = await visit({ brokenStorage: true, respond: () => (clock < back ? 0 : 204) });
  let threw = false;
  try { track('screen', { name: 'title' }); } catch { threw = true; }
  await page.pass(60);
  ok(!threw && page.sent.length === 0, 'no storage and no network: tracking still does not throw');
  await page.pass(900);
  ok(page.sent.length >= 1 && page.sent[0].e[0]?.n === 'screen', 'when the network comes back the event is sent');
}

// 4. events that could not be sent before the page closed go out on the next visit, as that visit's
{
  const first = await visit({ respond: () => 0 });
  first.track('race_end', { track: 'bliss-hills' });
  first.page.listeners.pagehide();
  await settle();
  const kept = [...store.keys()].filter(k => k.startsWith('billionaire-kart-tally:') && !k.includes(':trail:'));
  ok(first.page.sent.length === 0 && kept.length === 1, 'an unsent event is kept when the page closes');
  const second = await visit();
  await second.page.pass(5);
  const b = second.page.sent[0];
  ok(b && b.live === false && b.v.visit === kept[0].split(':')[1] && b.e[0].p.track === 'bliss-hills' && b.v.visitor === visitor, 'the next visit sends it under the old visit and the same visitor');
  ok(![...store.keys()].some(k => k === kept[0]) && second.page.sent[0].v.visit !== undefined, 'and forgets it once the server has it');
  await second.page.pass(60);
  ok(second.page.sent.at(-1).v.nth >= 3 && second.page.sent.at(-1).v.visit !== b.v.visit, 'the new visit then reports as itself');
}

// 5. a server that fails on a batch does not get it forever; an address with no tally turns it off
{
  const failing = await visit({ respond: () => 500 });
  failing.track('screen', { name: 'main' });
  await failing.page.pass(3600);
  const tries = failing.page.sent.filter(b => b.e.length).length;
  ok(tries === 3, `a batch the server fails on is tried three times, then dropped (tried ${tries})`);
  const none = await visit({ respond: () => 404 });
  none.track('screen', { name: 'main' });
  await none.page.pass(600);
  ok(none.page.sent.length === 1, 'a 404 stops the tally for the visit');
}

// 6. the App Store's edition: on as everywhere, until the player turns it off; then nothing is recorded, kept, or sent, and the id is gone
{
  const { default: P } = await import('../src/platform/platform.js');
  const ours = () => [...store.keys()].filter(k => k.startsWith('billionaire-kart-tally')).sort().join();
  P.edition = 'store';
  store.clear();
  const { track, context, sharing, share, whenLeaving, page, eraseVisitor, hasVisitor } = await visit();
  whenLeaving(() => ({ screen: 'title' }));
  track('screen', { name: 'main' }); await page.pass(15);
  const first = page.sent[0];
  ok(sharing() && first?.e.length === 1 && first.v.nth === 1, 'App Store edition: on from the start, with nothing to ask');
  track('screen', { name: 'options' });
  share(false);
  const sent = page.sent.length;
  track('screen', { name: 'main' }); context({ quality: 'high' }); await page.pass(30); page.listeners.pagehide?.(); await settle();
  page.hidden = true; page.listeners.visibilitychange(); await page.pass(2400); page.hidden = false; page.listeners.visibilitychange(); await page.pass(30);
  ok(!sharing() && page.sent.length === sent && ours() === 'billionaire-kart-tally-on', 'turned off: nothing more is sent, and the id and the unsent events are gone');
  let erased;
  await eraseVisitor(async id => { erased = id; });
  ok(erased === first.v.visitor && !hasVisitor(), 'turning off still lets the player delete their previous visit on this page');
  store.set('billionaire-kart-tally:left-over', '{}');
  const later = await visit();
  later.track('screen', { name: 'title' }); await later.page.pass(60);
  ok(!later.sharing() && later.page.sent.length === 0 && later.page.tick === null && ours() === 'billionaire-kart-tally-on', 'the next launch remembers it: nothing sent, nothing left, no timer');
  later.share(true); later.track('screen', { name: 'options' }); await later.page.pass(15);
  const again = later.page.sent[0];
  ok(later.sharing() && again?.e.length === 1 && again.v.visitor !== first.v.visitor && again.v.nth === 1 && ours().replace(/,billionaire-kart-tally:trail:[^,]+$/, '') === 'billionaire-kart-tally', 'turned on again: a new visitor, whose first visit this is');
  // turned off and on while a batch is on its way: what the new visitor has to say is not mistaken for it
  later.track('a'); let arrive; const post = globalThis.fetch;
  globalThis.fetch = (...a) => new Promise(r => { arrive = () => r(post(...a)); });
  later.page.pass(15); await settle();
  later.share(false); later.share(true); later.track('b');
  globalThis.fetch = post; arrive?.(); await settle(); await later.page.pass(30);
  const b = later.page.sent.at(-1);
  ok(arrive && b.e.map(e => e.n).join() === 'b' && b.v.visitor !== again.v.visitor, 'off and on during a send: the new visitor loses nothing and inherits nothing');
  P.edition = '';
}

// 7. the player deletes their online data: the server is told who, this device forgets, and nothing more is said this visit
{
  const v = await visit();
  ok(v.hasVisitor(), 'a device with statistics has something to delete');
  const me = JSON.parse(store.get('billionaire-kart-tally')).visitor;
  v.track('screen', { name: 'options' });
  await v.page.pass(60);
  const before = v.page.sent.length;
  v.track('screen', { name: 'erase' });
  let refused = false;
  try { await v.eraseVisitor(async () => { throw new Error('offline'); }); } catch { refused = true; }
  ok(refused && v.hasVisitor(), 'a deletion that did not happen leaves everything as it was');
  let asked = null;
  await v.eraseVisitor(async id => { asked = id; });
  ok(asked === me, 'the server is told which device it is');
  ok(!v.hasVisitor() && ![...store.keys()].some(k => k.startsWith('billionaire-kart-tally')), 'the device keeps no trace of the visitor');
  v.track('screen', { name: 'main' });
  v.page.listeners.visibilitychange();
  v.page.listeners.pagehide();
  await v.page.pass(3600);
  ok(v.page.sent.length === before && !v.hasVisitor(), 'nothing is recorded or sent for the rest of the visit');
  const next = await visit();
  ok(next.hasVisitor() && JSON.parse(store.get('billionaire-kart-tally')).visitor !== me, 'the next visit is a new visitor');
}

// A slow batch cannot overtake deletion, even when the device cannot write a visitor ID.
{
  const v = await visit({ brokenStorage: true });
  let arrive, erased;
  const post = globalThis.fetch;
  globalThis.fetch = (...a) => new Promise(r => { arrive = () => r(post(...a)); });
  v.track('screen', { name: 'main' }); await v.page.pass(15);
  const done = v.eraseVisitor(async id => { erased = id; });
  for (let i = 0; i < 52; i++) { clock += 100; await v.page.due(); }
  ok(v.hasVisitor() && arrive && !erased, 'deletion waits for a slow statistics post');
  globalThis.fetch = post; arrive?.(); await done;
  ok(erased && erased === v.page.sent[0]?.v.visitor && !v.hasVisitor(), 'with no storage, delete the in-memory visit that was actually sent');
}

// 8. the codes in links: each device has one for its own address, each link sent gets another, and a visit says whose it came by
{
  store.clear(); tab.clear();
  const first = await visit(); first.track('screen', { name: 'title' }); await first.page.pass(15);
  const own = first.ownCode(), sent = [first.newCode(), first.newCode()];
  ok([own, ...sent].every(c => /^[A-Za-z0-9]{10}$/.test(c)) && new Set([own, ...sent]).size === 3, 'a code of its own for the address and for every link sent');
  ok(first.page.sent[0].v.code === own && first.page.sent[0].v.via === undefined && !JSON.stringify(first.page.sent[0].v.visitor).includes(own), 'the visit says which code is this device’s');
  tab.clear();
  const back = await visit({ search: `?i=${own}` }); back.track('screen', { name: 'title' }); await back.page.pass(15);
  ok(back.ownCode() === own && back.page.sent.at(-1).v.via === undefined, 'the code stays the same, and one’s own address names nobody');
  store.clear(); tab.clear();
  const friend = await visit({ search: `?room=BCDF&i=${sent[0]}` }); friend.track('screen', { name: 'title' }); await friend.page.pass(15);
  ok(friend.page.sent[0].v.via === sent[0] && friend.ownCode() !== own, 'a friend who opens a link says whose it was');
  const { coded, codeIn } = await import('../src/core/links.js');
  const link = coded('https://game.example/play?room=BCDF', sent[1]);
  ok(link === `https://game.example/play?room=BCDF&i=${sent[1]}` && codeIn(link) === sent[1] && codeIn('https://game.example/?i=%3Cb%3E') === undefined && coded('https://game.example/', null) === 'https://game.example/', 'codes go into addresses and come out again');
  const nowhere = await visit({ host: '127.0.0.1:8765' });
  ok(nowhere.newCode() === null && nowhere.ownCode() === null, 'nothing recorded, no codes');
}

// 9. a page that died: the next one says so at once, with what it was doing, and nobody is called dead who is not
{
  const trail = () => [...store.keys()].filter(k => k.includes(':trail:')), flightOf = () => import(`../src/core/flight.js?visit=${n}`);
  const held = new Set(), locks = { request: (name, fn) => { held.add(name); return fn().then(() => held.delete(name)); }, query: async () => ({ held: [...held].map(name => ({ name })) }) };
  store.clear(); tab.clear();
  const first = await visit({ locks }), { step } = await flightOf();
  first.track('room_enter', { room: 'BCDF', name: 'dan', members: 2 }); first.context({ build: 'abc1234' });
  step('race', { track: 'davos', online: true }); step('build', { at: 'karts', track: 'davos' });
  const was = JSON.parse(store.get(trail()[0]));
  ok(was.doing === 'building' && was.step === 'karts' && was.steps.length === 3, 'each step is written down as it begins');

  // another tab opens meanwhile: the first one holds its lock, so it is alive
  const own = new Map(tab); tab.clear();
  const other = await visit({ died: true, locks }); other.track('screen', { name: 'title' }); await other.page.pass(20);
  ok(!other.page.sent.some(b => b.e.some(e => e.n === 'crash' || e.n === 'vanished')) && trail().length === 2, 'a game open in another tab is not taken for a dead one');
  other.page.listeners.pagehide(); await settle();
  ok(trail().length === 1, 'a page that closes takes its trail along');

  // the first tab's page dies, and the tab loads the game again
  held.clear(); tab.clear(); for (const [k, v] of own) tab.set(k, v); clock += 4000;
  const next = await visit({ died: true, locks, type: 'reload' }); await settle(); await settle();
  const b = next.page.sent[0], c = b?.e.find(e => e.n === 'crash');
  ok(c && b.v.visit === was.v.visit && b.live === false && c.s === 1000000, 'the next start reports it before anything else, under the visit that it ended');
  ok(c?.p.sure === 'likely' && c.p.doing === 'building' && c.p.step === 'karts' && c.p.track === 'davos' && c.p.online === true && b.v.build === 'abc1234', 'with what the game was doing, and in which version');
  ok(!/BCDF|dan"/.test(JSON.stringify(c?.p)), 'no room code and no name goes along');
  ok(!trail().includes('billionaire-kart-tally:trail:' + was.v.visit), 'and once only');

  // gone from another tab, or much later: perhaps a crash, perhaps not, and it says so
  const { step: at } = await flightOf(); at('racing', { track: 'davos' });
  held.clear(); tab.clear(); clock += 3600000;
  const late = await visit({ died: true, locks }); await settle(); await settle();
  ok(late.page.sent[0]?.e.some(e => e.n === 'vanished' && e.p.sure === 'possible'), 'a page that is just gone is not called a crash');
  // put away first: systems end those all the time
  late.page.hidden = true; late.page.listeners.visibilitychange(); await settle(); held.clear(); clock += 60000;
  const after = await visit({ died: true, locks }); await after.page.pass(15);
  ok(!after.page.sent.some(x => x.e.some(e => e.n === 'crash' || e.n === 'vanished')), 'a page that ended off the screen is neither');

  // what is wrong does not wait, a loop does not flood, and addresses lose what they carry
  after.page.sent.length = 0;
  for (let i = 0; i < 50; i++) after.page.listeners.unhandledrejection({ reason: Object.assign(new Error('bad https://x.test/play?room=BCDF&i=abc at 7'), { stack: 'f@http://localhost:5210/src/a.js?room=BCDF:3:9\nother@https://x.test/src/BCDF.js:8:4' }) });
  clock += 2000; await after.page.due();
  const errors = after.page.sent.flatMap(x => x.e).filter(e => e.n === 'error');
  ok(errors.length === 2 && errors[0].p.stack === 'bkapp://game/src/a.js:3:9' && !JSON.stringify(errors).includes('BCDF'), 'an error arrives within two seconds, twice at most, without the room in its addresses');
  // the page stood still
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => clock, getEntriesByType: () => [] } });
  await after.page.pass(5); after.page.sent.length = 0; clock += 14000; await after.page.pass(10);
  const froze = after.page.sent.flatMap(x => x.e).find(e => e.n === 'freeze');
  ok(froze?.p.ms === 14000, 'a page that stood still for seconds says for how long');

  // A suspended timer can run after document.hidden changes, before visibilitychange is delivered.
  const page = after.page;
  page.hidden = true; page.listeners.visibilitychange(); await settle();
  await page.pass(10);
  clock += 55000; page.hidden = false; page.tick(); await settle();
  page.listeners.visibilitychange(); await page.pass(15);
  ok(page.sent.flatMap(x => x.e).filter(e => e.n === 'freeze').length === 1,
    'a delayed timer just ahead of the resume notice does not report background time as a freeze');
  clock += 8000; await page.pass(10);
  ok(page.sent.flatMap(x => x.e).filter(e => e.n === 'freeze').at(-1)?.p.ms === 8000,
    'a new foreground freeze after resuming is still measured');

  // Play pressed while the scripts were loading: the browser has said goodbye before the tally could hear it
  const pressed = async (to, then) => {
    for (const k of trail()) store.delete(k); held.clear(); tab.clear();
    const front = await visit({ locks, site: true }); front.track('page', { name: 'front' }); front.track('press', { on: 'front', to, play: to.startsWith('/play') || undefined }); then?.(front);
    held.clear(); clock += 1000;
    const game = await visit({ died: true, locks }); await settle(); await settle(); await game.page.pass(5);
    return game.page.sent.some(x => x.e.some(e => e.n === 'crash'));
  };
  ok(!await pressed('/play?race=davos'), 'a page left through its own link is no crash, though it never said goodbye');
  ok(await pressed('store.example.com') && await pressed('/#tracks') && await pressed('/play', p => p.track('section', { part: 'racers' })), 'a press that leads nowhere else, or something after it, does not hide one');
}

// A bundled app may have nothing left of WebKit's storage. Its disk copy stays until a successful POST.
{
  const { default: P } = await import('../src/platform/platform.js');
  P.edition = 'store'; P.mode = 'bundled'; P.liveOrigin = '';
  const witness = { id: 'synthetic', by: 'web_process', kind: 'page_ended', at: clock, samples: [{ ago: 150, span: 1000, frames: 34 }] };
  P.problems = [witness];
  const declined = await visit({ brokenStorage: true });
  declined.savedChoice(false); await declined.page.pass(20);
  ok(!declined.sharing() && !declined.page.sent.length && !P.problems.length, 'the saved switch wins over a new browser store and any pending app report');
  const ids = [];
  P.problems = [{ ...witness, at: clock }]; P.problemsTaken = ack => ids.push(...ack);
  P.lastTrail = JSON.stringify({ v: { visit: crypto.randomUUID(), visitor: crypto.randomUUID(), build: 'abc1234' }, at: clock, began: clock - 5000, doing: 'building', step: 'karts', steps: [] });
  const restarted = await visit({ brokenStorage: true, respond: n => n ? 204 : 503 });
  restarted.savedChoice(true); await settle(); await settle();
  await restarted.page.pass(5);
  ok(!ids.length && restarted.page.sent[0].e.at(-1).p.uid === 'synthetic', 'a failed POST does not acknowledge an app report, even with the earlier trail matched');
  ok(restarted.page.sent[0].e.at(-1).p.app?.samples?.[0].frames === 34, 'a restart keeps the measurements the app held when WebKit ended');
  await restarted.page.pass(30);
  ok(ids.join() === 'synthetic' && restarted.page.sent.some(b => b.live && b.e.some(e => e.n === 'restart')), 'the app sees one acknowledgment after retry, and the restart reaches the server before boot finishes');

  P.problems = [{ kind: 'reloaded', ms: 759885, id: 'age', at: clock }, { kind: 'app_hang', ms: 1018, id: 'hang', at: clock }];
  const loaded = await visit();
  loaded.savedChoice(true); await settle(); await settle();
  const trail = (await import(`../src/core/flight.js?visit=${n}`)).now().steps;
  ok(trail.some(([, name, p]) => name === 'app_problem' && p.kind === 'reloaded' && p.ms === 759885) &&
    trail.some(([, name, p]) => name === 'app_problem' && p.kind === 'app_hang' && p.ms === 1018), 'the app trail distinguishes prior page age from a measured hang');
  await loaded.page.pass(15);
}

// A bundled game's web view can go away between races, or return while a request from the old visit is pending.
{
  const { default: P } = await import('../src/platform/platform.js');
  const listeners = {}, original = P.on;
  P.native = true; P.edition = 'store'; P.mode = 'bundled'; P.liveOrigin = '';
  P.on = (name, fn) => { listeners[name] = fn; };
  const pending = () => [...store].filter(([k]) => /^billionaire-kart-tally:[a-f0-9]/.test(k)).map(([, text]) => JSON.parse(text));
  const app = async respond => {
    const v = await visit({ respond });
    v.savedChoice(true); await settle();
    return v;
  };
  const advance = async (page, ms) => { clock += ms; await page.due(); };
  store.clear(); tab.clear();

  const originalAck = P.problemsTaken, acknowledged = [], recording = [];
  P.problemsTaken = ids => acknowledged.push(...ids);
  P.frameSample = () => {};
  P.problems = [{ kind: 'stall', id: 'old-page', ms: 7000, at: clock }];
  const monitored = await app(() => 204);
  performance.now = () => clock;
  monitored.monitorFrames(active => recording.push(active));
  monitored.track('screen', { name: 'options' });
  await monitored.page.pass(10);
  listeners.pause({ reason: 'inactive' });
  listeners.stall({ uid: 'hidden' });
  listeners.resume({ reason: 'inactive' });
  await monitored.page.pass(10);
  clock += 8000;
  listeners.stall({ uid: 'same-page', signal: 'page', ms: 8000, samples: [{ ago: 0, span: 9000, menu: 7900 }] });
  await monitored.page.pass(15);
  const freezes = monitored.page.sent.flatMap(b => b.e).filter(e => e.n === 'freeze');
  ok(freezes.length === 1 && freezes[0].p.samples?.[0].menu === 7900 && freezes[0].p.steps.length &&
    acknowledged.join() === 'same-page', 'a native stall keeps the current trail and replaces the delayed timer, with one acknowledgment on this visit');
  monitored.share(false);
  ok(recording.join() === 'true,false,true,false', 'frame recording stops while covered and on opt-out');
  P.frameSample = null; P.problemsTaken = originalAck; P.problems = [];
  store.clear(); tab.clear();

  // Native overlays and inactive windows can suspend timers while the web
  // view remains visible. Returning from one pause can leave another in force.
  const covered = await app(() => 204), view = covered.page;
  performance.now = () => clock;
  covered.track('screen', { name: 'main' });
  await view.pass(10);
  const report = await import(`../src/core/flight.js?visit=${n}`);
  report.step('race', { track: 'davos' });
  listeners.pause({ reason: 'inactive' });
  listeners.pause({ reason: 'background' });
  view.hidden = true; view.listeners.visibilitychange();
  view.hidden = false; view.listeners.visibilitychange();
  listeners.resume({ reason: 'background' });
  await view.pass(70);
  clock += 20000;
  await advance(view, 0);
  listeners.resume({ reason: 'inactive' });
  listeners.pause({ reason: 'headphones' });   // no matching resume
  await view.pass(5);
  report.step('racing');
  covered.track('screen', { name: 'options' });
  await view.pass(10);
  const eventsBeforeStall = view.sent.flatMap(b => b.e);
  ok(view.sent.at(-1)?.active === 25 && !eventsBeforeStall.some(e => e.n === 'freeze' || e.n === 'race_late') &&
    eventsBeforeStall.filter(e => e.n === 'back').length === 1,
    'overlapping native pauses do not count as play or a frozen game when the web view is visible');
  clock += 20000;
  await view.pass(10);
  ok(view.sent.flatMap(b => b.e).filter(e => e.n === 'freeze').length === 1,
    'after a native resume a later visible stall still reports once');
  store.clear(); tab.clear();

  // Longer than the browser's 400-event buffer. The last few events have no timer turn to reach storage.
  const first = await app(() => 0);
  first.context({ build: 'old-build', hw: { network: 'none' } });
  const start = clock;
  first.track('race_start', { track: 'davos' });
  await first.page.pass(90);
  for (let i = 0; i < 415; i++) first.track('screen', { name: i < 10 ? '界'.repeat(3000) : 'main' });
  first.track('race_end', { track: 'davos', rank: 1 });
  const old = pending()[0]?.v.visit;
  ok(old && pending().flatMap(j => j.e).length === 417, 'a long offline game keeps the start through the finish, even if closed immediately');

  let status = 503;
  const next = await app(() => status), { page } = next;
  next.track('boot');
  await page.pass(180);
  ok(page.sent.length >= 3 && page.sent.length <= 5 && page.sent.every(b => !b.live && b.e[0].s === 1), 'repeated server failures back off without discarding the original batch');
  const failed = page.sent.length;
  status = 200; // a captive portal
  page.listeners.online(); await advance(page, 300);
  status = 429;
  listeners.resume({ reason: 'background' }); await advance(page, 300);
  ok(page.sent.length === failed + 2 && page.sent.slice(-2).every(b => b.e[0].s === 1) && pending().flatMap(j => j.e).length === 418, 'a login page and rate limiting leave all chunks pending');

  status = 204;
  const attempts = page.sent.length;
  listeners.device({ network: 'cellular' }); await advance(page, 300);
  ok(page.sent.length === attempts + 1, 'a native network change wakes the sender during backoff');
  for (let i = 0; i < 30 && pending().length; i++) await advance(page, 450);
  const sent = page.sent.slice(attempts), replay = sent.filter(b => !b.live), events = replay.flatMap(b => b.e);
  ok(sent.every(b => Buffer.byteLength(JSON.stringify(b)) <= 56000) && events.length === 417 && events.every((e, i) => e.s === i + 1) &&
    events[0].t === start && events.at(-1).p.rank === 1 && replay.every(b => b.v.visit === old && b.v.build === 'old-build' && b.active === 90 && b.sent > b.e.at(-1).t),
    'all chunks replay in sequence under the original visit, with the original times, within the UTF-8 request limit');
  ok(!pending().length && sent.at(-1).live && sent.at(-1).v.visit !== old && sent.at(-1).e[0].n === 'boot', 'replay drains through the current visit and removes acknowledged data');

  // The old POST finishes after a long suspension. Both visits started with event number one.
  const delayed = await app(() => 204);
  const post = globalThis.fetch;
  let finish;
  globalThis.fetch = (...args) => new Promise(resolve => { finish = () => resolve(post(...args)); });
  delayed.track('race_end');
  delayed.page.hidden = true; delayed.page.listeners.visibilitychange();
  clock += 31 * 60000;
  delayed.page.hidden = false; delayed.page.listeners.visibilitychange();
  delayed.track('screen', { name: 'main' });
  globalThis.fetch = post; finish(); await settle();
  await advance(delayed.page, 500);
  const [a, b] = delayed.page.sent;
  ok(a?.v.visit !== b?.v.visit && b?.live && b.e[0]?.s === 1 && b.e[0].p.name === 'main' && !pending().length, 'a late acknowledgment cannot delete a new visit’s first event');

  status = 0;
  const paused = await app(() => status);
  paused.track('lap');
  await paused.page.pass(60);
  status = 204;
  paused.page.listeners.online(); await advance(paused.page, 300);
  ok(paused.page.sent.length === 1 && paused.page.sent[0].e[0].n === 'lap' && !pending().length, 'online wakes the sender without waiting for the next timer tick');

  const interrupted = await app(() => 204);
  const restored = globalThis.fetch;
  let disconnect;
  globalThis.fetch = () => new Promise((_, reject) => { disconnect = () => reject(new TypeError('lost connection')); });
  interrupted.track('boot'); await advance(interrupted.page, 300);
  interrupted.track('lap');
  interrupted.page.listeners.online(); await advance(interrupted.page, 300);
  globalThis.fetch = restored; disconnect(); await settle(); await advance(interrupted.page, 500);
  ok(interrupted.page.sent.length === 1 && interrupted.page.sent[0].e.map(e => e.n).join() === 'boot,lap' && !pending().length,
    'a reconnect while the old request is failing retries promptly, including events added during the request');

  const privateGame = await app(() => 503);
  for (let i = 0; i < 450; i++) privateGame.track('screen', { name: 'x'.repeat(2900) });
  listeners.pause({ reason: 'background' });
  ok(pending().reduce((n, j) => n + JSON.stringify(j).length, 0) <= 1000000 && pending().some(j => j.e.at(-1).s === 450), 'offline storage is bounded and keeps the most recent play');
  privateGame.share(false);
  privateGame.page.listeners.online(); listeners.resume({ reason: 'background' }); await privateGame.page.pass(30);
  ok(!pending().length && !privateGame.page.sent.length, 'turning statistics off clears every chunk and reconnect cannot restore them');
  // iOS Settings can be changed while the app is closed or next to the game on an iPad.
  const had = P.has, set = P.setStatistics, changes = [];
  P.has = name => name === 'statistics';
  P.setStatistics = (on, migrate) => changes.push({ on, migrate });
  const saved = { settings: {}, set(k, v) { this.settings[k] = v; } };
  const loadApp = async (choice, respond) => {
    P.statistics = choice;
    const v = await visit({ respond });
    v.bindStatistics(saved);
    await settle();
    return v;
  };
  store.clear();
  const fresh = await loadApp(null, () => 0);
  fresh.track('boot'); await fresh.page.pass(15);
  const oldId = pending()[0]?.v.visitor;
  ok(oldId && !changes.length, 'iOS Settings: default on without overwriting an unset preference');
  P.problems = [{ kind: 'start_failed', id: 'offline', at: clock }];
  const change = on => { P.statistics = on; listeners.statistics({ on }); };
  const off = await loadApp(undefined);
  off.track('boot'); await off.page.pass(30);
  ok(!off.page.sent.length && pending().length && !off.newCode(), 'a new page waits for native confirmation even when the old page had sharing on');
  change(false); // Settings switched off between navigation and the new page's hello
  off.track('boot'); await off.page.pass(30);
  ok(!off.sharing() && !off.page.sent.length && !pending().length && !P.problems.length && !off.newCode() && saved.settings.statistics === false,
    'cold Settings opt-out clears offline events and native reports before any network traffic');
  let erased;
  await off.eraseVisitor(async id => { erased = id; });
  ok(erased === oldId && !off.hasVisitor() && !changes.length, 'cold opt-out keeps the deletion proof only in memory and deletion leaves Settings alone');
  const back = await loadApp(true);
  back.track('boot'); await back.page.pass(15);
  ok(back.sharing() && saved.settings.statistics && back.page.sent[0]?.v.visitor !== oldId && back.page.sent.length === 1,
    'an explicit Settings opt-in beats both stale off copies and starts fresh');
  change(false);
  listeners.resume({ reason: 'background' });
  back.page.listeners.online();
  back.track('screen'); await back.page.pass(30);
  ok(!saved.settings.statistics && !pending().length && back.page.sent.length === 1, 'Settings off before foreground suppresses replay on resume and reconnect');
  change(true);
  back.track('boot'); await back.page.pass(15);
  ok(saved.settings.statistics && back.page.sent.length === 2 && !changes.length, 'live re-enable works without echoing native events back as user edits');
  await back.eraseVisitor(async () => {});
  change(true);
  back.track('boot'); await back.page.pass(15);
  ok(!back.hasVisitor() && back.page.sent.length === 2, 'a repeated Settings value cannot restart a deleted visit');
  store.set('billionaire-kart-tally-on', '0');
  const migrated = await loadApp(null);
  ok(!migrated.sharing() && changes.length === 1 && changes[0].migrate && !changes[0].on, 'even a WebKit-only opt-out migrates to Settings');
  P.has = had; P.setStatistics = set; P.statistics = undefined;
  P.native = false; P.on = original;
}

// Play on TV (src/game/tv-tally.js). The stand-in app says where the game is; each time on a TV is told of once, however it ends.
{
  const { default: P } = await import('../src/platform/platform.js'), { display, on } = P;
  const listeners = {}, TV = { w: 3840, h: 2160, hz: 60 };
  let where = { external: null, using: 'device' };
  Object.assign(P, { native: true, edition: '', mode: 'bundled', liveOrigin: '', display: { get external() { return where.external; }, get using() { return where.using; }, get handset() { return where.using === 'external'; } }, on: (name, fn) => { (listeners[name] ||= []).push(fn); return () => {}; } });
  const hear = (name, d) => { for (const fn of listeners[name] || []) fn(d); };
  const game = () => ({ input: {}, save: {}, gfx: {}, menus: { visible: true, screen: { spec: { name: 'main' } } } });
  /** A page in the app. `at`: what the app says once the page says hello. */
  const app = async ({ at = { external: null, using: 'device' }, ...how } = {}) => {
    for (const k in listeners) delete listeners[k];
    const v = await visit({ search: '', referrer: '', respond: () => 0, ...how }), tv = await import(`../src/game/tv-tally.js?visit=${n}`), flight = await import(`../src/core/flight.js?visit=${n}`), mine = game();
    v.savedChoice();
    const say = d => { where = { external: d.external, using: d.using }; hear('display', d); };
    say(at); tv.tvTally(mine); v.askApp();
    return { ...v, tv, flight, game: mine, say, tick: async s => { for (let i = 1; i <= s; i++) { clock += 1000; v.page.second?.(); if (i % 5 === 0) v.page.tick(); await settle(); } } };
  };
  const jobs = () => [...store].filter(([k]) => /^billionaire-kart-tally:[a-f0-9]/.test(k)).map(([, text]) => JSON.parse(text));
  const said = (name, all = jobs()) => all.flatMap(j => j.e).filter(e => (name ? e.n === name : /^tv_/.test(e.n)) && e.s !== 999999);
  const here = { external: TV, using: 'device' }, there = { external: TV, using: 'external' }, none = { external: null, using: 'device' };
  const steps = [[9000, 'found'], [8000, 'auto'], [40, "Ada's Bedroom TV"], [30, 'gone'], 'x'];
  store.clear(); tab.clear();

  // every field, and never a word that is not one of the codes
  const a = await app();
  a.say({ ...here, link: 'airplay', name: "Ada's Bedroom TV" });
  a.say({ ...here, link: "Ada's Bedroom TV", failed: true, why: 'no_scene', by: 'auto', ms: 5012.4, steps });
  a.say({ ...there, link: 'airplay', by: 'auto', ms: 812 });
  const [found] = said('tv_found'), [fail] = said('tv_fail'), [on1] = said('tv_on');
  ok(found.p.w === 3840 && found.p.hz === 60 && found.p.link === 'airplay' && found.p.screen === 'main' && found.p.launch === true && found.p.racing === false, 'TV: a TV that is there at the start is found once, at launch: ' + JSON.stringify(found.p));
  ok(fail.p.why === 'no_scene' && fail.p.by === 'auto' && fail.p.ms === 5012 && fail.p.w === 3840 && fail.p.link === 'airplay' && fail.p.nth === 1 && JSON.stringify(fail.p.steps) === '[[9000,"found"],[8000,"auto"],[30,"gone"]]' && fail.p.trail.some(s => s[1] === 'tv_found'), 'TV: a move that failed has the app’s reason and steps, and the trail beside them: ' + JSON.stringify(fail.p));
  ok(on1.p.by === 'auto' && on1.p.ms === 812 && on1.p.controls === 'handset' && on1.p.nth === 2 && !('again' in on1.p), 'TV: the move that worked: ' + JSON.stringify(on1.p));
  ok(!JSON.stringify([...store]).includes('Bedroom'), 'TV: a name never gets into what is kept');
  const v1 = jobs().find(j => j.e.some(e => e.n === 'tv_on')).v;
  ok(v1.tv === true && a.flight.now().tv.link === 'airplay' && a.flight.now().tv.w === 3840, 'TV: the visit says so, and so would a problem report now');

  // the first press, a race, and the TV is gone in the middle of it
  await a.tick(7);
  hear('displayInput', { steer: 0, gas: false, brake: false, fire: false, lifted: true });
  await a.tick(2);
  hear('displayInput', { steer: 0.4 }); await a.tick(1); hear('displayInput', { action: 'confirm' });
  const { RaceTally } = await import(`../src/game/race-tally.js?visit=${n}`);
  const kart = { racer: { id: 'demis' }, raceDistance: 0, lapTimes: [22], rank: 1, stats: {} }, race = { time: 0, distance: 1000, players: [kart], karts: [kart], state: 'racing' };
  kart.race = race;
  const begin = () => { a.game.session = { race, app: a.game, phase: 'racing', config: { trackId: 'davos' } }; return new RaceTally(a.game.session); };
  const one = begin();
  one.frame(0.016); one.event('kart', { type: 'lap', data: 2 }, kart); one.end('finished'); begin();
  ok(['race_start', 'race_progress', 'lap', 'race_end'].every(name => said(name)[0]?.p.tv === true), 'TV: a race there says so from start to finish');
  a.say({ ...none, why: 'lost', steps });
  begin();
  ok(said('race_start').at(-1).p.tv === undefined && a.flight.now().tv === undefined, 'TV: and a race on the phone does not say so');

  // a screen that flickers is one connection; three losses are a problem, once
  clock += 500; a.say(here);
  const off = said('tv_off');
  ok(off.length === 1 && off[0].p.why === 'lost' && off[0].p.seconds === 10 && off[0].p.races === 2 && off[0].p.finished === 1 && off[0].p.first_input === 9 && off[0].p.racing === true && off[0].p.link === 'airplay' && off[0].p.steps.length === 3, 'TV: lost in the second race: ' + JSON.stringify(off[0]?.p));
  ok(said('tv_found').length === 1, 'TV: gone for half a second is the same connection');
  for (let i = 0; i < 4; i++) { a.say({ ...there, by: 'auto', ms: 700 }); await a.tick(5); a.say({ ...none, why: 'lost', steps }); clock += 5000; a.say({ ...here, link: 'airplay' }); }
  const drops = said('tv_drops');
  ok(drops.length === 1 && drops[0].p.times === 3 && drops[0].p.seconds === 16 && drops[0].p.link === 'airplay' && drops[0].p.steps.length === 3 && drops[0].p.trail.length > 3 && said('tv_off').length === 5 && said('tv_found').length === 5, 'TV: the third loss is told of once, with its steps and the trail: ' + JSON.stringify(drops.map(d => [d.p.times, d.p.seconds])));

  // nothing pressed while a menu waits: once each time, and never while a race runs or the game is covered
  a.game.session = null;
  a.say({ ...there, by: 'player', ms: 900 });
  await a.tick(44);
  ok(!said('tv_idle').length, 'TV: 44 seconds are not idle yet');
  hear('pause', { reason: 'overlay' }); await a.tick(60); hear('resume', { reason: 'overlay' });
  a.game.menus.visible = false; await a.tick(60); a.game.menus.visible = true;
  await a.tick(44); hear('displayInput', { action: 'down' }); await a.tick(44);
  ok(!said('tv_idle').length, 'TV: nor is a game that is covered, a race, or a player who presses something');
  await a.tick(90);
  ok(said('tv_idle').length === 1 && said('tv_idle')[0].p.screen === 'main' && said('tv_idle')[0].p.controls === 'handset', 'TV: 45 seconds with a menu waiting are, once');
  a.say({ ...here, failed: true, why: 'controller', by: 'player', ms: 300000, steps });
  ok(said('tv_off').at(-1).p.why === 'controller' && said('tv_off').at(-1).p.first_input === 148 && said('tv_fail').at(-1).p.why === 'controller' && said('tv_fail').at(-1).p.nth === said('tv_on').at(-1).p.nth, 'TV: a controller that fails there ends the time on the TV and is a problem: ' + JSON.stringify(said('tv_off').at(-1).p));

  // the page is loaded again with the game on the TV: the old page says its part, and the new one goes on without a move
  a.say({ ...there, by: 'auto', ms: 700 }); await a.tick(20);
  a.page.listeners.pagehide(); await settle();
  const b = await app({ at: there });
  ok(said('tv_off').at(-1).p.why === 'page_ended' && said('tv_off').at(-1).p.seconds === 20 && jobs().flatMap(j => j.e).filter(e => e.s === 999999).length === 1, 'TV: a page that is left says it was on the TV until then: ' + JSON.stringify(said('tv_off').at(-1).p));
  const again = said('tv_on').at(-1);
  ok(again.p.again === true && again.p.by === undefined && again.p.nth === undefined && said('tv_on').length === 8, 'TV: the next page says that it was there already');

  // that page dies without a word, and the app brings the game home: the next one tells of it, once, for the visit it was in
  await b.tick(35); b.say({ ...there, by: 'auto' });
  const visitB = jobs().find(j => j.e.some(e => e.p?.again)).v.visit, wasOn = b.flight.now().tv;
  const c = await app({ at: here, died: true, respond: () => 204 }); await c.page.pass(15); await c.page.pass(15);
  const batches = c.page.sent, last = batches.flatMap(x => x.e.map(e => ({ ...e, visit: x.v.visit }))).filter(e => e.visit === visitB);
  ok(last.filter(e => e.n === 'tv_off').length === 1 && last.find(e => e.n === 'tv_off').p.why === 'page_ended' && last.find(e => e.n === 'tv_off').p.seconds >= 20 && last.find(e => e.n === 'crash' || e.n === 'vanished')?.p.tv?.w === wasOn.w, 'TV: a page that died there is told of by the next one, and its crash says it was on a TV: ' + JSON.stringify(last.map(e => [e.n, e.p.seconds])));
  ok(!batches.some(x => x.live && x.e.some(e => e.n === 'tv_off')) && !jobs().some(j => j.e.some(e => e.n === 'tv_off')), 'TV: and no other visit says it too');
  c.page.listeners.pagehide(); await settle(); store.clear(); tab.clear();

  // an app from before the reasons: only what can be seen from here
  const d = await app();
  d.say(here); d.tv.tvAsked(); clock += 1200; d.say({ ...here, failed: true });
  d.tv.tvAsked(); clock += 6000; d.tv.tvGaveUp(); clock += 100; d.say({ ...here, failed: true });
  d.tv.tvAsked(); clock += 300; d.tv.tvCalledOff();
  d.tv.tvAsked(); clock += 800; d.say(none);
  d.say(here); d.say({ ...here, failed: true });
  const olds = said('tv_fail').map(e => [e.p.why, e.p.by, e.p.ms, e.p.nth, 'link' in e.p, 'steps' in e.p, e.p.trail?.length > 0].join());
  ok(olds.join(' ') === 'unknown,player,1200,1,false,false,true unknown,player,6000,2,false,false,true unknown,player,800,3,false,false,true unknown,auto,,4,false,false,true', 'TV, older app: failed, given up on, gone meanwhile, and one that nobody asked for are four failures, and one called off is none: ' + olds.join(' '));
  clock += 5000; d.say(here); d.tv.tvAsked(); clock += 900; d.say(there); await d.tick(3); d.say(here);
  d.tv.tvAsked(); clock += 6000; d.tv.tvGaveUp(); clock += 60000; d.say(there); d.say(none);
  const on2 = said('tv_on').map(e => [e.p.by, e.p.ms, e.p.nth].join()), off2 = said('tv_off').map(e => [e.p.why, e.p.first_input].join());
  ok(on2.join(' ') === 'player,900,5 auto,,7' && off2.join(' ') === ', ,' && !said('tv_off').some(e => 'why' in e.p), 'TV, older app: who moved it is known, and why it came back is not: a TV that is gone may be a phone that was locked: ' + on2.join(' ') + ' / ' + off2.join(' '));
  d.page.listeners.pagehide(); await settle(); store.clear(); tab.clear();

  // an iPhone that is locked loses the TV, which nobody unplugged: the same connection when it is back, on the way out or in
  const g = await app();
  for (const early of [true, false]) {
    g.say({ ...there, link: 'cable', by: 'auto', ms: 700 }); await g.tick(5);
    if (early) hear('pause', { reason: 'background' });
    g.say({ ...here, link: 'cable', why: 'background' }); g.say(none);
    if (!early) hear('pause', { reason: 'background' });
    clock += 600000; hear('resume', { reason: 'background' }); g.say({ ...here, link: 'cable' });
  }
  ok(said('tv_found').length === 1 && said('tv_off').map(e => e.p.why + e.p.seconds).join() === 'background5,background5' && !said('tv_drops').length, 'TV: a phone that was locked finds the same TV again, and lost none: ' + said().map(e => e.n));
  hear('pause', { reason: 'inactive' }); g.say(none); clock += 60000; g.say(here); hear('resume', { reason: 'inactive' });
  ok(said('tv_found').length === 2, 'TV: disconnected and connected again in Control Center is another connection');
  hear('pause', { reason: 'background' }); g.say(none); clock += 60000; hear('resume', { reason: 'background' }); clock += 60000; g.say(here);
  ok(said('tv_found').length === 3 && said('tv_found')[2].p.link === undefined, 'TV: so is one that was pulled out while the app was away, and it is not known by the old cable');
  g.page.listeners.pagehide(); await settle(); store.clear(); tab.clear();

  // a phone that is being locked turns the TV off first, and an iPhone brings the app to the front once more before it is put away:
  // that is no lost TV, however often. One that goes while the player stays is
  const k = await app(), gone = () => { k.say({ ...here, link: 'cable', why: 'lost', steps }); k.say(none); };
  const go = async () => { k.say({ ...there, link: 'cable', by: 'auto', ms: 700 }); await k.tick(5); };
  for (let i = 0; i < 4; i++) {
    await go(); if (i % 2) hear('pause', { reason: 'inactive' }); gone(); ok(said('tv_off').length === i, 'TV: a loss waits until it is clear');
    clock += 1100; hear('resume', { reason: 'inactive' }); hear('pause', { reason: 'inactive' }); hear('pause', { reason: 'background' });
    clock += 60000; hear('resume', { reason: 'background' }); hear('resume', { reason: 'inactive' }); k.say({ ...here, link: 'cable' });
  }
  ok(said('tv_off').map(e => e.p.why + e.p.seconds + !!e.p.steps).join() === Array(4).fill('background5false').join() && !said('tv_drops').length && said('tv_found').length === 1, 'TV: four locks are four locks: ' + said('tv_off').map(e => e.p.why));
  await go(); const at = clock; gone(); clock += 4900; await k.page.due(); const waiting = said('tv_off').length; clock += 100; await k.page.due();
  ok(waiting === 4 && said('tv_off').at(-1).p.why === 'lost' && said('tv_off').at(-1).p.steps.length === 3 && said('tv_off').at(-1).t === at, 'TV: with the player still there it is a loss, of the moment it went');
  k.say({ ...here, link: 'cable' }); await go(); hear('pause', { reason: 'inactive' }); gone(); hear('resume', { reason: 'inactive' }); clock += 5000; await k.page.due();
  ok(said('tv_off').length === 6 && said('tv_off').at(-1).p.why === 'lost' && !said('tv_drops').length, 'TV: AirPlay stopped in Control Center is one, too');
  k.say({ ...here, link: 'cable' }); await go(); gone(); k.say({ ...here, link: 'cable' });
  ok(said().slice(-3).map(e => e.n).join() === 'tv_on,tv_off,tv_drops', 'TV: back before that was clear, it was a loss, the third: ' + said().slice(-3).map(e => e.n));
  await go(); gone(); k.page.listeners.pagehide(); await settle();
  ok(said('tv_off').length === 8 && said('tv_off').at(-1).p.why === 'lost' && said('tv_drops').length === 1 && !jobs().some(j => j.e.some(e => e.s === 999999)), 'TV: a page that ends meanwhile says it, once: ' + said('tv_off').map(e => e.p.why));
  store.clear(); tab.clear();
  const shut = await app();
  shut.say({ ...there, link: 'cable', by: 'auto', ms: 700 }); await shut.tick(5); shut.say({ ...here, link: 'cable', why: 'closed', steps });
  ok(said('tv_off')[0].p.why === 'closed' && said('tv_off')[0].p.steps.length === 3 && !said('tv_drops').length, 'TV: a window that the system closed is no lost TV, and says what came before');
  shut.page.listeners.pagehide(); await settle(); store.clear(); tab.clear();

  // the player leaves for half an hour and the game stays on the TV, as before iOS 27: the first visit ends there, and the next goes on
  const h = await app();
  h.say({ ...there, link: 'cable', by: 'player', ms: 700 }); await h.tick(20);
  const left = clock; h.page.hidden = true; h.page.listeners.visibilitychange();
  clock += 31 * 60000; h.page.hidden = false; h.page.listeners.visibilitychange(); await settle();
  await h.tick(5); h.say({ ...here, why: 'game' });
  const two = jobs().map(j => ({ on: j.e.filter(e => e.n === 'tv_on'), off: j.e.filter(e => e.n === 'tv_off') }));
  ok(two.length === 2 && two.every(j => j.on.length === 1 && j.off.length === 1) && two[0].off[0].p.why === undefined && two[0].off[0].t === left && two[0].off[0].p.seconds >= 20 && two[1].on[0].p.again === true && two[1].off[0].p.why === 'game' && two[1].off[0].p.seconds === 5,
    'TV: a visit that ends with the game on the TV says so, and the next visit takes over from there: ' + JSON.stringify(two.map(j => j.off[0]?.p)));
  h.page.listeners.pagehide(); await settle(); store.clear(); tab.clear();

  // a loose cable, all night
  const l = await app();
  for (let i = 0; i < 400; i++) { l.say({ ...there, link: 'cable', by: 'auto', ms: 700 }); await l.tick(1); l.say({ ...none, why: 'lost', steps }); clock += 4000; l.say({ ...here, failed: true, why: 'no_scene', by: 'auto', ms: 5000, steps }); }
  const night = Object.groupBy(said(), e => e.n);
  ok(night.tv_found.length === 30 && night.tv_on.length <= 30 && night.tv_on.length === night.tv_off.length && night.tv_fail.length === 4 && night.tv_drops.length === 1 && l.flight.now().tv === undefined, 'TV: a TV that goes on and off without end is told of only so often: ' + Object.entries(night).map(([k, v]) => k + ' ' + v.length));
  l.say({ ...there, link: 'cable', by: 'auto', ms: 700 }); l.page.listeners.pagehide(); await settle();
  ok(said('tv_off').length === night.tv_off.length && !jobs().some(j => j.e.some(e => e.s === 999999)), 'TV: nor does that visit say how the last time ended');
  store.clear(); tab.clear();

  // statistics off: nothing is recorded or kept, and what was before never comes back
  P.edition = 'store';
  const e = await app();
  e.say({ ...there, link: 'cable', by: 'auto', ms: 500 }); await e.tick(30);
  e.share(false);
  await e.tick(60); hear('displayInput', { action: 'up' }); e.say({ ...none, why: 'lost', steps }); e.say(here); e.tv.tvAsked(); e.say({ ...here, failed: true, why: 'no_scene' }); e.say({ ...there, by: 'player', ms: 5 });
  e.tv.guideTally('tv', 'main').close(); await e.tick(60);
  ok([...store.keys()].join() === 'billionaire-kart-tally-on', 'TV: with statistics off nothing is recorded: ' + [...store.keys()].join());
  e.share(true); await e.tick(4); e.say({ ...here, why: 'play_here' });
  const fresh = said().map(x => x.n + (x.p.again ? ' again' : '') + (x.p.seconds ?? ''));
  ok(fresh.join() === 'tv_found,tv_on again,tv_off4', 'TV: turned on again, a new visitor’s time on the TV begins there: ' + fresh.join());
  e.page.listeners.pagehide(); await settle(); store.clear(); tab.clear();
  Object.assign(P, { native: false, edition: '', mode: 'web', liveOrigin: undefined, display, on });

  // a browser: no app, no TV
  const f = await visit(), web = await import(`../src/game/tv-tally.js?visit=${n}`);
  web.tvTally(game()); f.track('boot'); const look = web.guideTally('together', 'howto'); look.tab('friends'); look.tab('friends'); look.tab('pads'); clock += 4000; look.did('add_players'); look.close();
  await f.page.pass(15);
  ok(f.page.sent.flatMap(x => x.e).map(x => x.n).join() === 'boot,guide_close' && JSON.stringify(f.page.sent[0].e[1].p) === '{"guide":"together","from":"howto","tabs":["friends","pads"],"seconds":4,"tv":false,"did":"add_players"}' && f.page.sent[0].v.tv === undefined, 'TV: a browser tells of no TV, and of how a guide was used');
}

// A link carried by an app: every tag stays with the visit, a site's own mark only by name, and the way it came leaves the address.
{
  store.clear(); tab.clear();
  let address = null;
  globalThis.history = { state: null, replaceState: (_, __, url) => { address = url; } };
  const v = async options => { const p = await visit(options); p.track('boot'); await p.page.pass(5); return p.page.sent.at(-1); };
  const sent = await v({ host: 'localhost:5210', referrer: '', search: '?utm_source=ig&utm_medium=social&utm_content=link_in_bio&utm_term=kart&fbclid=IwSecret&out=threads&race=davos' });
  ok(sent.v.utm_content === 'link_in_bio' && sent.v.utm_term === 'kart' && sent.v.click === 'fbclid' && sent.v.out === 'threads', 'a visit keeps all five campaign tags, the kind of click, and the app that sent it on');
  ok(!JSON.stringify(sent).includes('IwSecret'), 'and never whose click it was');
  ok(address && !address.includes('out=') && address.includes('race=davos') && address.includes('utm_content=link_in_bio'), 'the address loses only the mark of the way out');
  store.clear(); tab.clear();
  tab.set('bk-came-from', JSON.stringify({ ref: '', query: 'utm_term=kart&fbclid=&out=instagram-tap' }));
  const on = await v({ referrer: 'http://localhost:5210/', search: '' });
  ok(on.v.utm_term === 'kart' && on.v.click === 'fbclid' && on.v.out === 'instagram-tap', 'the same from the front page into the game');
  const { tagged } = await import('../src/core/clicks.js');
  const next = new URLSearchParams(tagged('http://localhost:5210/play?race=davos&utm_source=own', 'utm_source=ig&utm_term=kart&fbclid=&i=abcdefghij&evil=1').split('?')[1]);
  ok(next.get('utm_source') === 'own' && next.get('utm_term') === 'kart' && next.has('fbclid') && next.get('i') === 'abcdefghij' && !next.has('evil'), 'a press that opens another browser takes the tags along');
  delete globalThis.history;
}

console.log(fails ? `tally-check: ${fails} failure(s)` : 'tally-check: ok');
process.exit(fails ? 1 : 0);
