'use strict';
/* The live-or-bundled launch (5.2) with fake timers, loads, and probes: it always ends, and never loops. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { LoadController, allowedSender, probeLive, shellUserAgent } = require('../load.js');

const LIVE = 'http://localhost:5210', B = 'bkapp://game';

function rig(opts = {}) {
  const timers = [], loads = [], avail = [];
  let t = 0;
  const clock = {
    setTimeout: (fn, ms) => { const h = { fn, at: t + ms, live: true }; timers.push(h); return h; },
    clearTimeout: h => { if (h) h.live = false; },
  };
  const advance = async ms => {
    const end = t + ms;
    for (;;) {
      const next = timers.filter(h => h.live && h.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      t = next.at; next.live = false; await next.fn(); await null;
    }
    t = end;
  };
  let probeAnswer = opts.probe ?? true;
  const c = new LoadController({ liveOrigin: LIVE, bundledOrigin: B, timers: clock, now: () => t,
    probe: async () => (typeof probeAnswer === 'function' ? probeAnswer() : probeAnswer),
    load: (url, mode) => loads.push(mode + ' ' + url), onLiveAvailable: ok => avail.push(ok), ...opts.ctl });
  return { c, loads, avail, advance, now: () => t, setProbe: v => { probeAnswer = v; } };
}

test('probe OK, page boots and gets ready: live, and nothing else happens', async () => {
  const { c, loads, advance } = rig();
  await c.start();
  c.onCommit(LIVE + '/', 200);
  c.onMessage('app.boot', LIVE);
  await advance(30000);   // a slow but talking page is never thrown away
  c.onMessage('app.ready', LIVE);
  await advance(60000);
  assert.equal(c.state, 'live');
  assert.deepEqual(loads, ['live ' + LIVE + '/']);
});

test('every failure lands on the bundled copy once', async () => {
  for (const [name, act] of [
    ['probe fails', async r => { r.setProbe(false); await r.c.start(); }],
    ['offline', async r => { r.c.isOnline = () => false; await r.c.start(); }],
    ['no commit', async r => { await r.c.start(); await r.advance(8000); }],
    ['load error', async r => { await r.c.start(); r.c.onFailLoad(-102, LIVE + '/', true); }],
    ['server error', async r => { await r.c.start(); r.c.onCommit(LIVE + '/', 502); }],
    ['wrong page', async r => { await r.c.start(); r.c.onCommit(LIVE + '/', 200); await r.advance(5000); }],
    ['boot failed', async r => { await r.c.start(); r.c.onCommit(LIVE + '/', 200); r.c.onMessage('app.boot', LIVE); r.c.onMessage('app.bootFailed', LIVE); }],
  ]) {
    const r = rig();
    await act(r);
    await r.advance(1000);
    assert.equal(r.c.state, 'bundled', name);
    assert.equal(r.loads.filter(l => l.startsWith('bundled')).length, 1, name);
    assert.equal(r.loads.at(-1), 'bundled ' + B + '/', name);
  }
});

test('an aborted load, a subframe failure, or another origin talking changes nothing', async () => {
  const { c } = rig();
  await c.start();
  c.onFailLoad(-3, LIVE + '/', true);
  c.onFailLoad(-102, LIVE + '/x', false);
  c.onCommit(LIVE + '/', 200);
  c.onMessage('app.boot', B);
  c.onMessage('app.ready', 'https://evil.example');
  assert.equal(c.state, 'committed');
});

test('bundled: probes in the background, reports changes, and goes live only when asked', async () => {
  const r = rig();
  r.setProbe(false);
  await r.c.start();
  await r.advance(60000 + 5 * 60000);     // two failed probes: backing off
  assert.deepEqual(r.avail, []);
  r.setProbe(true);
  await r.advance(15 * 60000);
  assert.deepEqual(r.avail, [true]);
  assert.equal(r.c.state, 'bundled');     // nothing reloads by itself
  await r.c.goLive('online');
  assert.equal(r.loads.at(-1), 'live ' + LIVE + '/?go=online');
  r.c.onCommit(LIVE + '/?go=online', 200); r.c.onMessage('app.boot', LIVE); r.c.onMessage('app.ready', LIVE);
  assert.equal(r.c.state, 'live');
});

test('goLive with the site gone again says so and stays bundled', async () => {
  const r = rig({ probe: false });
  await r.c.start();
  r.c.liveAvailable = true;
  await r.c.goLive('title');
  assert.equal(r.c.state, 'bundled');
  assert.deepEqual(r.avail, [false]);
});

test('development start path: no probe, no watchdog; forced bundled uses the path on the bundled origin', async () => {
  let probed = 0;
  const a = rig({ ctl: { startPath: '/apps/shared/probe.html', probe: async () => { probed++; return true; } } });
  await a.c.start();
  a.c.onCommit(LIVE + '/apps/shared/probe.html', 200);
  await a.advance(60000);
  assert.equal(a.c.state, 'live');
  assert.equal(probed, 0);
  const b = rig({ ctl: { startPath: '/__dev/probe.html', forceBundled: true } });
  await b.c.start();
  assert.deepEqual(b.loads, ['bundled ' + B + '/__dev/probe.html']);
});

test('a crash restarts from the top', async () => {
  const r = rig();
  await r.c.start();
  r.c.onCommit(LIVE + '/', 200); r.c.onMessage('app.boot', LIVE); r.c.onMessage('app.ready', LIVE);
  await r.c.start('crash');
  assert.deepEqual(r.loads, ['live ' + LIVE + '/', 'live ' + LIVE + '/']);
});

test('a live page that fails after the player asked for it takes the offer away and backs off', async () => {
  for (const fail of [
    c => c.onMessage('app.bootFailed', LIVE),
    async (c, r) => { await r.advance(5000); },              // committed, never said app.boot
    c => c.onFailLoad(-105, LIVE + '/?go=online', true),
  ]) {
    let probes = 0;
    const r = rig({ probe: () => { probes++; return true; } });
    r.c.isOnline = () => false;
    await r.c.start();                                       // offline at launch: bundled
    await r.advance(60000);                                  // the site answers: offer Online
    assert.deepEqual(r.avail, [true]);
    await r.c.goLive('online');
    r.c.onCommit(LIVE + '/?go=online', 200);
    if (fail.length === 1) r.c.onMessage('app.boot', LIVE);
    await fail(r.c, r);
    assert.equal(r.c.state, 'bundled');
    assert.equal(r.c.liveAvailable, false);                  // the next bundled page's snapshot says false
    assert.deepEqual(r.avail, [true, false]);
    const before = probes;
    await r.advance(59000);
    assert.equal(probes, before);                            // no probe before the backoff
    await r.advance(1000);
    assert.equal(probes, before + 1);
    assert.deepEqual(r.avail, [true, false, true]);          // the site is back: offered again, once
  }
});

test('a renderer that keeps crashing: three restarts a minute, then the bundled copy once, then it stops', async () => {
  const r = rig();
  await r.c.start();
  r.c.onCommit(LIVE + '/', 200); r.c.onMessage('app.boot', LIVE); r.c.onMessage('app.ready', LIVE);
  for (let i = 0; i < 3; i++) { await r.c.onCrash('crashed'); await r.advance(1000); }
  assert.equal(r.loads.filter(l => l.startsWith('live')).length, 4);
  await r.c.onCrash('crashed');
  assert.equal(r.c.state, 'bundled');
  assert.equal(r.loads.at(-1), 'bundled ' + B + '/');
  const n = r.loads.length;
  await r.c.onCrash('crashed');
  await r.advance(10 * 60000);
  assert.equal(r.c.state, 'stopped');
  assert.equal(r.loads.length, n);                           // nothing reloads, no probe runs
});

test('crashes spread out over time keep restarting from the top', async () => {
  const r = rig();
  await r.c.start();
  for (let i = 0; i < 6; i++) {
    r.c.onCommit(LIVE + '/', 200); r.c.onMessage('app.boot', LIVE); r.c.onMessage('app.ready', LIVE);
    await r.advance(30000);
    await r.c.onCrash('oom');
  }
  assert.equal(r.loads.filter(l => l.startsWith('live')).length, 7);
  assert.equal(r.loads.filter(l => l.startsWith('bundled')).length, 0);
});

test('IPC senders: the main frame of an allowed origin only', () => {
  const allowed = new Set([LIVE, B]);
  const main = { url: B + '/index.html' }, sub = { url: B + '/frame.html' };
  assert.equal(allowedSender(main, main, allowed), B);
  assert.equal(allowedSender(sub, main, allowed), null);
  assert.equal(allowedSender(null, main, allowed), null);
  assert.equal(allowedSender({ url: 'https://evil.example/' }, { url: 'x' }, allowed), null);
  const other = { url: 'https://evil.example/' };
  assert.equal(allowedSender(other, other, allowed), null);
  const gone = { get url() { throw new Error('gone'); } };
  assert.equal(allowedSender(gone, gone, allowed), null);
});

test('the probe wants a commit SHA, not just any 200', async () => {
  const f = (status, body) => async () => ({ status, text: async () => body });
  assert.equal(await probeLive(f(200, '4b5d58ac99eba3277345b7206a74315f6695e191\n'), LIVE), true);
  assert.equal(await probeLive(f(200, '<html>Sign in to the Wi-Fi</html>'), LIVE), false);
  assert.equal(await probeLive(f(404, 'abcdef1'), LIVE), false);
  assert.equal(await probeLive(async () => { throw new Error('refused'); }, LIVE), false);
});

test('amendment 2: a room link on the bundled title tries live first, with the link for the live page', async () => {
  const r = rig({ probe: false });
  await r.c.start();                                         // site down: bundled
  r.setProbe(true);
  let handed = 0;
  assert.equal(await r.c.liveForLink(() => { handed++; }), true);
  assert.equal(handed, 1);
  assert.equal(r.loads.at(-1), 'live ' + LIVE + '/');
  assert.equal(r.c.state, 'loading');
  r.c.onCommit(LIVE + '/', 200); r.c.onMessage('app.boot', LIVE); r.c.onMessage('app.ready', LIVE);
  assert.equal(r.c.state, 'live');
  // site still down: the bundled page keeps the link, nothing reloads
  const d = rig({ probe: false });
  await d.c.start();
  const n = d.loads.length;
  assert.equal(await d.c.liveForLink(() => assert.fail('must not hand the link to a live load')), false);
  assert.equal(d.loads.length, n);
  assert.equal(d.c.state, 'bundled');
  // not on the bundled copy: nothing to do here
  const l = rig();
  await l.c.start();
  assert.equal(await l.c.liveForLink(), false);
});

test('amendment 3: live loads that keep failing back off 1, 5, then 15 minutes, until a live app.ready', async () => {
  let probes = 0;
  const r = rig({ probe: () => { probes++; return true; } });
  r.c.isOnline = () => false;
  await r.c.start();                                         // offline at launch: bundled
  r.c.isOnline = () => true;
  const failOnce = async () => {
    await r.c.goLive('title');
    r.c.onCommit(LIVE + '/', 502);                           // the site answers the probe but serves errors
    assert.equal(r.c.state, 'bundled');
    assert.equal(r.c.liveAvailable, false);
  };
  const nextProbeAfter = async () => { const p = probes; let t = 0; while (probes === p && t < 30 * 60000) { await r.advance(1000); t += 1000; } return t; };
  await r.advance(60000);
  await failOnce();
  assert.equal(await nextProbeAfter(), 60000);
  await failOnce();
  assert.equal(await nextProbeAfter(), 5 * 60000);
  await failOnce();
  assert.equal(await nextProbeAfter(), 15 * 60000);
  await failOnce();
  assert.equal(await nextProbeAfter(), 15 * 60000);
  // a live page that gets ready resets the count
  await r.c.goLive('title');
  r.c.onCommit(LIVE + '/', 200); r.c.onMessage('app.boot', LIVE); r.c.onMessage('app.ready', LIVE);
  assert.equal(r.c.failures, 0);
});

test('amendment 4: after the crash loop stops, coming back to the foreground gives it one more go', async () => {
  const r = rig();
  await r.c.start();
  r.c.onForeground();                                        // nothing to do while running
  assert.equal(r.loads.length, 1);
  for (let i = 0; i < 5; i++) await r.c.onCrash('crashed');
  assert.equal(r.c.state, 'stopped');
  const n = r.loads.length;
  await r.advance(60 * 60000);
  assert.equal(r.loads.length, n);
  r.c.onForeground();
  await r.advance(0);
  assert.equal(r.loads.length, n + 1);
  assert.equal(r.loads.at(-1), 'live ' + LIVE + '/');
  await r.c.onCrash('crashed');                              // a fresh budget of restarts
  assert.equal(r.loads.at(-1), 'live ' + LIVE + '/');
});

test('amendments 2 and 3 together: a link is the player\'s own act, so it checks the live game during the backoff too', async () => {
  let probes = 0, answer = true;
  const r = rig({ probe: () => { probes++; return answer; } });
  await r.c.start();
  r.c.onCommit(LIVE + '/', 200);
  await r.advance(5000);                                     // the live page never said app.boot: bundled, backing off
  assert.equal(r.c.state, 'bundled');
  assert.equal(r.c.liveAvailable, false);
  answer = false;
  await r.advance(30000);
  const n = r.loads.length, p = probes;
  assert.equal(await r.c.liveForLink(() => assert.fail('the site does not answer: no live load')), false);
  assert.equal(probes, p + 1);                               // it was checked
  assert.equal(r.loads.length, n);
  await r.advance(29000);
  assert.equal(probes, p + 1);
  await r.advance(1000);
  assert.equal(probes, p + 2);                               // the failed link check did not move the app's own check
  answer = true;                                             // now in the 5 minute wait, and the site is back
  let handed = 0;
  assert.equal(await r.c.liveForLink(() => { handed++; }), true);
  assert.equal(handed, 1);
  assert.equal(r.loads.at(-1), 'live ' + LIVE + '/');
  r.c.onCommit(LIVE + '/', 502);                             // fails again: the bundled copy once, not a loop
  assert.equal(r.c.state, 'bundled');
  assert.equal(r.loads.length, n + 2);
  await r.advance(60000);
  assert.equal(r.loads.length, n + 2);
});

test('amendment 2: a player who leaves the title or main menu while the live check runs keeps the bundled page', async () => {
  let onMenu = true, release;
  const r = rig({ probe: false });
  await r.c.start();                                         // site down: bundled
  const n = r.loads.length;
  r.setProbe(() => new Promise(res => { release = res; }));  // a slow probe
  const went = r.c.liveForLink(() => assert.fail('must not hand the link to a live load'), () => onMenu);
  onMenu = false;                                            // the player opened racer select meanwhile
  release(true);
  assert.equal(await went, false);                           // the link goes to the bundled page as link.open
  assert.equal(r.loads.length, n);
  assert.equal(r.c.state, 'bundled');
  assert.equal(r.c.liveAvailable, true);                     // the answer still counts: Online is offered
  // the same for the player's own Online tap
  onMenu = true;
  const g = r.c.goLive('online', () => onMenu);
  onMenu = false;
  release(true);
  await g;
  assert.equal(r.loads.length, n);
  assert.equal(r.c.state, 'bundled');
  // and still on the menu: it goes
  r.setProbe(true);
  assert.equal(await r.c.liveForLink(() => {}, () => true), true);
  assert.equal(r.loads.at(-1), 'live ' + LIVE + '/');
});

test('amendment 3: after a failed live load the checks come 1, 5, then 15 minutes apart while the site stays down', async () => {
  let probes = 0, answer = true;
  const r = rig({ probe: () => { probes++; return answer; } });
  r.c.isOnline = () => false;
  await r.c.start();                                         // offline at launch: bundled
  r.c.isOnline = () => true;
  await r.advance(60000);                                    // the site answers: Online offered
  await r.c.goLive('title');
  r.c.onCommit(LIVE + '/', 502);                             // ... but the live load fails, and the site goes down
  answer = false;
  const gaps = [];
  let seen = probes, t = 0, last = 0;
  while (gaps.length < 4 && t < 60 * 60000) {
    await r.advance(1000); t += 1000;
    if (probes > seen) { gaps.push(t - last); last = t; seen = probes; }
  }
  assert.deepEqual(gaps, [60000, 5 * 60000, 15 * 60000, 15 * 60000]);
});

test('amendment 6: the user agent carries the app token once, with the device, at the end', () => {
  const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) BillionaireKart/1.0.0 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36';
  const ua = shellUserAgent(chrome, 'Billionaire Kart', '1.0.0', 'macos', 'desktop');
  assert.ok(ua.endsWith('Safari/537.36 BillionaireKart/1.0.0 (macos; desktop)'), ua);
  assert.equal(ua.split('BillionaireKart/').length, 2);
  assert.ok(shellUserAgent(chrome.replace(' BillionaireKart/1.0.0', ''), 'Billionaire Kart', '1.0.0', 'linux', 'handheld').endsWith('Safari/537.36 BillionaireKart/1.0.0 (linux; handheld)'));
});

test('a watched live load holds its launch link until app.ready: it can still fall back to the bundled copy', async () => {
  const { c } = rig();
  await c.start();
  assert.equal(c.watchingLive(), true);
  c.onCommit(LIVE + '/', 200);
  c.onMessage('app.boot', LIVE);
  assert.equal(c.watchingLive(), true);   // app.hello now must not drop the link
  c.onMessage('app.bootFailed', LIVE);    // the 20 s silence after hello
  assert.equal(c.state, 'bundled');
  assert.equal(c.watchingLive(), false);  // the bundled page's hello delivers it
  const r = rig({ ctl: { startPath: '/apps/shared/probe.html' } });
  await r.c.start();
  assert.equal(r.c.watchingLive(), false); // an unwatched load cannot fall back: hello delivers
});

test('amendment 11: nav.goLive with a link loads the live copy at / with the link, under the same guard', async () => {
  const { onMenuScreen } = require('../load.js');
  // the guard: only the title or main menu (a link from outside also before any screen was reported)
  assert.equal(onMenuScreen('title'), true);
  assert.equal(onMenuScreen('main'), true);
  for (const s of [null, undefined, 'racers', 'race', 'results', 'onlineJoin', 'linkUnreachable']) assert.equal(onMenuScreen(s), false, String(s));
  for (const s of ['title', 'main', null, 'linkUnreachable']) assert.equal(onMenuScreen(s, true), true, String(s));
  for (const s of ['racers', 'race', 'results', 'onlineJoin']) assert.equal(onMenuScreen(s, true), false, s);

  const r = rig();
  r.setProbe(false);
  await r.c.start();                                         // site down: bundled
  let handed = 0;
  await r.c.goLive('online', () => true, () => { handed++; });
  assert.equal(handed, 0);                                   // the site does not answer: no link handed over, no load
  assert.equal(r.loads.at(-1), 'bundled ' + B + '/');
  r.setProbe(true);
  await r.c.goLive('online', () => false, () => { handed++; });
  assert.equal(handed, 0);                                   // the player left the menu while the check ran
  assert.equal(r.c.state, 'bundled');
  await r.c.goLive('online', () => true, () => { handed++; });
  assert.equal(handed, 1);
  assert.equal(r.loads.at(-1), 'live ' + LIVE + '/');       // at /, never ?go=online: the link says where to go
  assert.equal(r.c.watchingLive(), true);                    // the link stays until this load is ready
  await r.c.goLive('online', () => true, () => { handed++; });
  assert.equal(handed, 1);                                   // not from a live load
});

test('bundled: the network coming back, or the app back in front after a minute away, checks at once', async () => {
  let probes = 0, answer = false;
  const r = rig({ probe: () => { probes++; return answer; } });
  await r.c.start();                          // site down at launch: bundled, next check in 1 min
  r.c.onNetwork(true);
  await r.advance(0);
  assert.equal(probes, 1);                    // online all along: no extra check
  r.c.onNetwork(false); r.c.onNetwork(false);
  answer = true;
  r.c.onNetwork(true);                        // the network is back
  await r.advance(0);
  assert.equal(probes, 2);
  assert.deepEqual(r.avail, [true]);          // Online is offered without waiting for the backoff
  r.c.onForeground(59000);
  await r.advance(0);
  assert.equal(probes, 2);                    // away less than a minute: nothing
  r.c.onForeground(60000);
  await r.advance(0);
  assert.equal(probes, 3);
  // on a live page neither does anything
  const l = rig();
  await l.c.start(); l.c.onCommit(LIVE + '/', 200); l.c.onMessage('app.boot', LIVE); l.c.onMessage('app.ready', LIVE);
  l.c.onNetwork(false); l.c.onNetwork(true); l.c.onForeground(600000);
  await l.advance(120000);
  assert.deepEqual(l.loads, ['live ' + LIVE + '/']);
});

test('an app started without a network sees it come back, even before the first poll', async () => {
  let probes = 0;
  const r = rig({ probe: () => { probes++; return true; } });
  r.c.isOnline = () => false;
  await r.c.start();                          // offline at launch: bundled, no check made
  assert.equal(probes, 0);
  await r.advance(5000);
  r.c.onNetwork(true);                        // the first poll already finds it back
  await r.advance(0);
  assert.equal(probes, 1);
  assert.deepEqual(r.avail, [true]);
  assert.equal(r.loads.length, 1);            // nothing loads by itself
});

test('a returning network skips the wait once, and at most every 10 seconds', async () => {
  const at = [];
  const r = rig({ probe: () => { at.push(r.now()); return false; } });
  r.c.isOnline = () => false;
  await r.c.start();
  const flap = () => { r.c.onNetwork(false); r.c.onNetwork(true); };
  flap();
  await r.advance(0);
  assert.deepEqual(at, [0]);
  for (let i = 0; i < 4; i++) { await r.advance(1000); flap(); }   // a network that comes and goes
  await r.advance(5999);
  assert.deepEqual(at, [0]);
  await r.advance(1);
  assert.deepEqual(at, [0, 10000]);           // one check for all of them, 10 s after the last
  await r.advance(5 * 60000 - 1);
  assert.equal(at.length, 2);                 // only that check skipped the wait: the backoff goes on
  await r.advance(1);
  assert.equal(at.length, 3);
});

test('background checks run only on the title or main menu; one that falls due elsewhere waits for it', async () => {
  let probes = 0, onMenu = true;
  const r = rig({ probe: () => { probes++; return true; }, ctl: { onMenu: () => onMenu } });
  r.c.isOnline = () => false;
  await r.c.start();
  onMenu = false;                             // in a race
  r.c.onNetwork(true);
  await r.advance(20 * 60000);
  r.c.onScreen();                             // results: still not the menu
  await r.advance(0);
  assert.equal(probes, 0);
  onMenu = true;
  r.c.onScreen();                             // back on the main menu
  await r.advance(0);
  assert.equal(probes, 1);
  assert.deepEqual(r.avail, [true]);
  assert.equal(r.loads.length, 1);
  r.c.onScreen();                             // nothing waits any more
  await r.advance(0);
  assert.equal(probes, 1);
});

test('a link that failed, then the network back: the same link again joins without pressing Back first', async () => {
  const { onMenuScreen } = require('../load.js');
  let probes = 0, online = false, screen = 'title';
  const menu = () => onMenuScreen(screen, true);             // as main.js asks it
  const r = rig({ probe: () => { probes++; return online; }, ctl: { onMenu: menu } });
  r.c.isOnline = () => online;
  await r.c.start();                                         // offline at launch: bundled
  assert.equal(menu(), true);
  assert.equal(await r.c.liveForLink(() => assert.fail('no live load while offline'), menu), false);
  screen = 'linkUnreachable'; r.c.onScreen();                // the page says it cannot reach the server
  // the link again at once, before the app has noticed the network: checked all the same
  assert.equal(menu(), true);
  assert.equal(await r.c.liveForLink(() => assert.fail('still offline'), menu), false);
  assert.equal(probes, 2);
  online = true; r.c.onNetwork(true);
  await r.advance(0);
  assert.equal(probes, 3);                                   // the app's own check runs on this screen too
  assert.deepEqual(r.avail, [true]);
  assert.equal(r.loads.length, 1);                           // and nothing loads by itself
  let handed = 0;
  assert.equal(await r.c.liveForLink(() => { handed++; }, menu), true);
  assert.equal(handed, 1);
  assert.equal(r.loads.at(-1), 'live ' + LIVE + '/');
});

test('amendment 4: when the app stops reloading, it says so once, and the player can reload', async () => {
  let stopped = 0;
  const r = rig({ ctl: { onStopped: () => { stopped++; } } });
  await r.c.start();
  for (let i = 0; i < 5; i++) { r.c.onCrash('crashed'); await r.advance(100); }
  assert.equal(r.c.state, 'stopped');
  assert.equal(stopped, 1);
  const n = r.loads.length;
  r.c.reload();
  await r.advance(100);
  assert.equal(r.loads.length, n + 1);       // START again: the probe answered, the live copy loads
  assert.notEqual(r.c.state, 'stopped');
  r.c.reload();                              // not stopped: nothing
  assert.equal(r.loads.length, n + 1);
});
