'use strict';
/* What the window loads, with fake timers: a downloaded version that does not start steps back, crashes have an end, and
   nothing looks for updates during a race. Which version is picked is versions.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { LoadController, allowedSender, shellUserAgent } = require('../load.js');

const LIVE = 'http://localhost:5210', B = 'bkapp://game';

/** A controller over pretend versions: `have` in the order they would be picked; the shipped copy is always last. */
function rig(have = []) {
  const timers = [], loads = [], blamed = [], updates = [], tries = [], aside = [];
  let t = 0, stopped = 0;
  const timersApi = { setTimeout: (fn, ms) => { const h = { fn, at: t + ms, live: true }; timers.push(h); return h; }, clearTimeout: h => { if (h) h.live = false; } };
  const advance = async ms => {
    const end = t + ms;
    for (;;) {
      const next = timers.filter(h => h.live && h.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      t = Math.max(t, next.at); next.live = false; await next.fn(); await null;
    }
    t = end;
  };
  const shipped = { sha: 'shipped', downloaded: false };
  const list = have.map(sha => ({ sha, downloaded: true }));
  const versions = { enabled: true, shipped, running: shipped, job: null, answer: 'current',
    coming: null, pick: () => list[0] || shipped, wanted() { return this.coming || this.pick(); }, loading(v) { this.visiting = v === this.coming ? v : null; this.running = v; tries.push(1); }, left() { tries.pop(); }, booted() {}, stop: () => false,
    keptCrashing(v) { aside.push(v.sha); if (list.includes(v)) list.splice(list.indexOf(v), 1); },
    visiting: null, failed(v, why, broken) { this.visiting = null; blamed.push(`${v.sha}: ${why}${broken ? ' (its code)' : ''}`); if (list.includes(v)) list.splice(list.indexOf(v), 1); },
    update(o = {}) { updates.push(o.kept || (o.online ? 'online' : 'quiet')); return Promise.resolve(this.answer); } };
  const c = new LoadController({ versions, origin: B, timers: timersApi, now: () => t, load: () => loads.push(versions.running.sha), onStopped: () => { stopped++; } });
  const boot = () => { c.onMessage('app.boot'); c.onMessage('app.ready'); };
  return { c, versions, list, loads, blamed, updates, tries, aside, advance, boot, stops: () => stopped };
}

test('a version that starts is left alone, however long it then runs', async () => {
  const { c, loads, blamed, advance, boot } = rig(['new']);
  c.start(); await advance(9000); c.onMessage('app.boot'); await advance(50000); c.onMessage('app.ready');
  await advance(3600000);
  assert.deepEqual([loads, blamed, c.state], [['new'], [], 'ready']);
});

test('a downloaded version that does not start is dropped for the one before it, whatever the reason', async () => {
  for (const [why, go] of [
    ['no app.boot in 10 s', async r => r.advance(10000)],
    ['no app.ready in 60 s', async r => { r.c.onMessage('app.boot'); await r.advance(60000); }],
    ['app.bootFailed silence', async r => { r.c.onMessage('app.boot'); r.c.onMessage('app.bootFailed', 'silence '); }],
    ['app.bootFailed module x is not defined (its code)', async r => { r.c.onMessage('app.boot'); r.c.onMessage('app.bootFailed', 'module x is not defined'); }],
    ['renderer crashed', async r => r.c.onCrash('crashed')],
    ['load failed -6', async r => r.c.onFailLoad(-6)],
  ]) {
    const r = rig(['new', 'good']);
    r.c.start(); await go(r);
    assert.deepEqual([r.loads, r.blamed], [['new', 'good'], ['new: ' + why]], why);
    r.c.onMessage('app.bootFailed');                       // and the one before it too: the copy the app came with
    assert.equal(r.loads.at(-1), 'shipped');
    await r.advance(3600000); r.c.onMessage('app.bootFailed');
    assert.equal(r.loads.length, 3, 'the shipped copy is never given up on');
  }
});

test('sleep, and a load replaced by another, are nobody\u2019s fault', async () => {
  const { c, loads, blamed, advance } = rig(['new']);
  c.start(); c.onFailLoad(-3); c.onSuspend(); await advance(3600000);
  assert.deepEqual([loads, blamed], [['new'], []]);
  c.onAwake(); await advance(9000); assert.equal(blamed.length, 0); await advance(1000); assert.equal(blamed.length, 1);
});

test('while the window cannot be seen the clock waits, and leaving then is not a try', async () => {
  const r = rig(['new']), { c, loads, blamed, tries, advance, boot } = r;
  c.start(); await advance(5000); c.onHidden(true); await advance(3600000); assert.equal(tries.length, 0);
  c.onMessage('app.boot'); await advance(3600000);          // it got that far in the background: still no clock
  c.onCrash('killed'); assert.deepEqual([loads, blamed, tries.length], [['new', 'new'], [], 0]);
  c.onHidden(false); assert.equal(tries.length, 1); await advance(9000); c.onMessage('app.boot');
  await advance(59000); assert.deepEqual(blamed, []); await advance(1000);
  assert.deepEqual([loads.at(-1), blamed], ['shipped', ['new: no app.ready in 60 s']]);
  // it is up: hiding means nothing any more
  boot(); tries.length = 0; c.onHidden(true); c.onHidden(false); assert.equal(tries.length, 0);
});

test('crashes: three reloads a minute, then the shipped copy once, then a stop until the app is back in front; the version is put aside', () => {
  const { c, loads, aside, boot, stops } = rig(['new']);
  c.start(); boot();
  for (let i = 0; i < 3; i++) { c.onCrash('crashed'); boot(); }
  assert.deepEqual([loads, aside], [['new', 'new', 'new', 'new'], []]);
  c.onCrash('crashed'); boot();
  assert.deepEqual([loads.at(-1), aside], ['shipped', ['new']]);
  c.onCrash('crashed');
  assert.deepEqual([loads.length, c.state, stops(), aside.length], [5, 'stopped', 1, 1]);
  c.reload(); assert.equal(loads.at(-1), 'shipped');
  // in a window nobody can see, the system may be taking the process back: that says nothing about the version
  const h = rig(['new']); h.c.start(); h.boot(); h.c.onHidden(true);
  for (let i = 0; i < 4; i++) { h.c.onCrash('killed'); h.boot(); }
  assert.deepEqual([h.loads.at(-1), h.aside], ['shipped', []]);
});

test('crashes of long ago are forgotten: back in front, or when the page asks for a version', () => {
  for (const back of [c => c.onForeground(1000), () => {}]) {
    const { c, list, loads, boot } = rig(['new']);
    c.start(); boot();
    for (let i = 0; i < 4; i++) { c.onCrash('crashed'); boot(); }
    assert.equal(loads.at(-1), 'shipped');
    list.push({ sha: 'new', downloaded: true });             // update.get brought it again: a player who goes online has it at once
    back(c); assert.equal(c.use(), true); boot(); assert.equal(loads.at(-1), 'new');
    c.onCrash('crashed'); assert.equal(loads.at(-1), 'new');
  }
});

test('updates are looked for after the title, then every ten minutes, sooner after a failure, and never in a race', async () => {
  const { c, versions, updates, advance, boot } = rig();
  c.start(); await advance(2000); assert.equal(updates.length, 0);
  boot(); c.onScreen('title'); await advance(3000); assert.equal(updates.length, 1);
  c.onScreen('main'); c.onForeground(1000); await advance(60000); assert.equal(updates.length, 1);
  c.onScreen('race'); await advance(3600000); assert.equal(updates.length, 1);
  versions.answer = 'failed'; c.onScreen('results'); await advance(10); assert.equal(updates.length, 2);
  await advance(59000); assert.equal(updates.length, 2); await advance(2000); assert.equal(updates.length, 3);
  // a race that stops a download: it goes on as soon as the race is left
  versions.stop = () => true; c.onScreen('race'); versions.stop = () => false; c.onScreen('results'); await advance(1);
  assert.equal(updates.length, 4);
});

test('a newer version is taken on a menu after a long time away, and when the page asks; never anywhere else', async () => {
  const { c, list, loads, boot } = rig();
  c.start(); boot(); c.onScreen('main');
  assert.equal(c.use(), false);
  list.push({ sha: 'new', downloaded: true });
  c.onForeground(60000); c.onScreen('race'); c.onForeground(3600000); c.onScreen('results'); c.onForeground(3600000);
  assert.deepEqual(loads, ['shipped']);
  c.onScreen('main'); c.onForeground(600000);
  assert.deepEqual(loads, ['shipped', 'new']);
  boot(); list.unshift({ sha: 'newer', downloaded: true });
  assert.equal(c.use(), true); assert.equal(loads.at(-1), 'newer');
});

test('a kept version loads only when the page asks; leaving it, a crash, or a bad start leads to the usual one', async () => {
  const { c, versions, loads, updates, boot, advance } = rig(['usual']), kept = { sha: 'kept', downloaded: true };
  c.start(); boot(); c.onScreen('onlineJoin');
  await c.get(() => {}, 'cccccccc'); assert.equal(updates.at(-1), 'cccccccc');
  const go = () => { versions.coming = kept; assert.equal(c.use(), true); versions.coming = null; assert.equal(loads.at(-1), 'kept'); };
  go(); boot(); assert.equal(c.use(), true); assert.equal(loads.at(-1), 'usual'); boot();
  assert.equal(c.use(), false);
  go(); boot(); c.onCrash('crashed'); assert.equal(loads.at(-1), 'usual'); boot();
  go(); await advance(10000); assert.equal(loads.at(-1), 'usual'); boot();
  // the kept version is the copy the app came with: the usual one is there to fall back to, so it is on the clock too
  for (const bad of [() => advance(10000), () => c.onMessage('app.bootFailed', 'module x'), () => c.onCrash('crashed')]) {
    versions.coming = versions.shipped; c.use(); versions.coming = null; assert.equal(loads.at(-1), 'shipped');
    await bad(); assert.equal(loads.at(-1), 'usual'); boot();
  }
  // ready, but the page never went: no other start loads it
  versions.coming = kept; c.onCrash('crashed'); assert.equal(loads.at(-1), 'usual');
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

test('amendment 6: the user agent carries the app token once, with the device, at the end', () => {
  const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) BillionaireKart/1.0.0 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36';
  const ua = shellUserAgent(chrome, 'Billionaire Kart', '1.0.0', 'macos', 'desktop');
  assert.ok(ua.endsWith('Safari/537.36 BillionaireKart/1.0.0 (macos; desktop)'), ua);
  assert.equal(ua.split('BillionaireKart/').length, 2);
  assert.ok(shellUserAgent(chrome.replace(' BillionaireKart/1.0.0', ''), 'Billionaire Kart', '1.0.0', 'linux', 'handheld').endsWith('Safari/537.36 BillionaireKart/1.0.0 (linux; handheld)'));
});

