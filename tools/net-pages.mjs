/* Coming back to an online race, on two real pages and the real server: node tools/net-check.mjs --pages
   (docs/online-protocol.md, "Ownership"). Two players race with CPUs. Once each, the guest and the host close the page
   mid-race and open it again, and go out of sight for 13 s; and the host's page stalls for 2.6 s. The other player's
   page records every kart ten times a second. It fails when a kart there goes back or stands still again, or when the
   player does not carry on from where the stand-in had the kart.
   Builds and starts the server itself on its own database, and stops and removes both.

   Usage: node tools/net-check.mjs --pages [--only guest-reload,host-reload,guest-hidden,host-hidden,host-stall]
            [--hidden 13] [--port 5211] [--out dir] [--site dir] [--server dir] [--report]
     --hidden           seconds out of sight
     --site, --server   another checkout to take the game, or the (built) server, from: an older copy of either must
                        still work with this one
     --report           print the numbers only, and never fail */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, openSync, writeFileSync } from 'node:fs';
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
const VIEW = { width: 720, height: 405 };
async function player(name) {
  const ctx = await browser.newContext({ viewport: VIEW, serviceWorkers: 'block' }), page = await ctx.newPage();
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] });
    let hidden = false; const held = [], raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = fn => hidden ? held.push(fn) : raf(t => { if (hidden) held.push(fn); else fn(t); });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' });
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
  await p.goto(BASE + '?netauto=1', { waitUntil: 'load' });
  await until(p, () => window.BK?.app?.menus?.screen?.spec.name === 'title'); await p.waitForTimeout(500);
  await p.keyboard.press('Enter');
  await until(p, () => BK.app.menus.screen?.spec.name === 'main'); await p.waitForTimeout(300);
  await p.evaluate(() => { BK.app.goOnline(); });   // what the Online button does, on any port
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
  'host-stall': { who: 0, go: p => p.evaluate(() => { const t = performance.now(); while (performance.now() - t < 2600); }), back: async () => {} },
};

async function run(name, pages) {
  const c = CASES[name], [A, B] = pages, p = pages[c.who], seer = pages[1 - c.who];
  for (const q of pages) await q.evaluate(() => { const o = BK.app.online; if (o.room) o.leaveRoom(); if (o.inRace()) o.toScene(() => o.show('online')); });
  await A.waitForTimeout(1500);
  await A.evaluate(() => BK.app.online.create()); await until(A, () => !!BK.app.online.room);
  const code = await A.evaluate(() => BK.app.online.room.code);
  await B.evaluate(c => BK.app.online.join(c), code); await until(B, () => !!BK.app.online.room);
  await A.evaluate(() => BK.app.online.conn.send({ t: 'racer', id: 'elon' })); await B.evaluate(() => BK.app.online.conn.send({ t: 'racer', id: 'sam' }));
  await until(A, () => BK.app.online.room.members.length === 2 && BK.app.online.room.members.every(m => m.racer));
  await A.evaluate(() => { const c = BK.app.online.conn; c.send({ t: 'rules', rules: { cpus: true, pick: 'host' } }); c.send({ t: 'track', id: 'silicon-valley' }); c.send({ t: 'start' }); });
  await Promise.all(pages.map(q => racing(q, 18)));
  const me = await p.evaluate(() => BK.app.online.you), all = await seer.evaluate(() => BK.app.session.net.slots.map(s => ({ slot: s.slot, member: s.member, owner: s.owner })));
  const own = all.find(s => s.member === me).slot, slots = all.filter(s => s.owner === me).map(s => s.slot);
  const state = q => q.evaluate(i => { const s = BK.app.session, k = s.race.karts[i]; return { t: s.race.time, rd: k.raceDistance, lap: k.lap, item: k.item, v: k.speed, mine: !k.puppet, rank: k.rank }; }, own);
  const sockets = p.sockets; p.errs = [];
  await record(seer); await sleep(500);
  const left = await state(seer);
  await c.go(p); await c.back(p);
  // the moment the kart is in its player's hands again, on both screens
  await until(p, i => { const s = BK.app.session, net = s?.net; return net && !s.race.karts[i].puppet && (net.conn.now() - net.startAt) * 0.06 - net.n < 15; }, own, 20000);
  const [got, shown] = await Promise.all([state(p), state(seer)]);
  await p.waitForTimeout(900);
  await Promise.all([p.screenshot({ path: join(out, `${name}-back.jpg`), type: 'jpeg', quality: 80 }), seer.screenshot({ path: join(out, `${name}-other.jpg`), type: 'jpeg', quality: 80 })]);
  await sleep(6000);
  const after = await state(p), seen = await seer.evaluate(() => { clearInterval(seenTimer); return seen; });
  writeFileSync(join(out, name + '.json'), JSON.stringify({ name, own, slots, left, got, shown, after, seen }));
  const s = study(seen, slots, await seer.evaluate(() => BK.app.session.race.track.length)), worst = Math.max(0, ...s.stills.map(x => x.for));
  const times = [...new Set(s.stills.map(x => `${f1(x.at)} s (${f1(x.for)} s)`))];
  console.log(`\n${name}: ${slots.length} kart${slots.length > 1 ? 's' : ''} recorded on the other screen, ${seen.length} samples`);
  console.log(`      the player's kart: ${f1(left.rd)} m, lap ${left.lap}, ${left.rank} when it left at ${f1(left.t)} s; taken over at ${f1(got.rd)} m, lap ${got.lap}, ${got.rank}, ${f1(got.v)} m/s at ${f1(got.t)} s (the other screen: ${f1(shown.rd)} m, lap ${shown.lap}); ${f1(after.rd)} m 7 s later`);
  console.log(`      furthest back between two samples ${f1(s.back)} m; stood still ${s.stills.length} times${times.length ? ': ' + times.slice(0, 8).join(', ') : ''}; ${s.moves} changes of hands`);
  if (p.errs.length || (name === 'host-stall' && p.sockets !== sockets)) console.log(`      errors from the server: ${p.errs.join(' ') || 'none'}; connections opened: ${p.sockets - sockets}`);
  ok(s.back < 5, `${name}: no kart goes back on the other screen`);
  ok(worst < (name === 'host-stall' ? 2.6 : 1), `${name}: no kart stands still there`);
  ok(got.rd > left.rd && got.lap >= left.lap && Math.abs(got.rd - shown.rd) < 25 && got.v > 3, `${name}: the player carries on from where the kart had got to`);
  ok(after.rd > got.rd + 60, `${name}: and drives on`);
  if (name === 'host-stall') ok(p.sockets === sockets && !p.errs.some(e => e.includes('rate')), `${name}: the server keeps the connection`);
  else ok(s.moves === slots.length * 2, `${name}: every kart changes hands twice, out and back`);
}

try {
  if (await fetch(BASE + 'healthz').then(() => true, () => false)) throw new Error(`something else is using port ${PORT}`);
  if (!opt.server) execFileSync('dotnet', ['build', PROJECT, '-v', 'q', '-nologo'], { stdio: ['ignore', 'ignore', 'inherit'] });
  execFileSync('createdb', [DB]);
  const log = openSync(join(out, 'server.log'), 'w');
  server = spawn('dotnet', [join(PROJECT, 'bin/Debug/net10.0/BillionaireKart.Server.dll'), '--urls', BASE], { cwd: PROJECT, stdio: ['ignore', log, log],
    env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', ConnectionStrings__Kart: `Host=localhost;Database=${DB}`, Kart__StaticRoot: SITE, Kart__KeyDirectory: join(out, 'keys') } });
  for (let n = 0; !(await fetch(BASE + 'healthz').then(r => r.ok, () => false)); n++) { if (n > 120 || server.exitCode != null) throw new Error('the server did not start; see ' + join(out, 'server.log')); await sleep(250); }
  try { browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }); }
  catch { browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] }); }
  const pages = [await player('host'), await player('guest')];
  for (const p of pages) await online(p);
  for (const name of Object.keys(CASES)) if (!only || only.includes(name)) await run(name, pages);
} catch (e) { fails++; console.error(`FAIL  ${e.stack || e}`); }
finally { await browser?.close().catch(() => {}); }
console.log(fails ? `\nnet-check pages: ${fails} FAILED` : '\nnet-check pages: ok');
process.exitCode = fails ? 1 : 0;
