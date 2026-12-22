/* Coming back to an online race, on two real pages and the real server: node tools/net-check.mjs --pages
   (docs/online-protocol.md, "Ownership"). Two players race with CPUs. Once each, the guest and the host close the page
   mid-race and open it again, and go out of sight for 13 s, and lose the network for 10 s while the page runs on; and the host's page stalls for 2.6 s. The other player's
   page records every kart ten times a second. It fails when a kart there goes back or stands still again, or when the
   player does not carry on from where the stand-in had the kart.
   Then a page is closed and opened again with nobody there to stand in: the guest left at the start, the guest left
   later, or the host is out of sight. It fails when a kart is not where it was last seen, or behind it.
   Builds and starts the server itself on its own database, and stops and removes both.

   Usage: node tools/net-check.mjs --pages [--only guest-reload,host-reload,guest-hidden,host-hidden,host-stall,guest-cut,host-cut,lone-reload,left-reload,unseen-reload]
            [--hidden 13] [--port 5211] [--out dir] [--site dir] [--server dir] [--report]
     --languages        use a Spanish host and a Traditional Chinese guest. Also accepts --only languages
     --store-guest DIR  with --only languages, use a Vietnamese guest with the matching stamped Store assets
     --hidden           seconds out of sight
     --site, --server   another checkout to take the game, or the (built) server, from: an older copy of either must
                        still work with this one
     --report           print the numbers only, and never fail */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('net-check pages');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
const out = resolve(opt.out || join(tmpdir(), 'bk-net-pages')); mkdirSync(out, { recursive: true });
const PORT = +(opt.port || 5211), DB = `billionaire_kart_net_check_${process.pid}`, BASE = `http://localhost:${PORT}/`;
const SITE = resolve(opt.site || ROOT), PROJECT = join(resolve(opt.server || ROOT), 'server/src/BillionaireKart.Server');
const HIDDEN = +(opt.hidden || 13) * 1000;
const only = opt.only ? String(opt.only).split(',') : null;
let fails = 0;
const ok = (cond, msg) => { if (opt.report) return; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

let server = null, browser = null;
process.on('exit', () => { try { server?.kill('SIGKILL'); } catch { /* gone */ } try { execFileSync('dropdb', ['--if-exists', '--force', DB], { stdio: 'ignore' }); } catch { /* best effort */ } });

/* ---------- pages ---------- */
const storeGuest = opt['store-guest'];
const VIEW = storeGuest ? { width: 1024, height: 576 } : { width: 720, height: 405 };
async function player(name) {
  const locale = opt.languages || only?.includes('languages') ? name === 'host' ? 'es-MX' : storeGuest ? 'vi-VN' : 'zh-TW' : 'en-US';
  const ctx = await browser.newContext({ locale, viewport: VIEW, serviceWorkers: 'block' }), page = await ctx.newPage();
  if (storeGuest && name === 'guest') {
    // Use the real game server for navigation, WebSocket, and voice files.
    // A fulfilled navigation has no loopback network address in Chrome. The
    // guest runs the Store bundle's modules, language packs, and assets.
    const root = resolve(storeGuest);
    const bundle = JSON.parse(readFileSync(join(root, 'bundle.json')));
    if (bundle.edition !== 'store') throw Error('Expected a stamped Store app');
    await page.route(BASE + '**', route => {
      const url = new URL(route.request().url());
      const key = url.pathname.slice(1);
      if (Object.hasOwn(bundle.files,key)) return route.fulfill({path:join(root,key)});
      if (/^(src|styles|vendor|assets)\//.test(key)) return route.abort();
      return route.continue();
    });
  }
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] });
    let hidden = false; const held = [], raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = fn => hidden ? held.push(fn) : raf(t => { if (hidden) held.push(fn); else fn(t); });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' });
    // the network goes without a word: what either side sends waits, and arrives in one go when it is back. A new socket
    // waits for that too.
    let cut = false; const waiting = [], Real = window.WebSocket, now = fn => cut ? waiting.push(fn) : fn();
    window.WebSocket = class extends Real {
      constructor(...a) { super(...a); for (const ev of ['open', 'message', 'close']) super.addEventListener(ev, e => now(() => this['on' + ev + '_']?.(e))); }
      send(d) { now(() => { if (this.readyState === 1) super.send(d); }); }
    };
    for (const ev of ['open', 'message', 'close']) Object.defineProperty(window.WebSocket.prototype, 'on' + ev, { set(fn) { this['on' + ev + '_'] = fn; }, get() { return this['on' + ev + '_']; } });
    window.cutOff = on => { cut = on; if (!on) for (const fn of waiting.splice(0)) fn(); };
    window.outOfSight = on => { hidden = on; document.dispatchEvent(new Event('visibilitychange')); if (!on) for (const fn of held.splice(0)) raf(fn); };
  });
  page.who = name;
  page.on('pageerror', e => ok(false, `${name}: page error ${e.message}`));
  page.on('websocket', ws => { page.sockets = (page.sockets || 0) + 1; ws.on('framereceived', f => { if (typeof f.payload === 'string' && f.payload.includes('"t":"err"')) (page.errs ||= []).push(f.payload); }); });
  return page;
}
const until = (p, fn, arg, ms = 60000) => p.waitForFunction(fn, arg, { timeout: ms }).catch(() => { throw new Error(`${p.who}: waited too long for ${fn}`); });
/** From nothing to Online, as a player does it: the title, the main menu, Online. Both karts drive themselves (?netauto=1). */
async function online(p) {
  await p.goto(new URL('/play?netauto=1', BASE).href, { waitUntil: 'load' });
  // comeBack() can bypass the title on a return to a live seat. Let it finish
  // without sending a second Join or pressing Enter in the middle of the race.
  await until(p, () => !document.getElementById('boot') && (window.BK?.app?.menus?.screen?.spec.name === 'title' || !!window.BK?.app?.online));
  if (!await p.evaluate(() => !!BK.app.online)) {
    await p.keyboard.press('Enter');
    await until(p, () => BK.app.menus.screen?.spec.name === 'main'); await p.waitForTimeout(300);
    await p.evaluate(() => { BK.app.goOnline(); });   // what the Online button does, on any port
  }
  await until(p, () => BK.app.online?.state === 'ready');
}
const racing = (p, t) => until(p, t => BK.app.session?.net && !BK.app.attract && BK.app.session.race.time > t, t);
/** Out of sight: a headless browser never hides a page, so the page is told that it is hidden and gets no animation
    frames, while its timers and messages go on, as in a tab behind another or a minimized app. */
const setHidden = (p, on) => p.evaluate(on => outOfSight(on), on);

/* ---------- what the other player saw ---------- */
const record = p => p.evaluate(() => {
  const s = BK.app.session, net = s.net; window.seen = [];
  const tick = () => { if (BK.app.session !== s) return; seen.push({ t: (net.conn.now() - net.startAt) / 1000 - 3.6, o: net.heard.slice(), k: s.race.karts.map(k => [k.raceDistance, k.x, k.z, k.lap, k.item, k.rescueT > 0 || k.hitT > 0, k.finished, k.hit.s]) }); };
  clearInterval(window.seenTimer); window.seenTimer = setInterval(tick, 100);
});
/** Over the recording, for some karts: the furthest one went back between two samples, and every time one stood still for 0.6 s or more. */
function study(seen, slots, L) {
  let back = 0; const stills = []; let moves = 0;
  for (const i of slots) {
    let since = null;
    for (let n = 1; n < seen.length; n++) {
      const a = seen[n - 1], b = seen[n], ka = a.k[i], kb = b.k[i];
      if (a.o[i] !== b.o[i]) moves++;
      if (kb[6]) break;
      // along the track, as shown; and by race distance, which settles up to 24 steps back when a kart changes hands
      const lost = ka[0] - kb[0];
      back = Math.max(back, ((ka[7] - kb[7] + L * 1.5) % L) - L / 2, lost > 25 ? lost : 0);
      const still = Math.hypot(kb[1] - ka[1], kb[2] - ka[2]) < 0.05 && !kb[5];
      if (still) since ??= a.t;
      if (since != null && (!still || n === seen.length - 1)) { if (b.t - since >= 0.6) stills.push({ kart: i, at: since, for: b.t - since }); since = null; }
    }
  }
  return { back, stills, moves };
}
const f1 = v => v.toFixed(1);

/* ---------- one race per case ---------- */
const CASES = {
  'guest-reload': { who: 1, go: async p => { await p.goto('about:blank'); await sleep(5000); await online(p); }, back: p => until(p, () => BK.app.session?.net && !BK.app.attract) },
  'host-reload': { who: 0, go: async p => { await p.goto('about:blank'); await sleep(5000); await online(p); }, back: p => until(p, () => BK.app.session?.net && !BK.app.attract) },
  'guest-hidden': { who: 1, go: async p => { await setHidden(p, true); await sleep(HIDDEN); }, back: p => setHidden(p, false) },
  'host-hidden': { who: 0, go: async p => { await setHidden(p, true); await sleep(HIDDEN); }, back: p => setHidden(p, false) },
  'guest-cut': { who: 1, go: async p => { await p.evaluate(() => cutOff(true)); await sleep(10000); }, back: p => p.evaluate(() => cutOff(false)) },
  'host-cut': { who: 0, go: async p => { await p.evaluate(() => cutOff(true)); await sleep(10000); }, back: p => p.evaluate(() => cutOff(false)) },
  'host-stall': { who: 0, go: p => p.evaluate(() => { const t = performance.now(); while (performance.now() - t < 2600); }), back: async () => {} },
};

/** A new race in a friends' room with these players, and CPUs for the rest, 18 s in. */
async function race(pages, leaveAtStart = false) {
  const [A, B] = pages;
  for (const q of pages) await q.evaluate(() => { const o = BK.app.online; if (o.room) o.leaveRoom(); if (o.inRace()) o.toScene(() => o.show('online')); });
  await A.waitForTimeout(1500);
  await A.evaluate(() => BK.app.online.create()); await until(A, () => !!BK.app.online.room);
  const code = await A.evaluate(() => BK.app.online.room.code);
  await B.evaluate(c => BK.app.online.join(c), code); await until(B, () => !!BK.app.online.room);
  await B.evaluate(() => BK.app.online.conn.send({ t: 'racer', id: 'sam' }));
  await A.evaluate(() => BK.app.online.conn.send({ t: 'racer', id: 'elon' }));
  await until(A, () => BK.app.online.room.members.length === 2 && BK.app.online.room.members.every(m => m.racer));
  await A.evaluate(() => BK.app.online.conn.send({ t: 'start' }));
  await Promise.all(pages.map(async p => {
    await until(p, () => BK.app.online.room?.phase === 'track');
    await p.evaluate(() => BK.app.online.conn.send({ t: 'track', id: 'silicon-valley' }));
  }));
  if (storeGuest) {
    await Promise.all(pages.map(p => racing(p, .1)));
    await Promise.all(pages.map(p => p.screenshot({ path:join(out, p.who + '-start.png') })));
  }
  if (leaveAtStart) { await racing(B, 0); await leave(B); }
  await Promise.all((leaveAtStart ? [A] : pages).map(q => racing(q, 18)));
}

async function run(name, pages) {
  const c = CASES[name], p = pages[c.who], seer = pages[1 - c.who];
  await race(pages);
  const me = await p.evaluate(() => BK.app.online.you), all = await seer.evaluate(() => BK.app.session.net.slots.map(s => ({ slot: s.slot, member: s.member, owner: s.owner })));
  const own = all.find(s => s.member === me).slot, slots = all.filter(s => s.owner === me).map(s => s.slot);
  const state = q => q.evaluate(i => { const s = BK.app.session, k = s.race.karts[i]; return { t: s.race.time, rd: k.raceDistance, lap: k.lap, item: k.item, v: k.speed, mine: !k.puppet, rank: k.rank }; }, own);
  const sockets = p.sockets; p.errs = [];
  await record(seer); await sleep(500);
  const left = await state(seer);
  await c.go(p); await c.back(p);
  if (name.endsWith('-cut')) await until(p, i => BK.app.session.race.karts[i].puppet, own, 20000).catch(() => console.log('      the page never let go of its kart'));
  // the moment the kart is in its player's hands again, on both screens
  await until(p, i => { const s = BK.app.session, net = s?.net; return net && !s.race.karts[i].puppet && (net.conn.now() - net.startAt) * 0.06 - net.n < 15; }, own, 20000);
  const [got, shown] = await Promise.all([state(p), state(seer)]);
  await p.waitForTimeout(900);
  await Promise.all([p.screenshot({ path: join(out, `${name}-back.jpg`), type: 'jpeg', quality: 80 }), seer.screenshot({ path: join(out, `${name}-other.jpg`), type: 'jpeg', quality: 80 })]);
  await sleep(6000);
  const after = await state(p), seen = await seer.evaluate(() => { clearInterval(seenTimer); return seen; });
  const { host, other } = await seer.evaluate(() => ({ host: BK.app.online.room.host, other: BK.app.online.you }));
  writeFileSync(join(out, name + '.json'), JSON.stringify({ name, own, slots, me, other, host, left, got, shown, after, seen }));
  const s = study(seen, slots, await seer.evaluate(() => BK.app.session.race.track.length)), worst = Math.max(0, ...s.stills.map(x => x.for));
  const times = [...new Set(s.stills.map(x => `${f1(x.at)} s (${f1(x.for)} s)`))];
  console.log(`\n${name}: ${slots.length} kart${slots.length > 1 ? 's' : ''} recorded on the other screen, ${seen.length} samples`);
  console.log(`      the player's kart: ${f1(left.rd)} m, lap ${left.lap}, ${left.rank} when it left at ${f1(left.t)} s; taken over at ${f1(got.rd)} m, lap ${got.lap}, ${got.rank}, ${f1(got.v)} m/s at ${f1(got.t)} s (the other screen: ${f1(shown.rd)} m, lap ${shown.lap}); ${f1(after.rd)} m 7 s later`);
  console.log(`      furthest back between two samples ${f1(s.back)} m; stood still ${s.stills.length} times${times.length ? ': ' + times.slice(0, 8).join(', ') : ''}; ${s.moves} changes of hands`);
  if (p.errs.length || (/stall|cut/.test(name) && p.sockets !== sockets)) console.log(`      errors from the server: ${p.errs.join(' ') || 'none'}; connections opened: ${p.sockets - sockets}`);
  ok(s.back < 5, `${name}: no kart goes back on the other screen`);
  ok(worst < (/stall|cut/.test(name) ? 2.6 : 1), `${name}: no kart stands still there`);
  ok(got.rd > left.rd && got.lap >= left.lap && Math.abs(got.rd - shown.rd) < 25 && got.v > 3, `${name}: the player carries on from where the kart had got to`);
  ok(after.rd > got.rd + 60, `${name}: and drives on`);
  if (name === 'host-stall') ok(p.sockets === sockets && !p.errs.some(e => e.includes('rate')), `${name}: the server keeps the connection`);
  else {
    // On a disconnect, hosting passes to the remaining driver. The human takes
    // back their own kart, while the new host continues to drive the CPUs.
    if (name === 'host-reload' && !opt.server) ok(host === other, 'the guest takes over hosting after a dropped host');
    const correct = slots.every(i => {
      const owners = seen.map(x => x.o[i]).filter((v, n, a) => !n || v !== a[n - 1]);
      const expected = i === own || host === me ? [me, other, me] : [me, other];
      return owners.length === expected.length && owners.every((v, n) => v === expected[n]);
    });
    ok(correct, `${name}: the player gets their kart back and each CPU stays with the current host`);
  }
}

/* ---------- nobody there to stand in ---------- */
const leave = p => p.evaluate(() => { const o = BK.app.online; o.leaveRoom(); o.toScene(() => o.show('online')); });
const LONE = {
  'lone-reload': { who: 0, before: async () => {} },
  'left-reload': { who: 0, before: ([, B]) => leave(B) },
  'unseen-reload': { who: 1, before: ([A]) => setHidden(A, true) },
};
async function runLone(name, pages) {
  const c = LONE[name], p = pages[c.who], unseen = name === 'unseen-reload' ? pages[0] : null;
  await race(pages, name === 'lone-reload');
  await c.before(pages);
  await until(p, () => BK.app.session.race.karts.every(k => !k.puppet)); await sleep(3000);
  const [own, L, ids] = await p.evaluate(() => { const r = BK.app.session.race; return [r.players[0].slot, r.track.length, r.karts.map(k => k.racer.id)]; });
  const samples = q => q.evaluate(() => seen);
  await record(p); await sleep(1000);
  await p.screenshot({ path: join(out, `${name}-before.jpg`), type: 'jpeg', quality: 80 });
  const before = await samples(p);
  await p.goto('about:blank'); await sleep(2000); await online(p);
  // from the first picture of the race on, caught up or not
  await until(p, () => BK.app.session?.net && !BK.app.attract && BK.app.session.net.n > 200); await record(p);
  await p.waitForTimeout(900); await p.screenshot({ path: join(out, `${name}-back.jpg`), type: 'jpeg', quality: 80 });
  await sleep(6000);
  const after = await samples(p), last = before.at(-1), first = after[0], end = after.at(-1);
  const place = (s, i) => s.k.filter(k => k[0] > s.k[i][0]).length + 1, row = s => s.k.map((k, i) => `${ids[i]} ${k[0].toFixed(0)}`).join(', ');
  const s = study(after, ids.map((_, i) => i), L), gone = first.t - last.t;
  console.log(`\n${name}: ${before.length} samples before, ${after.length} after; away for ${f1(gone)} s`);
  console.log(`      the player's kart: ${f1(last.k[own][0])} m, lap ${last.k[own][3]}, place ${place(last, own)}, item ${last.k[own][4]} at ${f1(last.t)} s; back at ${f1(first.k[own][0])} m, lap ${first.k[own][3]}, place ${place(first, own)}, item ${first.k[own][4]} at ${f1(first.t)} s; ${f1(end.k[own][0])} m at ${f1(end.t)} s`);
  console.log(`      before: ${row(last)}\n      back:   ${row(first)}`);
  ok(first.k.every((k, i) => k[0] > last.k[i][0] - 2 && k[3] >= last.k[i][3]), `${name}: no kart is behind where it was last seen`);
  // the player's own kart has rolled out and is in its driver's hands again; the CPU karts have never stopped (one that was
  // hit on the way has still gone a little further)
  ok(first.k.every((k, i) => k[0] > last.k[i][0] + (i === own ? 0 : gone * 3) && k[0] < last.k[i][0] + gone * 50), `${name}: every kart has gone on from there for as long as the page was away`);
  // it may have rolled into the wall of a bend, and has to back away first
  const best = Math.max(...after.slice(10).map((a, i) => a.k[own][0] - after[i].k[own][0]));
  console.log(`      furthest back between two samples ${f1(s.back)} m; the player's kart covers ${f1(best)} m in its best second`);
  ok(s.back < 5 && best > 15, `${name}: no kart goes back, and the player drives on`);
  let host = null;
  if (unseen) {
    await setHidden(unseen, false);
    await until(unseen, () => { const s = BK.app.session, n = s.net; return !s.race.players[0].puppet && (n.conn.now() - n.startAt) * 0.06 - n.n < 15; }, null, 20000);
    await record(unseen); await sleep(2000);
    host = { seen: await samples(unseen), own: await unseen.evaluate(() => BK.app.session.race.players[0].slot) };
    const there = await unseen.evaluate(() => BK.app.session.race.karts.map(k => k.raceDistance)), here = await p.evaluate(() => BK.app.session.race.karts.map(k => k.raceDistance));
    const apart = Math.max(...here.map((v, i) => Math.abs(v - there[i])));
    await unseen.screenshot({ path: join(out, `${name}-host.jpg`), type: 'jpeg', quality: 80 });
    console.log(`      the host's screen when it comes back: ${row(host.seen[0])}; the two screens at most ${f1(apart)} m apart 2 s later`);
    ok(host.seen[0].k.every((k, i) => k[0] > end.k[i][0] - 5) && apart < 25, `${name}: the host comes back to the same race`);
  }
  writeFileSync(join(out, name + '.json'), JSON.stringify({ name, ids, own, before, after, host }));
}

try {
  if (await fetch(BASE + 'healthz').then(() => true, () => false)) throw new Error(`something else is using port ${PORT}`);
  if (!opt.server) execFileSync('dotnet', ['build', PROJECT, '-v', 'q', '-nologo'], { stdio: ['ignore', 'ignore', 'inherit'] });
  execFileSync('createdb', [DB]);
  const log = openSync(join(out, 'server.log'), 'w');
  server = spawn('dotnet', [join(PROJECT, 'bin/Debug/net10.0/BillionaireKart.Server.dll'), '--urls', BASE], { cwd: PROJECT, stdio: ['ignore', log, log],
    env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', ConnectionStrings__Kart: `Host=localhost;Database=${DB}`, Kart__StaticRoot: SITE, Kart__KeyDirectory: join(out, 'keys') } });
  server.unref(); // The exit handler tears down this temporary server and its database.
  for (let n = 0; !(await fetch(BASE + 'healthz').then(r => r.ok, () => false)); n++) { if (n > 120 || server.exitCode != null) throw new Error('the server did not start; see ' + join(out, 'server.log')); await sleep(250); }
  try { browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }); }
  catch { browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] }); }
  const pages = [await player('host'), await player('guest')];
  for (const p of pages) await online(p);
  if (opt.languages || only?.includes('languages')) {
    await race(pages);
    const [a,b] = await Promise.all(pages.map(p => p.evaluate(async () => {
      const { t, locale } = await import('/src/i18n/index.js');
      const { room } = BK.app.online;
      const edition = (await import('/src/core/edition.js')).default;
      return { locale, edition, sign:t('MOVE FAST. BREAK LAWS.'), code:room.code, track:BK.app.session.def.id,
        grid:BK.app.session.race.karts.map(k => k.racer.id), version:(await import('/src/core/version.js')).raceVersion() };
    })));
    if (storeGuest) {
      ok(a.edition === '' && b.edition === 'store', 'regular and Store clients share a race');
      await Promise.all(pages.map(p => p.screenshot({ path:join(out, p.who + '-race.png') })));
    }
    ok(a.locale === 'es' && b.locale === (storeGuest ? 'vi' : 'zh-Hant') && a.sign !== b.sign &&
      ![a.sign,b.sign].includes('MOVE FAST. BREAK LAWS.'), 'Spanish and ' + (storeGuest ? 'Vietnamese' : 'Traditional Chinese') + ' signs in one race');
    ok(a.code === b.code && a.track === 'silicon-valley' && b.track === a.track && JSON.stringify(a.grid) === JSON.stringify(b.grid), 'same room, track and starting grid after 18 seconds');
    ok(a.version === b.version && a.version !== 'mixed' && (!opt.site || a.version.length === 14), 'both clients loaded matching race revisions');
  }
  for (const name of Object.keys(CASES)) if (!only || only.includes(name)) await run(name, pages);
  for (const name of Object.keys(LONE)) if (!only || only.includes(name)) await runLone(name, pages);
} catch (e) { fails++; console.error(`FAIL  ${e.stack || e}`); }
finally { await browser?.close().catch(() => {}); }
console.log(fails ? `\nnet-check pages: ${fails} FAILED` : '\nnet-check pages: ok');
process.exitCode = fails ? 1 : 0;
