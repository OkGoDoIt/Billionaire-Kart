'use strict';
/* The live-or-bundled launch (5.2) with fake timers, loads, and probes: it always ends, and never loops. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { LoadController, allowedSender, probeLive } = require('../load.js');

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
  return { c, loads, avail, advance, setProbe: v => { probeAnswer = v; } };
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
  const b = rig({ ctl: { startPath: '/__dev/bridge.html', forceBundled: true } });
  await b.c.start();
  assert.deepEqual(b.loads, ['bundled ' + B + '/__dev/bridge.html']);
});

test('a crash restarts from the top', async () => {
  const r = rig();
  await r.c.start();
  r.c.onCommit(LIVE + '/', 200); r.c.onMessage('app.boot', LIVE); r.c.onMessage('app.ready', LIVE);
  await r.c.start('crash');
  assert.deepEqual(r.loads, ['live ' + LIVE + '/', 'live ' + LIVE + '/']);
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
