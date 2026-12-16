#!/usr/bin/env node
/* Text check, in two parts.

   Signs: loads every track in a real (headless) browser and records every piece of text the game paints onto
   a canvas (gantries, billboards, blimps, boards, name plates). Reports text that was squashed sideways by a
   maxWidth, or that runs off the edge of its canvas, and saves a start-line screenshot of each track so the
   gantry name can be looked at. Text hidden behind other geometry cannot be detected here: look at the screenshots.
   Two things are let through on purpose: signs drawn one letter at a time, and tickers far wider than their canvas.

   Screens: known text is never shortened. Opens every menu, online, and race screen at phone, tablet, computer, and TV
   sizes with the longest name the game knows in every slot (racers, tracks, cups, specials, player names, buttons) and
   a typed name of sixteen Ws, and fails when a visible text leaves its box, its panel, or the screen, is cut off by
   something that clips, sits on another text, is broken inside a word, or ends in an ellipsis that is not in the
   words themselves. The name tags over the karts and the shared picture must draw their names unsqueezed.
   No race server is needed: the rooms are made up in the page.

   Usage: node tools/text-check.mjs [--signs | --screens] [--out dir] [--root dir]      exits 1 if anything is flagged
     signs:   [--track id]
     screens: [--only name,name] [--size 390x844,tv] [--shots]   --shots saves every screen, not only the flagged ones */
import http from 'node:http';
import { readFile, mkdir, readdir } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('text-check');   // two heavy jobs at a time on this machine: see slot.mjs

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
const root = resolve(opt.root || join(dirname(fileURLToPath(import.meta.url)), '..'));
const outdir = opt.out || '/tmp/bk-text-check'; await mkdir(outdir, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
const server = http.createServer(async (req, res) => { try { let p = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (p.endsWith('/')) p = join(p, 'index.html'); const d = await readFile(p); res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(d); } catch { res.writeHead(404); res.end('nf'); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
// the game asks its server only at an address that has one: the screens part opens it at such an address, which leads here
const LOCAL = 'localhost:5212', mapped = `--host-resolver-rules=MAP ${LOCAL} 127.0.0.1:${server.address().port}`;
let browser; try { browser = await chromium.launch({ channel: 'chrome', headless: true, args: [mapped, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] }); } catch { browser = await chromium.launch({ headless: true, args: [mapped] }); }
const init = () => {
  window.__textLog = [];
  const P = CanvasRenderingContext2D.prototype, orig = P.fillText;
  P.fillText = function (text, x, y, maxWidth) {
    try {
      const m = this.measureText(text), w = m.width, c = this.canvas, t = this.getTransform();
      const al = this.textAlign, left = al === 'center' ? x - w / 2 : (al === 'right' || al === 'end') ? x - w : x;
      const eff = maxWidth != null && w > maxWidth ? maxWidth : w, l2 = al === 'center' ? x - eff / 2 : (al === 'right' || al === 'end') ? x - eff : x;
      const rot = Math.abs(t.b) > 0.01 || Math.abs(t.c) > 0.01;
      const X0 = t.a * l2 + t.e, X1 = t.a * (l2 + eff) + t.e, top = t.d * (y - m.actualBoundingBoxAscent) + t.f, bot = t.d * (y + m.actualBoundingBoxDescent) + t.f;
      const rec = { text: String(text).slice(0, 60), font: this.font, cw: c.width, ch: c.height, squash: maxWidth != null && w > maxWidth ? +(maxWidth / w).toFixed(2) : 1, off: rot ? 0 : Math.round(Math.max(0, -Math.min(X0, X1), Math.max(X0, X1) - c.width)), offY: rot ? 0 : Math.round(Math.max(0, -Math.min(top, bot), Math.max(top, bot) - c.height)), dom: !!c.isConnected, cls: c.className || '' };
      if (String(text).trim()) window.__textLog.push(rec);
    } catch {}
    return orig.apply(this, arguments);
  };
};
const all = (await readdir(join(root, 'src/tracks'))).filter(f => f.endsWith('.js') && !f.startsWith('_')).map(f => f.slice(0, -3)).sort();   // every track file, so a new track is checked without editing this list
const tracks = opt.track ? [opt.track] : all;
let total = 0;
if (!opt.screens) {
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' }); await ctx.addInitScript(init);
for (const id of tracks) {
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + `?track=${id}&r=larrysergey&intro=0&seed=3&q=high`, { waitUntil: 'load' });
  await page.waitForFunction('window.BK && BK.race', null, { timeout: 40000 }); await page.waitForTimeout(2600);
  await page.screenshot({ path: join(outdir, `start-${id}.jpg`), type: 'jpeg', quality: 86 });
  const log = await page.evaluate(() => window.__textLog);
  const seen = new Set(), flagged = [];
  let scrolling = 0;
  for (const r of log) {
    if (r.text.trim().length === 1) r.squash = 1;                       // a sign laid out one letter at a time: a narrowed letter there is a choice of typeface
    if (r.off > r.cw * 0.6) { r.off = 0; scrolling++; }                   // far wider than its canvas: a ticker that scrolls past, not a sign that was cut
    if (r.squash >= 0.9 && r.off <= 3 && r.offY <= 3) continue;
    const k = r.text + r.cw; if (seen.has(k)) continue; seen.add(k); flagged.push(r);
  }
  console.log(`\n== ${id}: ${log.length} text draws, ${flagged.length} flagged${scrolling ? ` (${scrolling} scrolling, not checked)` : ''}${errs.length ? ' ERR ' + errs[0] : ''}`);
  total += flagged.length;
  for (const r of flagged) console.log(`   ${r.squash < 0.9 ? 'squashed to ' + Math.round(r.squash * 100) + '%' : ''}${r.off > 3 ? ' runs ' + r.off + 'px off the side' : ''}${r.offY > 3 ? ' runs ' + r.offY + 'px off top/bottom' : ''} | "${r.text}" | ${r.font.slice(0, 34)} | canvas ${r.cw}x${r.ch}${r.dom ? ' (HUD ' + r.cls + ')' : ''}`);
  await page.close();
}
await ctx.close();
}
if (!opt.signs && !opt.track) total += await screens();
await browser.close(); server.close();
console.log(`\nscreenshots in ${outdir}`);
console.log(total ? `text-check: ${total} flagged` : 'text-check: ok');
process.exit(total ? 1 : 0);

/* ---------- screens ---------- */

/* Where the game is opened: the touch screens, the computer, and inside the apps (a stand-in window.BKShell, as
   tools/platform-check.mjs has): a TV, with the margins Android TV and Apple TV ask for, a desktop app, which has Quit,
   and a phone app, which has Save picture. safe: the insets of a notched phone (top, right, bottom, left). */
function places() {
  const phone = (w, h, up, side) => [{ w, h, safe: up }, { w: h, h: w, safe: side }];
  return [
    { name: 'touch', touch: true, sizes: [...phone(320, 568), ...phone(375, 667), ...phone(390, 844, [47, 0, 34, 0], [0, 47, 21, 47]), ...phone(430, 932, [59, 0, 34, 0], [0, 59, 21, 59]), ...phone(768, 1024), ...phone(820, 1180, [24, 0, 20, 0], [24, 0, 20, 0])] },
    { name: 'computer', sizes: [{ w: 1280, h: 720 }, { w: 1280, h: 800 }, { w: 1920, h: 1080 }, { w: 1024, h: 768 }] },
    { name: 'phone app', touch: true, shell: { platform: 'ios', os: 'ios', form: 'phone', caps: ['store', 'share', 'saveImage', 'haptics'] }, sizes: [...phone(375, 667), ...phone(390, 844, [47, 0, 34, 0], [0, 47, 21, 47])] },
    { name: 'desktop app', shell: { platform: 'desktop', os: 'windows', form: 'desktop', caps: ['store', 'quit', 'window'] }, sizes: [{ w: 1280, h: 720 }, { w: 1280, h: 800 }] },
    { name: 'tv', shell: { platform: 'android', os: 'android', form: 'tv', caps: ['store'] }, sizes: [{ w: 960, h: 540, safe: [27, 48, 27, 48] }, { w: 1280, h: 720, safe: [36, 64, 36, 64] }, { w: 1920, h: 1080, safe: [60, 80, 60, 80] }] },
  ];
}
function fakeShell(cfg) {
  window.BKShell = { v: 1, store: 'dev', shellVersion: '1.0.0', shellBuild: '7', mode: 'live', liveOrigin: location.origin, bundledBuild: '0'.repeat(40), launchUrl: null, save: {}, ...cfg, post() {}, listen() {} };
}

/* Runs in the page once: fills every list of names with the longest ones and builds window.__screens, the ways to open
   each screen. A value that only one racer or track has today is given to all, so whoever is in a slot fills it. */
async function fillWithLongest() {
  const load = p => import(p), A = BK.app, M = A.menus;
  const [{ RACERS }, { TRACKS, loadTrack, TRACK_BY_ID }, { CUPS }, { HANDLE_TITLES }, { Online }, { RaceSession }, { WatchPanel }, share, { ITEMS }, { ACHIEVEMENTS }] = await Promise.all(['/src/content/racers.js', '/src/content/tracks.js', '/src/content/cups.js', '/src/content/handles.js', '/src/ui/online.js', '/src/game/session.js', '/src/ui/watch.js', '/src/ui/share.js', '/src/race/items.js', '/src/content/achievements.js'].map(load));
  await Promise.all(TRACKS.map(t => loadTrack(t.id)));
  // nothing that moves or fades is measured half way, and the race behind the menus stands still
  document.head.append(Object.assign(document.createElement('style'), { textContent: '*, *::before, *::after { animation: none !important; transition: none !important; } .wipe { display: none !important; }' }));
  A.wipe = { active: false, through: async fn => fn?.() }; A.raceBehind = () => {}; A.audio.say = A.audio.music = A.audio.event = A.audio.play = A.audio.ui = () => {};
  A.onRaceDone = () => {};
  const g = document.createElement('canvas').getContext('2d');
  const wide = (text, font) => { g.font = font; return g.measureText(text).width; };
  const widest = (list, n = 1, font = '600 100px Fredoka') => { const s = [...new Set(list)].sort((a, b) => wide(b, font) - wide(a, font)); return n === 1 ? s[0] : s.slice(0, n); };
  // the longest racer names, with two from the App Store edition; the last is the widest single word
  const names = window.__names = ['Larry & Sergey', 'Lorry & Surge', 'Zuckerborg'];
  const trackNames = widest(TRACKS.map(t => t.name), 3), tagline = widest(TRACKS.map(t => t.tagline));
  const title = widest(RACERS.map(r => r.title)), special = widest(RACERS.map(r => r.special.name)), text = widest(RACERS.map(r => r.special.text)), quote = widest(RACERS.map(r => r.quote)), bio = widest(RACERS.map(r => r.bio));
  const win = widest(RACERS.map(r => r.barks.win)), lose = widest(RACERS.map(r => r.barks.lose)), bark = widest(RACERS.flatMap(r => Object.values(r.barks).flat()));
  const note = widest(TRACKS.flatMap(t => t.lapNotes || []).map(n => n.replace(/<[^>]+>/g, '')).concat(''));
  RACERS.forEach((r, i) => { r.name = names[i % 3]; r.title = title; r.quote = quote; r.bio = bio; r.special = { ...r.special, name: special, text }; r.barks = { ...r.barks, win, lose }; });
  TRACKS.forEach((t, i) => { t.name = trackNames[i % 3]; t.tagline = tagline; });
  const cup = CUPS.find(c => c.name === widest(CUPS.map(c => c.name)));
  const trackId = TRACKS.find(t => t.name === trackNames[0]).id, def = TRACK_BY_ID[trackId];
  // a save with something in every place: long times, large counts, a trophy with three stars for every cup
  const D = A.save.data, time = 588.888;
  A.save.write = () => {}; A.save.bestFor = () => ({ race: time, lap: 388.888 }); A.save.trophy = () => ({ rank: 1, points: 60, stars: 3 });
  Object.assign(D.stats, { races: 8888, wins: 8888, coins: 88888, hitsGiven: 8888 });
  D.last.racer = RACERS.slice(0, 4).map(r => r.id);
  // a pad whose buttons have the longest names, on every action; four long keys for every key action
  const pad = { index: 0, connected: true, mapping: 'standard', id: 'Xbox Wireless Controller Extended Gamepad (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
  for (const a of Object.keys(A.input.padBinds)) A.input.padBinds[a] = [11];
  const keys = ['ShiftRight', 'NumpadMultiply', 'ControlRight', 'CapsLock'];
  for (const layout of Object.values(A.input.keyBinds)) for (const a of Object.keys(layout)) layout[a] = keys.slice();

  /* a made-up room: the longest player name the game gives out, and typed names of sixteen wide letters */
  const numbers = 8888, handle = { title: HANDLE_TITLES.indexOf(widest(HANDLE_TITLES)), number: numbers };
  const typed = ['W'.repeat(16), 'WWWW MMMM WWW MM', null];   // one word, several, and none (the handle)
  const O = A.online = new Online(A); await O.css; await O.qr;
  const conn = { you: 'm0', ready: true, opts: {}, now: () => 0, send() {}, close() {}, on() {} };
  const money = 888e9;
  const room = (n, o = {}) => ({ code: 'WMWM', host: 'm0', public: false, phase: 'lobby', until: 888000, rules: { mode: 'single', cup: null, cc: 200, level: 'normal', cpus: true, pick: 'vote' },
    members: Array.from({ length: n }, (_, i) => ({ id: 'm' + i, handle, name: o.public ? null : typed[i % 3], racer: RACERS[i].id, connected: i !== 2, track: TRACKS[i % 4].id, valuation: money })), ...o });
  const inRoom = r => { O.conn = conn; O.me = { id: 'm0', handle, rating: { valuation: money, races: 3 } }; O.state = 'ready'; O.notice = null; O.leaving = false; O.room = r; O.saveName(typed[0]); O.names.clear(); for (const m of r?.members || []) O.names.set(m.id, { handle, name: m.name }); };
  const online = (screen, r, params) => () => { noRace(); inRoom(r()); O.show(screen, params); };
  const cupState = { tracks: cup.tracks, index: 2, totals: Object.fromEntries(RACERS.slice(0, 8).map(r => [r.id, 60])), places: {}, ended: true };
  const cupRules = { mode: 'cup', cup: cup.id, cc: 200, level: 'normal', cpus: true, pick: 'host' };
  const lastRace = people => ({ trackId, results: RACERS.slice(0, 8).map((r, i) => ({ racer: r.id, rank: i + 1, member: i < people ? 'm' + i : null, time, estimated: i === 5, points: 15, before: money / 2, after: money })) });

  const noRace = () => { M.close(); A.trackCard?.remove(); A.trackCard = null; O.setPill(null); O.setBanner(null); O.clearNote?.(); document.querySelectorAll('.install-overlay').forEach(e => e.remove()); A.padsLost = []; if (A.session && !A.attract) { A.session.dispose(); A.session = null; A._attract(); } if (A.session) A.session.paused = true; };
  const menu = (name, params, flow = {}) => () => { noRace(); A.flow = { mode: 'gp', players: 1, racers: [RACERS[0].id], devices: ['any'], cc: 200, level: 'normal', ...flow }; M.reset('main'); M.open(name, params); };
  const result = (people, o = {}) => RACERS.slice(0, 8).map((r, i) => ({ racer: r, rank: i + 1, time, bestLap: 388.888, estimated: i === 6, isPlayer: i < people, playerIndex: i, points: 15, kart: { lapTimes: [time, time, time] }, stats: { hitsGiven: 88, hitsTaken: 88, drifts: 88, boosts: 88, overtakes: 88, topSpeed: 88, coins: 88 }, ...o }));
  const records = n => ({ newBestRace: true, newBestLap: true, raceBy: 0, lapBy: 1, players: n });
  const challenge = { mode: 'race', track: trackId, trackDef: def, cc: 200, time, racer: RACERS[0], id: 'x' };
  const screens = window.__screens = {
    title: () => { noRace(); A.challengeAsk = Promise.resolve(challenge); M.reset('title'); },
    main: () => { noRace(); A.onlineState = 'ok'; A.checkOnline = () => Promise.resolve('ok'); M.reset('main'); },
    players: menu('players'), setup: menu('setup'), 'setup-trial': menu('setup', {}, { mode: 'timetrial' }), cups: menu('cups'), tracks: menu('tracks', {}, { mode: 'vs' }),
    join: () => { menu('join', { n: 4 })(); for (const d of ['kb1', 'kb2', 'pad0']) M.handle('confirm', d); },
    racers: menu('racers', { player: 0 }), 'racers-p4': menu('racers', { player: 3 }, { players: 4, racers: RACERS.slice(3, 6).map(r => r.id) }),
    options: menu('options'), keyboard: menu('keyboard'), pad: menu('pad'), howto: menu('howto'), 'howto-pad': () => { const was = A.input.lastDevice; A.input.lastDevice = 'pad0'; menu('howto')(); A.input.lastDevice = was; }, items: menu('items'), records: menu('records'),
    'records-trial': () => { menu('records')(); M.screen.el.querySelectorAll('.record-modes .chip')[1].click(); },
    quit: menu('quit'), flick: menu('flick', { go() {} }),
    pause: () => { noRace(); const can = A.canRescue; A.canRescue = () => true; M.reset('pause'); A.canRescue = can; },
    'pause-turn': () => { noRace(); const was = A.mustTurn; A.mustTurn = () => true; M.reset('pause'); A.mustTurn = was; },
    'pause-pads': () => { noRace(); const was = A.padNotice; A.padNotice = () => ['Controllers disconnected for Player 1, Player 2, Player 3, and Player 4', 'Reconnect them to keep racing.']; M.reset('pause'); A.padNotice = was; },
    results: menu('results', { results: result(1), gp: null, track: def, records: records(1), best: 1 }, { challenge }),
    'results-4': menu('results', { results: result(4), gp: null, track: def, records: records(4), best: 8 }),
    'results-photo': menu('results', { results: result(2).map((r, i) => ({ ...r, time: time + i * 0.1 })), gp: null, track: def, records: null, best: 1 }),
    'results-cup': menu('results', { results: result(4), gp: { totals: Object.fromEntries(RACERS.map(r => [r.id, 60])), index: 2, count: 4, last: true }, track: def, records: records(4) }),
    'results-trial': menu('results', { results: result(1).slice(0, 1), gp: null, track: def, records: records(1), trialCc: 200, trialBest: time + 88.888 }),
    'cup-results': menu('cupResults', { cup, standings: RACERS.slice(0, 8).map((racer, i) => ({ racer, points: 60, isPlayer: i < 2 })), playerRanks: [1, 2], stars: 3 }, { challenge: { mode: 'cup', cup: cup.id, points: 8 } }),
    online: () => { online('online', () => null)(); O.notice = 'Every room is taken right now. Try again soon.'; O.refreshHub(); },
    'online-failed': () => { noRace(); O.conn = null; O.state = 'failed'; O.show('online'); },
    'online-updating': () => { noRace(); O.conn = null; O.state = 'updating'; O.progress = { done: 88e6, total: 188e6 }; O.show('online'); },
    'online-store': () => { noRace(); O.conn = null; O.state = 'store'; O.show('online'); },
    'online-name': online('onlineName', () => null), 'online-join': online('onlineJoin', () => null, { code: 'WMWM', error: 'The camera is off for this game. Type the code instead.' }),
    'room-1': online('onlineRoom', () => room(1)), 'room-4': online('onlineRoom', () => room(4)),
    'room-8': online('onlineRoom', () => room(8, { rules: cupRules, host: 'm1' })),
    'room-waiting': online('onlineRoom', () => { const r = room(8); r.members[5].racer = null; return r; }),
    'room-standings': () => { O.standingsSeen = null; online('onlineRoom', () => room(8, { rules: cupRules, cupState, last: lastRace(8) }))(); },
    'public-8': online('onlinePublic', () => room(8, { public: true })),
    'online-racers': online('onlineRacers', () => room(8)),
    rules: online('onlineRules', () => room(2)), 'rules-cup': online('onlineRules', () => room(2, { rules: cupRules })),
    'track-pick': online('onlineTrack', () => room(8, { phase: 'track' })), 'track-vote': online('onlineTrack', () => room(8, { public: true, phase: 'track', offer: TRACKS.slice(0, 3).map(t => t.id) })),
    'online-results': online('onlineResults', () => room(8, { phase: 'results', last: lastRace(8) })),
    'online-results-cup': online('onlineResults', () => room(8, { phase: 'results', rules: cupRules, cupState: { ...cupState, ended: false }, last: lastRace(8) })),
    'online-results-public': online('onlineResults', () => { const r = room(8, { public: true, phase: 'results', last: lastRace(8) }); r.members[0].ready = true; return r; }),
    // a line about someone else, on each screen that has a place for it, and while watching
    'track-note': () => { screens['track-pick'](); O.tell?.('m3', 'is reconnecting'); }, 'results-note': () => { screens['online-results-cup'](); O.tell?.('m3', 'is reconnecting'); },
    'racers-asked': () => { online('onlineRacers', () => room(8, { phase: 'track' }))(); O.asking = true; O.show('onlineRacers'); O.asking = false; },
    'rich-list': async () => {
      const real = window.fetch;
      window.fetch = (u, ...a) => /leaderboard/.test(String(u?.url || u)) ? Promise.resolve(new Response(JSON.stringify({ rows: Array.from({ length: 20 }, (_, i) => ({ rank: 31 + i, handle, valuation: money })), me: { rank: 8888, valuation: money } }), { headers: { 'Content-Type': 'application/json' } })) : real(u, ...a);
      online('onlineBoard', () => null)(); await new Promise(r => setTimeout(r, 60)); window.fetch = real;
    },
    'online-pause': () => { online('onlineRoom', () => room(8, { public: true }))(); const can = A.canRescue; A.canRescue = () => true; if (!A.session) A._attract(); A.session.paused = true; A.session.config.trackId = trackId; M.reset('onlinePause'); A.canRescue = can; },
    pill: () => { online('onlineRoom', () => room(8))(); O.setPill('The race server is updating. Back in a moment.', true); },
    install: () => { screens.main(); BKInstall.open(null, { room: 'WMWM' }); },
    'install-have': () => { screens.main(); BKInstall.open(null, { room: 'WMWM', hasApp: true }); },
  };

  /* a race for one to four players on this screen, with the most that its HUD shows of each racer */
  const race = n => {
    noRace(); M.close(); A._clearScene();
    A.session = new RaceSession(A, { trackId, players: Array.from({ length: n }, (_, i) => ({ racerId: RACERS[i].id, device: n === 1 ? 'any' : ['kb1', 'kb2', 'pad0', 'pad1'][i] })), cc: 200, level: 'normal', intro: false, seed: 5 });
    A.session.paused = true;
    return A.session;
  };
  const item = widest(Object.values(ITEMS).map(i => i.name));
  const said = h => {
    h.banner('', '', 1e6); h.$.feed.replaceChildren(); h.feed(`<b>${names[0]}</b> got you with ${item}`, 1e6); h.feed(note || item, 1e6);
    h.$.talkName.textContent = names[0]; h.$.talkLine.textContent = bark; h.$.talk.classList.add('show');
  };
  const watch = finished => () => {   // online, after the line: always one player to a screen
    const s = race(1), karts = s.race.karts;
    inRoom(room(8));
    const rows = karts.map((kart, i) => ({ kart, name: typed[(i + 1) % 3] || O.nameOf('m2'), color: '#ff4d6d', me: i === 7, finished, rank: i + 1, lap: 3, laps: 3, prog: 0.6, time }));
    const h = s.huds[0]; h.root.classList.add('hud-after');
    new WatchPanel(h, { onStep() {}, onPick() {} }).render({ target: rows[2], rows, board: true, switchable: true, until: 88 });
    for (const r of rows.slice(0, 2)) h.feed(`<b>${r.name}</b> finished 8th`, 1e6);
    s.touch?.root.classList.add('done');
  };
  for (const n of [1, 2, 3, 4]) screens['race-' + n] = () => race(n).huds.forEach(said);
  screens['race-watch'] = watch(false); screens['race-watch-done'] = watch(true);
  screens['race-card'] = () => { race(1).huds[0].setVisible(false); A.session.touch?.setVisible(false); const c = A.trackCard = document.createElement('div'); c.className = 'track-card'; c.innerHTML = `<div class="cup-line">${cup.name} · Race 4 of 4</div><h1>${def.name}</h1><p>${tagline}</p>`; A.ui.append(c); };
  screens['race-banner'] = () => { race(1); inRoom(room(8)); O.setBanner('Race in progress. You are in the next one.'); O.setPill('Reconnecting…'); M.close(); O.room.phase = 'race'; A.session.huds.forEach(h => h.setVisible(false)); A.session.huds = []; O.tell?.('m3', 'is reconnecting'); };
  // what the screens draw on canvases: the tags over the karts (every racer's, then every person's) and the shared picture
  window.__canvases = async () => {
    window.__textLog.length = 0;
    const s = race(1), kv = s.view.karts.find(k => !k.kart.isPlayer);
    for (const name of [...typed.filter(Boolean), ...HANDLE_TITLES.map(t => `${t} ${numbers}`)]) for (const away of [false, true]) O.drawTag(kv, name, '#ff4d6d', away);
    const tags = window.__textLog.splice(0).filter(r => r.ch <= 160 && r.text.trim().length > 2).map(r => ({ ...r, where: 'name tag' }));
    for (const t of trackNames) for (const racer of RACERS.slice(0, 3)) for (const o of [{ mode: 'race' }, { mode: 'race', estimated: true }, { mode: 'cup', cup, points: 60 }])
      await share.drawCard({ racer, rank: 8, fieldSize: 8, track: { id: trackId, name: t }, time, cc: 200, ...o });
    return tags.concat(window.__textLog.splice(0).map(r => ({ ...r, where: 'shared picture' })));
  };
  return { screens: Object.keys(screens), names, trackNames, handle: O.nameOf('m2'), achievements: ACHIEVEMENTS.length };
}

/* Runs in the page: every fault in the text on screen now. */
function measure() {
  const faults = [], T = 1.5, W = innerWidth, H = innerHeight;
  const ui = [...document.querySelectorAll('#ui, .install-overlay')].at(-1);
  // words that end in an ellipsis by themselves; any other is a name somebody cut short
  const OWN = /(Reconnecting|Connecting|Updating the game|Loading the track|Buttons|Keys|Press a button|One moment)…$/;
  const SKIP = '.logo, .scroll-fade, .hud-ink, .hud-warm, .hud-banner, .hud-wrong, .hud-coin-pop, .tc-zone, kbd + kbd:empty, [hidden]';
  const name = e => (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/)[0] : e.tagName.toLowerCase());
  const where = e => (name(e.parentElement) + ' ' + name(e)).trim();
  const walk = document.createTreeWalker(ui, NodeFilter.SHOW_TEXT), seen = [];
  for (let n; (n = walk.nextNode());) {
    const text = n.textContent.trim(), e = n.parentElement; if (!text || e.closest(SKIP) || e.closest('svg')) continue;
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || !e.getClientRects().length) continue;
    let dim = false; for (let a = e; a && a !== ui; a = a.parentElement) if (+getComputedStyle(a).opacity < 0.05) dim = true; if (dim) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    // the letters themselves: a line's box is taller than its letters, and a tight line height lets boxes overlap harmlessly
    const size = parseFloat(cs.fontSize), lines = [...r.getClientRects()].filter(q => q.width > 0.5).map(q => { const c = (q.top + q.bottom) / 2, h = Math.min(q.height, size * 0.72) / 2; return { left: q.left, right: q.right - (parseFloat(cs.letterSpacing) || 0), top: c - h, bottom: c + h }; });
    if (!lines.length) continue;
    const say = what => faults.push({ at: where(e), text: text.slice(0, 60), what });
    if (/…$/.test(text) && !OWN.test(text)) say('ends in an ellipsis');
    if (cs.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) say('cut with an ellipsis');
    const box = { left: Math.min(...lines.map(q => q.left)), right: Math.max(...lines.map(q => q.right)), top: Math.min(...lines.map(q => q.top)), bottom: Math.max(...lines.map(q => q.bottom)) };
    // inside every box around it, as far as the screen; down a list that scrolls, anywhere the scroll can reach
    let tall = false, inside = true, cut = false, hidden = false;
    for (let a = e; a && a !== ui.parentElement; a = a.parentElement) {
      const s = getComputedStyle(a); if (s.display === 'inline' || s.display === 'contents') continue;
      const q = a.getBoundingClientRect(), k = a.offsetWidth ? q.width / a.offsetWidth : 1;
      const bl = parseFloat(s.borderLeftWidth) * k || 0, br = parseFloat(s.borderRightWidth) * k || 0, bt = parseFloat(s.borderTopWidth) * k || 0, bb = parseFloat(s.borderBottomWidth) * k || 0;
      const clips = s.overflowX !== 'visible' || s.overflowY !== 'visible', scrolls = /auto|scroll/.test(s.overflowY);
      if (!inside && !clips) { if (s.position === 'absolute' || s.position === 'fixed') inside = false; continue; }
      const l = q.left + bl - box.left, rr = box.right - (q.right - br), t = q.top + bt - box.top, b = box.bottom - (q.bottom - bb);
      if (l > T || rr > T) { say(`${Math.round(Math.max(l, rr))} px ${clips ? 'cut off by' : 'wider than'} ${name(a)}`); cut = true; break; }
      if (scrolls) { if (!tall && t > a.scrollTop + T) { say(`above the top of ${name(a)}, where no scroll reaches`); cut = true; break; } if (t > 0 || b > 0) hidden = true; tall = true; }
      else if (!tall && (t > T || b > T)) { say(`${Math.round(Math.max(t, b))} px ${clips ? 'cut off by' : 'taller than'} ${name(a)}`); cut = true; break; }
      if (s.position === 'absolute' || s.position === 'fixed') inside = false;   // placed by hand: from here up only what clips it matters
    }
    if (!cut && (box.left < -T || box.right > W + T || (!tall && (box.top < -T || box.bottom > H + T)))) say('off the screen');
    // a word broken in two (a typed name with nowhere else to break may be)
    const words = n.textContent.matchAll(/[^\s\-/]+/g);
    for (const m of words) { if (m[0].length < 3 || /^[WM]{9,}$/.test(m[0])) continue; r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const tops = [...r.getClientRects()].filter(q => q.width > 0.5).map(q => Math.round(q.top)); if (Math.max(...tops) - Math.min(...tops) > size * 0.5) { say(`"${m[0]}" broken across lines`); break; } }
    if (!hidden) seen.push({ e, lines, text, box });
  }
  // a name in a field: all of it, without moving the cursor
  for (const e of ui.querySelectorAll('input[type=text]')) {
    if (!e.getClientRects().length) continue;
    const cs = getComputedStyle(e), g = document.createElement('canvas').getContext('2d'), text = e.value || e.placeholder; g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const over = g.measureText(text).width - (e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    if (over > 0.5) faults.push({ at: where(e), text, what: `${Math.ceil(over)} px wider than its field` });
  }
  // two texts on top of each other
  for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) {
    const a = seen[i], b = seen[j]; if (a.box.right < b.box.left || b.box.right < a.box.left || a.box.bottom < b.box.top || b.box.bottom < a.box.top) continue;
    if (a.e.closest('.ol-pill, .ol-banner, .menu-note') !== b.e.closest('.ol-pill, .ol-banner, .menu-note')) continue;   // news over a screen, for a moment
    if (a.lines.some(p => b.lines.some(q => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2))) faults.push({ at: where(a.e), text: a.text.slice(0, 60), what: `on top of "${b.text.slice(0, 40)}" (${where(b.e)})` });
  }
  return faults;
}

async function screens() {
  let bad = 0;
  // the rule itself: nothing in the stylesheets may shorten text
  for (const f of (await readdir(join(root, 'styles'))).filter(f => f.endsWith('.css'))) {
    const css = (await readFile(join(root, 'styles', f), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
    css.split('\n').forEach((line, i) => { if (/text-overflow|line-clamp/.test(line)) { bad++; console.log(`FAIL styles/${f}:${i + 1} shortens text: ${line.trim().slice(0, 90)}`); } });
  }
  const only = opt.only ? String(opt.only).split(',') : null, want = opt.size ? String(opt.size).split(',') : null;
  const found = new Map(); let looked = 0;
  for (const place of places()) {
    const sizes = place.sizes.filter(s => !want || want.includes(`${s.w}x${s.h}`) || want.includes(place.name)); if (!sizes.length) continue;
    const ctx = await browser.newContext({ viewport: { width: sizes[0].w, height: sizes[0].h }, ...(place.touch ? { isMobile: true, hasTouch: true } : {}), serviceWorkers: 'block' });
    await ctx.addInitScript(init); if (place.shell) await ctx.addInitScript(fakeShell, place.shell);
    await ctx.addInitScript(() => { try { sessionStorage.setItem('bk-sheet-seen', '1'); } catch { /* no storage */ } });
    const page = await ctx.newPage(); page.on('pageerror', e => { bad++; console.log(`FAIL ${place.name}: page error: ${e.message}`); });
    await page.goto(`http://${LOCAL}/?q=low${place.name === 'touch' ? '&install=ios' : ''}`, { waitUntil: 'load' });   // a phone's browser, which offers the app
    await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title' && !document.getElementById('boot'), null, { timeout: 120000 });
    const known = await page.evaluate(fillWithLongest);
    const list = known.screens.filter(n => (only ? only.some(o => n === o || (o.endsWith('*') && n.startsWith(o.slice(0, -1)))) : true)
      && !(place.name !== 'touch' && /^install/.test(n)) && !(n === 'quit' && !place.shell?.caps.includes('quit')) && !(place.name === 'tv' && /flick|turn|keyboard/.test(n)));
    for (const { w, h, safe } of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(s => { for (const [k, v] of Object.entries({ t: s[0], r: s[1], b: s[2], l: s[3] })) for (const p of ['--safe-', '--inset-']) document.documentElement.style.setProperty(p + k, v + 'px'); }, safe || [0, 0, 0, 0]);
      for (const name of list) {
        const faults = await page.evaluate(async ([name, code]) => {
          await window.__screens[name]();
          for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r));
          await document.fonts.ready;
          return (0, eval)('(' + code + ')')();
        }, [name, String(measure)]);
        looked++;
        const tag = `${place.name === 'touch' || place.name === 'computer' ? '' : place.name + ' '}${w}x${h}`;
        for (const f of faults) {   // one line for each place and kind of fault, with the texts and sizes that show it
          const px = +(f.what.match(/^(\d+) px/)?.[1] || 0), k = `${name} | ${f.at} | ${f.what.replace(/^\d+ px /, '').replace(/ ?".*?"/g, '')}`;
          if (!found.has(k)) found.set(k, { texts: new Set(), at: new Map() });
          const x = found.get(k); x.texts.add(f.text); x.at.set(tag, Math.max(px, x.at.get(tag) || 0));
        }
        if (opt.shots || faults.length) await page.screenshot({ path: join(outdir, `${name}-${tag.replace(/ /g, '-')}.jpg`), type: 'jpeg', quality: 80 });
      }
    }
    if (place.name === 'computer' && !only) {
      const drawn = (await page.evaluate(() => window.__canvases())).filter(r => r.squash < 0.995 || r.off > 0 || r.offY > 0);
      for (const where of new Set(drawn.map(r => r.where))) {
        const list = drawn.filter(r => r.where === where).sort((a, b) => a.squash - b.squash || b.off + b.offY - a.off - a.offY), r = list[0]; bad++;
        console.log(`FAIL ${where}: ${new Set(list.map(r => r.text)).size} texts, the worst "${r.text}" ${r.squash < 0.995 ? `squeezed to ${Math.round(r.squash * 100)}%` : `${Math.max(r.off, r.offY)} px off its picture`}`);
      }
    }
    await ctx.close();
  }
  for (const [k, { texts, at }] of [...found].sort((a, b) => a[0].localeCompare(b[0]))) console.log(`FAIL ${k}: ${[...texts].slice(0, 3).map(t => `"${t}"`).join(', ')}${texts.size > 3 ? `, and ${texts.size - 3} more` : ''}\n       ${[...at].map(([tag, px]) => tag + (px ? ` (${px} px)` : '')).join(', ')}`);
  console.log(`screens: ${looked} looked at, ${found.size + bad} faults`);
  return found.size + bad;
}
