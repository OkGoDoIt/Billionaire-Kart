/* The game's analytics (src/core/tally.js) are best effort: they must never break or hold up the game, and they
   must not lose what they can keep. This loads the module in a fake browser and checks that it stays silent where
   there is no server, sends what was tracked, survives storage and network failures, keeps unsent events for a
   later visit, stops when told there is nothing to send to, and in the App Store's edition stops and forgets who the
   player is when they turn it off.
   Run: node tools/tally-check.mjs (fast, no browser). Exits non-zero on any failure. */

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); };
const settle = () => new Promise(r => setImmediate(r));

/** A fake page: its storage and clock survive between loads of the module, like a browser between visits. */
const store = new Map();
let clock = 1_800_000_000_000, n = 0;
Date.now = () => clock;

async function visit({ host = 'localhost:5210', respond = () => 204, brokenStorage = false } = {}) {
  const page = { sent: [], listeners: {}, tick: null, hidden: false };
  const g = globalThis;
  g.window = g;
  g.location = { host, search: '?utm_source=check' };
  g.document = { referrer: 'https://example.com/a', get hidden() { return page.hidden; }, addEventListener: (ev, fn) => { page.listeners[ev] = fn; } };
  g.addEventListener = (ev, fn) => { page.listeners[ev] = fn; };
  Object.defineProperty(g, 'navigator', { configurable: true, value: { language: 'en-US', hardwareConcurrency: 8 } });
  g.screen = { width: 390, height: 844 }; g.innerWidth = 390; g.innerHeight = 700; g.devicePixelRatio = 3;
  g.matchMedia = () => ({ matches: true });
  const fail = () => { throw new Error('storage is closed'); };
  g.localStorage = brokenStorage ? { getItem: fail, setItem: fail, removeItem: fail, key: fail, get length() { return fail(); } }
    : { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), key: i => [...store.keys()][i] ?? null, get length() { return store.size; } };
  g.setInterval = fn => { page.tick = fn; return 1; };
  g.setTimeout = fn => { page.later = fn; return 1; }; g.clearTimeout = () => {};
  g.fetch = async (url, init) => {
    if (url !== '/api/tally') return { ok: false, status: 404, text: async () => '' };
    const status = respond(page.sent.length);
    if (status === 0) throw new TypeError('offline');
    page.sent.push(JSON.parse(init.body));
    return { ok: status < 300, status };
  };
  const mod = await import(`../src/core/tally.js?visit=${++n}`);
  /** Let time pass, a tick at a time, as the page's timer would. */
  page.pass = async seconds => { for (let s = 0; s < seconds; s += 5) { clock += 5000; page.tick?.(); await settle(); if (page.later) { const fn = page.later; page.later = null; fn(); await settle(); } } };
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
  page.listeners.error({ target: { tagName: 'IMG', src: 'https://localhost:5210/assets/tracks/davos.webp' } });
  page.listeners.error({ target: globalThis, message: 'boom', filename: 'https://localhost:5210/src/x.js', lineno: 3, colno: 9 });
  await page.pass(15);
  const four = page.sent.at(-1);
  ok(four.e.some(e => e.n === 'load_fail' && e.p.tag === 'img') && four.e.some(e => e.n === 'error' && e.p.where === 'x.js:3:9'), 'a file that would not load and a script error are told apart');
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
  const kept = [...store.keys()].filter(k => k.startsWith('billionaire-kart-tally:'));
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
  const { track, context, sharing, share, whenLeaving, page } = await visit();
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
  store.set('billionaire-kart-tally:left-over', '{}');
  const later = await visit();
  later.track('screen', { name: 'title' }); await later.page.pass(60);
  ok(!later.sharing() && later.page.sent.length === 0 && later.page.tick === null && ours() === 'billionaire-kart-tally-on', 'the next launch remembers it: nothing sent, nothing left, no timer');
  later.share(true); later.track('screen', { name: 'options' }); await later.page.pass(15);
  const again = later.page.sent[0];
  ok(later.sharing() && again?.e.length === 1 && again.v.visitor !== first.v.visitor && again.v.nth === 1 && ours() === 'billionaire-kart-tally', 'turned on again: a new visitor, whose first visit this is');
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

console.log(fails ? `tally-check: ${fails} failure(s)` : 'tally-check: ok');
process.exit(fails ? 1 : 0);
