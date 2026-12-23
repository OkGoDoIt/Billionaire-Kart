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
   words themselves. Each screen must also prove that it is showing: the names and labels it was given (wants, below) have
   to be there to see, as often as they were given: not hidden, not faded out, not behind something, and within reach of a
   scroll. An empty screen fails. The name tags over the karts and the shared picture must draw their names unsqueezed.
   No race server is needed: the rooms are made up in the page.

   --lang vi runs the layout checks with the actual roster and courses.
   English phrases in wants aren't valid assertions about translated copy.
   Check the loaded language and that each screen has visible text instead.
   Usage: node tools/text-check.mjs [--signs | --screens] [--out dir] [--root dir]      exits 1 if anything is flagged
     signs:   [--track id]
     screens: [--only name,name] [--size 390x844,tv] [--shots]   --shots saves every screen, not only the flagged ones */
import http from 'node:http';
import { readFile, mkdir, readdir } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('text-check');   // a few heavy jobs at a time on this machine: see slot.mjs

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
const lang = opt.lang || 'en';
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
  await page.goto(base + `?track=${id}&r=larrysergey&intro=0&seed=3&q=high&lang=${encodeURIComponent(lang)}`, { waitUntil: 'load' });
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
async function fillWithLongest(localized) {
  const load = p => import(p), A = BK.app, M = A.menus;
  const [{ RACERS }, { TRACKS, loadTrack, TRACK_BY_ID }, { CUPS }, { HANDLE_TITLES, words, handleId }, { Online }, { RaceSession }, { WatchPanel }, share, { ITEMS }, { handleName }, { PAD_ACTIONS }, { KEY_ACTIONS }, { CLASSES }, { default: P }, { tagArt }, { nameHtml }] = await Promise.all(['/src/content/racers.js', '/src/content/tracks.js', '/src/content/cups.js', '/src/content/handles.js', '/src/ui/online.js', '/src/game/session.js', '/src/ui/watch.js', '/src/ui/share.js', '/src/race/items.js', '/src/content/handles.js', '/src/core/input.js', '/src/core/keyboard.js', '/src/race/kart.js', '/src/platform/platform.js', '/src/render/kartview.js', '/src/ui/symbols.js'].map(load));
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
  // The widest English entries are not the widest translations. The racer
  // picker sizes each row from all 16 profiles, including the hidden ones.
  // Replacing them hid overlaps in the Spanish and Vietnamese stat panels.
  if (!localized) {
    RACERS.forEach((r, i) => { r.name = names[i % 3]; r.title = title; r.quote = quote; r.bio = bio; r.special = { ...r.special, name: special, text }; r.barks = { ...r.barks, win, lose }; });
    TRACKS.forEach((t, i) => { t.name = trackNames[i % 3]; t.tagline = tagline; });
  }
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
  const pair = widest(words.first) + ' ' + widest(words.last);
  const numbers = 8888, handle = { title: handleId(widest([...HANDLE_TITLES, pair])), number: numbers };
  // Two short words can wrap. The longest single word can't, so odd seats use that.
  const word = { title: handleId(widest(HANDLE_TITLES.filter(t => !/[\s-]/.test(t)))), number: numbers }, handles = [handle, word];
  D.racerNames = Object.fromEntries([0, 1, 2, 3].map(i => [i, { title:i % 2 ? word.title : handleId(pair), number:numbers+i }]));
  const typed = ['W'.repeat(16), 'WWWW MMMM WWW MM', null];   // one word, several, and none (the handle)
  const O = A.online = new Online(A); await O.css; await O.qr;
  const conn = { you: 'm0', ready: true, opts: {}, now: () => 0, send() {}, close() {}, on() {} };
  const money = 888e9;
  const room = (n, o = {}) => ({ code: 'WMWM', host: 'm0', public: false, phase: 'lobby', until: 888000, rules: { mode: 'single', cup: null, cc: 200, level: 'normal', cpus: true, pick: 'vote' },
    members: Array.from({ length: n }, (_, i) => ({ id: 'm' + i, handle: handles[i % 2], name: o.public ? null : typed[i % 3], racer: RACERS[i].id, connected: i !== 2, track: TRACKS[i % 4].id, valuation: money })), ...o });
  const inRoom = r => { O.conn = conn; O.me = { id: 'm0', handle, rating: { valuation: money, races: 3 } }; O.state = 'ready'; O.notice = null; O.leaving = false; O.room = r; A.save.roomName = typed[0]; O.names.clear(); for (const m of r?.members || []) O.names.set(m.id, { handle: m.handle, name: m.name }); };
  const publicGrid = n => {
    const r = room(n, { public: true, until: 18000 });
    for (const m of r.members) m.connected = true;
    return r;
  };
  const online = (screen, r, params, presence = null) => () => {
    noRace(); inRoom(r()); O.presence = presence;
    if (O.room?.watching) { O.conn = { ...conn, you: 'viewer' }; O.me.id = 'viewer'; }
    O.show(screen, params);
  };
  const cupState = { tracks: cup.tracks, index: 2, totals: Object.fromEntries(RACERS.slice(0, 8).map(r => [r.id, 60])), places: {} };
  const cupRules = { mode: 'cup', cup: cup.id, cc: 200, level: 'normal', cpus: true, pick: 'vote' };
  const lastRace = (people, gap = 0) => ({ trackId, results: RACERS.slice(0, 8).map((r, i) => ({ racer: r.id, rank: i + 1, member: i < people ? 'm' + i : null, time: time + i * gap, estimated: i === 5, points: 15, before: money / 2, after: money })) });

  const noRace = () => { delete navigator.userAgent; delete navigator.userAgentData; M.close(); A.trackCard?.remove(); A.trackCard = null; O.setPill(null); O.setBanner(null); O.forgetOthers?.(); /* and its timers: a line from the last room would land on this screen */ document.querySelectorAll('.install-overlay').forEach(e => e.remove()); A.padsLost = []; if (A.session && !A.attract) { A.session.dispose(); A.session = null; A._attract(); } if (A.session) A.session.paused = true; };
  // the controller's rows, tab, and button are there while one is connected
  const held = on => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => (on ? [pad] : []) });
  const withPad = open => () => { held(true); open(); held(false); };
  const menu = (name, params, flow = {}) => () => { noRace(); A.flow = { mode: 'gp', players: 1, racers: [RACERS[0].id], devices: ['any'], cc: 200, level: 'normal', ...flow }; M.reset('main'); M.open(name, params); };
  const result = people => RACERS.slice(0, 8).map((r, i) => ({ racer: r, rank: i + 1, time, bestLap: 388.888, estimated: i === 6, isPlayer: i < people, playerIndex: i, points: 15, kart: { lapTimes: [time, time, time] }, stats: { hitsGiven: 88, hitsTaken: 88, drifts: 88, boosts: 88, overtakes: 88, topSpeed: 88, coins: 88, airtime: 88.8, items: 89 } }));
  const seats = players => ({ players, racers: RACERS.slice(0, players).map(r => r.id) });
  const cupResults = players => menu('cupResults', {
    cup, standings: RACERS.slice(0, 8).map((racer, i) => ({ racer, points: 60, isPlayer: i < players })),
    playerRanks: Array.from({ length: players }, (_, i) => i + 1), stars: 3,
  }, { ...seats(players), challenge: { mode: 'cup', cup: cup.id, points: 8 } });
  const records = n => ({ newBestRace: true, newBestLap: true, raceBy: 0, lapBy: 1, players: n });
  const challenge = { mode: 'race', track: trackId, trackDef: def, cc: 200, time, racer: RACERS[0], id: 'x' };
  const screens = window.__screens = {
    title: () => { noRace(); A.challengeAsk = Promise.resolve(challenge); M.reset('title'); },
    main: () => { noRace(); A.onlineState = 'ok'; A.checkOnline = () => Promise.resolve('ok'); M.reset('main'); },
    players: menu('privateRoom', {}, { privatePlay:true, legacyPhones:true }),
    // friends on phones of their own, and eight racers across a shared screen, another one, and two phones
    ...Object.fromEntries([['players-phones', 5, i => i], ['players-screens', 8, i => i < 4 ? 0 : i < 6 ? 4 : i]].map(([name, n, screen]) => [name, () => {
      noRace(); A.flow = { mode: 'vs', privatePlay: true, legacyPhones: true, players: 1, racers: [RACERS[0].id], devices: ['any'], cc: 150, level: 'normal' }; M.reset('main');
      const r = room(n);
      inRoom({ ...r, unified: true, members: r.members.map((m, i) => ({ ...m, name: i % 4 === 3 ? typed[0] : null, handle: handles[(i + 1) % 2], connected: true, screen: 'm' + screen(i), kind: 'phone' })) });
      M.open('privateRoom');
    }])),
    'players-4': menu('privateRoom', {}, { privatePlay:true, legacyPhones:true, players:4, racers:RACERS.slice(0, 4).map(r => r.id), devices:['kb1', 'pad0', 'pad1', 'kb2'] }), setup: menu('setup', {}, {mode:'vs', privatePlay:true}), 'setup-trial': menu('setup', {}, { mode: 'timetrial' }), cups: menu('cups'), tracks: menu('tracks', {}, { mode: 'vs' }),
    join: () => { A.canPair = () => false; menu('join', { n: 4 })(); for (const d of ['kb1', 'kb2', 'pad0']) M.handle('confirm', d); },
    'join-phones': () => { A.canPair = () => true; A.openPhones = () => new Promise(() => {}); menu('join', { n: 4 })(); M.screen.joinKey('kb1', 'KeyW'); M.screen.joinKey('kb2', 'ArrowUp'); M.handle('confirm', 'pad0'); },
    racers: menu('racers', { player: 0 }), 'racers-p4': menu('racers', { player: 3 }, { players: 4, racers: RACERS.slice(3, 6).map(r => r.id) }),
    gasPedal: menu('gasPedal'), steering: menu('steering'),
    options: withPad(menu('options')), keyboard: menu('keyboard'), pad: menu('pad'), howto: M.layer.classList.contains('tv') ? menu('howto') : withPad(menu('howto')), 'howto-pad': () => { withPad(menu('howto'))(); [...M.screen.el.querySelectorAll('.howto-head .chip')].at(-1)?.click(); }, items: menu('items'), records: menu('records'),
    'records-trial': () => { menu('records')(); M.screen.el.querySelectorAll('.record-modes .chip')[1].click(); },
    // inside an app: a link that brings progress, and one that cannot be followed
    ...(P.native ? { bring: menu('bringProgress', { packed: '', records: 88, trophies: 12, races: 8888 }), unreachable: menu('linkUnreachable') } : {}),
    quit: menu('quit'), flick: menu('flick', { go() {} }),
    pause: () => { noRace(); const can = A.canRescue; A.canRescue = () => true; M.reset('pause'); A.canRescue = can; },
    'pause-pads': () => { noRace(); const was = A.padNotice; A.padNotice = () => ['Controllers disconnected for Player 1, Player 2, Player 3, and Player 4', 'Reconnect them to keep racing.']; M.reset('pause'); A.padNotice = was; },
    results: menu('results', { results: result(1), gp: null, track: def, records: records(1), best: 1 }, { challenge }),
    // a race from the website on a Windows computer, whose offer has the longest label. An app offers nothing
    ...(P.native ? {} : { 'results-guide': () => {
      noRace();
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0' });
      Object.defineProperty(navigator, 'userAgentData', { configurable: true, value: undefined });
      A.onlineState = 'ok';
      A.flow = { quick: true, mode: 'vs', players: 1, racers: [RACERS[0].id], devices: ['any'], track: trackId, cc: 150, level: 'easy' };
      M.reset('main'); M.open('results', { results: result(1), gp: null, track: def, records: records(1) });
    } }),
    'results-last': menu('results', { results: result(0).map((r, i) => ({ ...r, time: time + i, estimated: false, isPlayer: i === 7, playerIndex: 0 })), track: def }, { racers: [RACERS[7].id] }),
    'results-4': menu('results', { results: result(4), track: def, records: records(4) }, seats(4)),
    // The short P1/P2 badges put the winner's headline right at the tablet width limit.
    'results-4-numbered': () => {
      const name = A.playerName;
      A.playerName = () => '';
      try { screens['results-4'](); } finally { A.playerName = name; }
    },
    'results-stats': () => { screens['results-4'](); M.screen.el.querySelector('.finish-stats').click(); },
    'results-photo': menu('results', { results: result(2).map((r, i) => ({ ...r, time: time + i * 0.1 })), track: def }, seats(2)),
    'results-cup': menu('results', { results: result(4), gp: { totals: cupState.totals, index: 3, count: 4, last: true }, track: def, records: records(4) }, seats(4)),
    'results-trial': menu('results', { results: result(1).slice(0, 1), gp: null, track: def, records: records(1), trialCc: 200, trialBest: time + 88.888 }),
    'cup-results': cupResults(2), 'cup-results-solo': cupResults(1),
    online: () => { online('online', () => null)(); O.notice = 'Every room is taken right now. Try again soon.'; O.refreshHub(); },
    'online-connecting': () => { noRace(); O.conn = null; O.state = 'connecting'; O.show('online'); },
    'online-failed': () => { noRace(); O.conn = null; O.state = 'failed'; O.show('online'); },
    'online-updating': () => { noRace(); O.conn = null; O.state = 'updating'; O.progress = { done: 88e6, total: 188e6 }; O.show('online'); },
    'online-store': () => { noRace(); O.conn = null; O.state = 'store'; O.show('online'); },
    'online-name': online('onlineName', () => null), 'online-join': online('onlineJoin', () => null, { code: 'WMWM', error: 'The camera is off for this game. Type the code instead.' }),
    'room-1': online('onlineRoom', () => room(1)), 'room-4': online('onlineRoom', () => room(4)),
    'room-8': online('onlineRoom', () => room(8, { rules: cupRules, host: 'm1' })),
    'room-race': online('onlineRoom', () => room(8, { phase: 'race', host: 'm1' })),   // with a newer version than the race that is on: this room until the next one
    'room-waiting': online('onlineRoom', () => { const r = room(8); r.members[5].racer = null; return r; }),
    // A completed cup routes through its own standings screen. Done returns the same players to the room.
    'room-standings': () => {
      noRace(); O.standingsSeen = null;
      inRoom(room(8, { rules: cupRules, cupState: { ...cupState, index: cup.tracks.length - 1 }, last: lastRace(8) }));
      O.route(O.room);
    },
    'room-after-standings': () => { screens['room-standings'](); M.screen.el.querySelector('.foot .btn.go').click(); },
    'public-1': online('onlinePublic', () => room(1, { public: true, until: null }), {}, { online: 0, waiting: 0, racing: 0 }),
    'public-estimate': online('onlinePublic', () => room(1, { public: true, until: null }), {}, { online: 12, available: 3, waitSamples: 5, waitSeconds: 25 }),
    'public-2': online('onlinePublic', () => room(2, { public: true, until: 18000 })),
    'public-6': online('onlinePublic', () => publicGrid(6)),
    'public-7': online('onlinePublic', () => publicGrid(7)),
    'public-full': online('onlinePublic', () => publicGrid(8)),
    'public-name': online('onlineName', () => room(2, { public: true, until: 18000 })),
    'public-racers': online('onlineRacers', () => room(2, { public: true, until: 18000 })),
    'public-8': online('onlinePublic', () => room(8, { public: true })),
    watch: online('onlineWatch', () => null, {}, { online: 88, racing: 88, waiting: 0 }),
    'watch-empty': online('onlineWatch', () => null, {}, { online: 0, racing: 0, waiting: 0 }),
    'watching-alone': online('onlineWatching', () => room(1, { watching: true })),
    watching: online('onlineWatching', () => room(4, { watching: true, phase: 'track' })),
    'watching-full': online('onlineWatching', () => room(8, { public: true, watching: true })),
    'online-racers': online('onlineRacers', () => room(8)),
    rules: online('onlineRules', () => room(2)), 'rules-cup': online('onlineRules', () => room(2, { rules: cupRules })),
    'track-pick': online('onlineTrack', () => room(8, { phase: 'track' })), 'track-vote': online('onlineTrack', () => room(8, { public: true, phase: 'track', offer: TRACKS.slice(0, 3).map(t => t.id) })),
    'online-results': online('onlineResults', () => room(8, { phase: 'results', last: lastRace(8) })),
    // A photo finish takes precedence over the cup recap, so give these drivers a one-second gap.
    'online-results-cup': online('onlineResults', () => room(8, { phase: 'results', rules: cupRules, cupState, last: lastRace(8, 1) })),
    'online-results-public': online('onlineResults', () => { const r = room(8, { public: true, phase: 'results', last: lastRace(8) }); r.members[0].ready = true; return r; }),
    // a line about someone else, on each screen that has a place for it, and while watching
    'track-note': () => { screens['track-pick'](); O.tell?.('m3', 'is reconnecting'); }, 'results-note': () => { screens['online-results-cup'](); O.tell?.('m3', 'is reconnecting'); },
    'racers-asked': () => { online('onlineRacers', () => room(8, { phase: 'track' }))(); O.asking = true; O.show('onlineRacers'); O.asking = false; },
    'rich-list': async () => {
      const real = window.fetch;
      window.fetch = (u, ...a) => /leaderboard/.test(String(u?.url || u)) ? Promise.resolve(new Response(JSON.stringify({ rows: Array.from({ length: 20 }, (_, i) => ({ rank: 31 + i, handle, valuation: money })), me: { rank: 8888, valuation: money } }), { headers: { 'Content-Type': 'application/json' } })) : real(u, ...a);
      online('onlineBoard', () => null)(); await new Promise(r => setTimeout(r, 60)); window.fetch = real;
    },
    'online-pause': () => {
      const s = race(1); s.huds[0].setVisible(false); s.touch?.setVisible(false);
      inRoom(room(8, { public: true }));
      const can = A.canRescue; A.canRescue = () => true; M.reset('onlinePause'); A.canRescue = can;
    },
    'watch-pause': async () => {
      online('onlineWatching', () => room(2, { watching: true }))();
      if (!A.session) await A._attract();
      A.session.paused = true; A.session.config.trackId = trackId; M.reset('onlinePause');
    },
    pill: () => { online('onlineRoom', () => room(8))(); O.setPill('The race server is updating. Back in a moment.', true); },
    install: () => { screens.main(); BKInstall.open(null, { room: 'WMWM' }); },
    'install-app': () => { screens.main(); BKInstall.open(null); },
    'install-have': () => { screens.main(); BKInstall.open(null, { room: 'WMWM', hasApp: true }); },
  };

  /* what each screen has to show: a text, or [text, how many times]; '=Start' is the whole text, not part of one. The racers' names go round, so a list of eight has
     the first two three times and the third twice. */
  const person = handleName(handle), classes = Object.values(CLASSES).map(c => c.name), levels = ['KartGPT Mini', 'KartGPT Pro', 'KartGPT AGI'], tv = P.form === 'tv', quits = P.has('quit');
  const times = list => [...new Set(list)].map(t => [t, list.filter(x => x === t).length]);
  const racersIn = n => times(RACERS.slice(0, n).map(r => r.name)), tracksIn = list => times(list.map(t => t.name)), cupTracksOf = c => c.tracks.map(id => TRACK_BY_ID[id]);
  const people = (n, pub) => times(Array.from({ length: n }, (_, i) => (!pub && typed[i % 3]) || handleName(handles[i % 2])));
  const exits = () => ['Race again', 'Change track', 'Main menu', !tv && '=Share', P.has('saveImage') && 'Save picture'].filter(Boolean);
  const grid = [{ portraits: RACERS.map(r => r.name) }, title, special, 'Choose '], engines = [...classes, '50cc', '100cc', '150cc', '200cc'];
  const roomOf = n => ['WMWM', ...people(n), ...racersIn(n), 'Change racer'];
  const winner = '=' + names[0] + ' wins!', fourPlayers = ['=P1', '=P2', '=P3', '=P4'];
  const sharedFinish = [...racersIn(8), def.name, winner, ...fourPlayers, '=DNF', 'Race stats', ...exits()];
  const cupFinish = [...racersIn(8), cup.name, ['=60', 8], 'Challenge beaten by 52 points', 'Replay cup', 'Change racer', 'Main menu'];
  const publicRoom = n => [...people(n, true), ...racersIn(n), 'Change name', 'Change racer', ...(n <= 2 ? ['WMWM', 'Invite a friend', ...(!tv ? ['Share link'] : [])] : [])];
  const wants = {
    title: ['A friend’s challenge', 'Beat 9:48.9', `${def.name} · 200cc`, 'to race'], main: ['Grand Prix', 'Quick Race', 'Time Trial', '=Online', 'How to play', '=Options', 'Records', ...(quits ? ['=Quit'] : [])],
    players: ['Add players', 'Add a player here'], 'players-phones': ['=Players', [handleName(handles[1]), 3], handleName(handles[0]), typed[0]], 'players-screens': ['=Players', [handleName(handles[1]), 4], [handleName(handles[0]), 2], [typed[0], 2]], 'players-4': ['=Players', ...[1, 2, 3].map(i => handleName(D.racerNames[i]))], setup: [...engines, ['=KartGPT', 3], '=Mini', '=Pro', '=AGI', 'Choose a track', 'Add players'], 'setup-trial': engines, cups: [...CUPS.map(c => c.name), ...tracksIn(CUPS.flatMap(cupTracksOf)), ['60 points', 3]],
    tracks: [...tracksIn(TRACKS), ['9:48.9', TRACKS.length]], join: ['Keyboard P1', 'Keyboard P2', 'Controller 1', 'Press a button to join'], 'join-phones': ['P1', 'P2', 'P3', 'P4', tv ? '=Open' : 'Press a button to join', '=Start'], racers: [...grid, `Choose ${names[0]}`], 'racers-p4': [...grid, 'Player 4'],
    steering: ['Advanced steering', 'Classic', 'Smooth', 'Linear', 'Fixed', 'Instant', 'No drift', '=Done'],
    gasPedal: ['Gas pedal', '=Left', '=Right', 'Slide left or right', 'Flick up to use an item', 'Pull down to brake', '=Done'],
    options: ['Music', 'Sound effects', 'Graphics', 'Controller', 'Camera shake', 'Steering assist'], keyboard: [...Object.values(KEY_ACTIONS), ['Right Shift', 7], ['Num Multiply', 7], '=Solo', 'Player 1', 'Player 2', 'Restore this layout', '=Done'],
    pad: [...PAD_ACTIONS.map(a => a.label), ['Right stick click', PAD_ACTIONS.length], 'Left stick', 'Stick + D-pad', 'Reset to defaults', '=Done'], howto: ['Controls', tv ? 'Left or Right' : 'Steer', 'Go faster', '=Done', ...(tv ? [] : ['Controller buttons']), 'See the items'],
    'howto-pad': ['Right stick click or right trigger', 'Right stick click or left trigger', 'Rescue', '=Done'], items: Object.values(ITEMS).map(i => i.name), records: [...tracksIn(TRACKS), ['9:48.9', TRACKS.length * 4]], 'records-trial': [...tracksIn(TRACKS), ['9:48.9', TRACKS.length * 5], 'Class unknown'],
    bring: ['Bring in your progress?', '88 records, 12 trophies, and 8888 races from your browser.', 'Bring it in', 'Not now'], unreachable: ['Can’t reach the online server', '=Back'],
    quit: ['Quit the game?', '=Quit', 'Cancel'], flick: ['Flick to trick', 'Turn on', 'Not now'], pause: ['=Paused', '=Resume', 'Rescue kart', 'Restart race', 'How to play', '=Options', 'Quit to menu'],
    'pause-pads': ['Controllers disconnected for Player 1, Player 2, Player 3, and Player 4', '=Resume', 'Quit to menu'], results: [...racersIn(8), def.name, 'You win!', ...exits()],
    'results-guide': [...racersIn(8), def.name, 'Race again', new URLSearchParams(location.search).has('install') ? 'Get the app' : 'Download for Windows', 'Main menu'],
    'results-last': [...racersIn(8), def.name, '=8th place', winner, '=You', ...exits()],
    'results-4': [...sharedFinish, 'New best time', 'New best lap'],
    'results-4-numbered': [...sharedFinish, '=New best time by P1', '=New best lap by P2'],
    'results-stats': ['Race stats', ...fourPlayers, 'Hostile takeovers', 'Lawsuits weathered', 'Drifts', 'Boosts', 'Overtakes', 'Coins banked', 'Top speed (km/h)', 'Air time (s)', 'Items used', ['=88', 24], ['=317', 4], ['=88.8', 4], ['=89', 4], '=Back'],
    'results-photo': [...racersIn(8), winner, 'Photo finish', `${names[0]} beat ${names[1]} by 100 ms`, ...exits()],
    'results-cup': [...racersIn(8), def.name, winner, ...fourPlayers, 'Race 4 of 4', ['=+15', 8], ['=60', 8], 'See final standings'],
    'results-trial': [def.name, 'New personal best', 'Lap 1', 'Lap 2', 'Lap 3', ...exits()],
    'cup-results': [...cupFinish, winner, '=P1', '=P2'], 'cup-results-solo': [...cupFinish, '=Champion!', '=You'],
    online: [person, 'Change name', 'Find a Race', 'Join with a code', 'Rich List', 'Every room is taken right now.'],
    'online-connecting': ['Connecting…'], 'online-failed': ['Can’t connect', 'Try again', '=Back'], 'online-updating': ['Updating the game', ' MB'], 'online-store': ['Versions on different laps', 'Try again', '=Back'], 'online-name': [...person.split(' #')[0].split(' '), '#8888', '=Shuffle', '=Save'], 'online-join': [['=W', 3], ['=M', 3], '=B', '=Z', 'Type the code instead.'],
    'room-1': [...roomOf(1), 'Type their code', 'Change rules', 'Waiting for friends to join.'], 'room-4': [...roomOf(4), 'Change rules', '=Start', 'Reconnecting'], 'room-8': [...roomOf(8), cup.name, 'Change rules', '=Start', 'Reconnecting'],
    'room-race': [...roomOf(8), 'You’re racing next'],
    'room-waiting': ['WMWM', ...people(8), 'Choosing a racer', 'Waiting for everyone to pick a racer'],
    'room-standings': [cup.name, 'Final standings', ...racersIn(8), ...people(8), ['=60', 8], '=You', '=Done'],
    'room-after-standings': [...roomOf(8), cup.name, 'Change rules', '=Start', 'Reconnecting'],
    'public-1': [...publicRoom(1), 'Waiting for a rival', 'only player online'],
    'public-estimate': [...publicRoom(1), '13 online', 'Typical wait', '25 sec'],
    'public-6': [...publicRoom(6), '2 seats open'], 'public-7': [...publicRoom(7), '1 seat open'],
    'public-full': [...people(8, true), ...racersIn(8), 'Grid full'],
    'public-name': [...person.split(' #')[0].split(' '), '#8888', '=Shuffle', '=Save', '0:18'], 'public-racers': [...grid, '0:18'],
    'public-2': [...publicRoom(2), 'Track vote in', '0:18'], 'public-8': [...publicRoom(8), 'Reconnecting'],
    watch: ['Watch live', 'Watch friends', 'Find a race', '88 players'], 'watch-empty': ['No public races live', 'Watch friends', 'Find a race'],
    watching: [...people(4), ...racersIn(4), 'Racers are voting', 'Join as racer', 'Stop watching'],
    'watching-alone': [...people(1), ...racersIn(1), 'Waiting for racers', 'Join as racer', 'Stop watching'],
    'watching-full': [...people(8, true), ...racersIn(8), 'All seats are taken', 'Stop watching'],
    'online-racers': grid, 'racers-asked': grid, rules: ['Single races', '=Cup', 'Nearby and invited', 'Invited only', ...engines, ...levels, '=On', '=Off'], 'rules-cup': [...CUPS.map(c => c.name), ...tracksIn(cupTracksOf(cup)), ...engines, ...levels],
    'track-pick': [...tracksIn(TRACKS), 'Random', '14:48'], 'track-note': [...tracksIn(TRACKS), 'Random', '14:48', typed[0], 'is reconnecting'], 'track-vote': [...trackNames, 'Random', '14:48'],
    'online-results': [...racersIn(8), ...people(8), def.name, 'Next race', '=Leave'], 'online-results-cup': [...racersIn(8), ...people(8), def.name, cup.name, 'Race 3 of 4', '60 pts', ['=+15', 8], ['=60', 8], 'Next race', '=Leave'], 'results-note': [...racersIn(8), ...people(8), 'is reconnecting', 'Next race', '=Leave'],
    'online-results-public': [...racersIn(8), ...people(8, true), def.name, 'Your valuation', 'Waiting for the others', '=Leave'], 'rich-list': [[person, 21], '=8888', 'All time', 'This week'], 'online-pause': [def.name, '=Resume', 'Rescue kart', '=Options', 'Leave race'],
    'watch-pause': [def.name, 'Resume watching', '=Options', 'Stop watching'],
    pill: ['The race server is updating. Back in a moment.', ...people(8)], 'install-app': ['Get the app', 'Install with TestFlight', 'Add to Home Screen', 'Play in Safari'], install: ['Join room WMWM', 'I already have the app', 'Play in Safari', 'Add to Home Screen'], 'install-have': ['Open the app', 'WMWM', 'I don’t have the app', 'Play in Safari'],
    'race-card': [def.name, `${cup.name} · Race 4 of 4`, tagline], 'race-banner': ['You’re racing next', 'Reconnecting…', ...(O.tell ? [typed[0], 'is reconnecting'] : [])],
  };
  window.__wants = name => wants[name] || null;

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
    const rows = karts.map((kart, i) => ({ kart, who: { person: true, symbol: 'person', first: typed[(i + 1) % 3] || O.nameOf('m2'), second: RACERS[i].name, color: '#ff4d6d' }, me: i === 7, finished, rank: i + 1, lap: 3, laps: 3, prog: 0.6, time }));
    const h = s.huds[0]; h.root.classList.add('hud-after');
    new WatchPanel(h, { onStep() {}, onPick() {} }).render({ target: rows[2], rows, board: true, switchable: true, until: 88 });
    for (const r of rows.slice(0, 2)) h.feed(`<b>${nameHtml(r.who)}</b> finished 8th`, 1e6);
    s.touch?.root.classList.add('done');
  };
  for (const n of [1, 2, 3, 4]) {
    screens['race-' + n] = () => {
      race(n).huds.forEach(said);
      // every pane's feed and speech bubble, and with three players and an empty cell the board, which lists the whole field
      const field = A.session.board?.rect ? times(A.session.race.karts.map(k => k.racer.name)) : [];
      wants['race-' + n] = [['got you with ' + item, n], [bark, n], ['=th', n], [names[0], n * 2 + (field.find(([t]) => t === names[0])?.[1] || 0)], ...field.filter(([t]) => t !== names[0])];
    };
  }
  // online: a friend who got you, under the longest name one can type, and a stranger, whose preset name is the small one
  for (const [key, first, second] of [['race-friend', typed[0], names[0]], ['race-stranger', names[0], person]]) {
    screens[key] = () => {
      const h = race(1).huds[0], who = { symbol: 'person', first, second }; said(h); h.$.feed.replaceChildren();
      for (const row of [`<b>${nameHtml(who)}</b> got you with ${item}`, `You stole ${item} from <b>${nameHtml(who)}</b>`]) h.feed(row, 1e6);
      h._talkUntil = 0; h.talk(RACERS[0], bark, 1e6, who);
    };
    wants[key] = [[first, 3], [second, 1], ['got you with ' + item, 1], bark];
  }
  screens['race-watch'] = watch(false); screens['race-watch-done'] = watch(true);
  // seven others on the board (the wide names go round from the second), the third of them on the card, the first two in the feed, and you
  wants['race-watch'] = [[typed[0], 3], [typed[1], 4], [person, 3], '=You', 'Watching', [' finished 8th', 2], 'Results in 1:28', '=th', ['3/3', 9]];
  wants['race-watch-done'] = [...wants['race-watch'].slice(0, -1), ['9:48.9', 9]];
  screens['race-card'] = () => { race(1).huds[0].setVisible(false); A.session.touch?.setVisible(false); const c = A.trackCard = document.createElement('div'); c.className = 'track-card'; c.innerHTML = `<div class="cup-line">${cup.name} · Race 4 of 4</div><h1>${def.name}</h1><p>${tagline}</p>`; A.ui.append(c); };
  screens['race-banner'] = () => { race(1); inRoom(room(8)); O.setBanner('You’re racing next'); O.setPill('Reconnecting…'); M.close(); O.room.phase = 'race'; A.session.huds.forEach(h => h.setVisible(false)); A.session.huds = []; O.tell?.('m3', 'is reconnecting'); };
  // what the screens draw on canvases: the tags over the karts (every racer's, then every person's) and the shared picture
  window.__canvases = async () => {
    window.__textLog.length = 0;
    race(1);
    for (const name of [...typed.filter(Boolean), '雪のきつね🦊', 'الصقر', '🏎️'.repeat(16), ...[...HANDLE_TITLES, pair].map(t => `${t} #${numbers}`)]) for (const symbol of ['person', 'kb', null]) for (const [first, second] of [[name, names[0]], [names[0], name]]) tagArt({ person: true, symbol, first, second, color: '#ff4d6d' });
    const tags = window.__textLog.splice(0).filter(r => r.ch <= 160 && r.text.trim().length > 2).map(r => ({ ...r, where: 'name tag' }));
    for (const t of trackNames) for (const racer of RACERS.slice(0, 3)) for (const o of [{ mode: 'race' }, { mode: 'race', estimated: true }, { mode: 'cup', cup, points: 60 }])
      await share.drawCard({ racer, rank: 8, fieldSize: 8, track: { id: trackId, name: t }, time, cc: 200, ...o });
    return tags.concat(window.__textLog.splice(0).map(r => ({ ...r, where: 'shared picture' })));
  };
  return { screens: Object.keys(screens), names, trackNames, handle: person };
}

/* Runs in the page: every fault in the text on screen now. */
function measure(wants, localized) {
  const faults = [], showing = [], T = 1.5, W = innerWidth, H = innerHeight;
  // Measure the active stats dialog separately from the inert standings underneath.
  const ui = [...document.querySelectorAll('#ui, .install-overlay, .finish-detail[role=dialog]')].at(-1);
  // A short scroll used to leave a strip of undimmed content below the fade.
  // Check its bounds before hiding it for the text visibility checks below.
  const fade = ui.querySelector('.scroll-fade');
  if (fade?.getClientRects().length && +getComputedStyle(fade).opacity > 0) {
    const screen = ui.querySelector('.menu-screen'), top = screen.scrollTop;
    const aligned = () => {
      const { left, right, bottom } = fade.getBoundingClientRect();
      return Math.max(Math.abs(left), Math.abs(right - W), Math.abs(bottom - H)) <= 1;
    };
    const initial = aligned();
    screen.scrollTop = (screen.scrollHeight - screen.clientHeight) / 2;
    const halfway = aligned();
    screen.scrollTop = top;
    if (!initial || !halfway) faults.push({ at: 'scroll fade', text: '', what: 'does not span the bottom edge' });
  }
  // words that end in an ellipsis by themselves; any other is a name somebody cut short
  const OWN = /(Reconnecting|Connecting|Updating the game|Loading the track|Buttons|Keys|Delete|Press a button|One moment)…$/;
  const SKIP = '.name-picker .sr, .logo, .scroll-fade, .hud-ink, .hud-warm, .hud-banner, .hud-wrong, .hud-coin-pop, .tc-zone > :not(.pedal-guide), kbd + kbd:empty, [hidden]';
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
    if (/…$/.test(text) && !localized && !OWN.test(text)) say('ends in an ellipsis');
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
      // A cap-trimmed line excludes the font margins in Range's rectangle. If the
      // ink can overhang its own line, still check every parent, clip, and neighbor.
      else if (!tall && !(a === e && !clips && s.textBoxTrim === 'trim-both') && (t > T || b > T)) { say(`${Math.round(Math.max(t, b))} px ${clips ? 'cut off by' : 'taller than'} ${name(a)}`); cut = true; break; }
      if (s.position === 'absolute' || s.position === 'fixed') inside = false;   // placed by hand: from here up only what clips it matters
    }
    if (!cut && (box.left < -T || box.right > W + T || (!tall && (box.top < -T || box.bottom > H + T)))) say('off the screen');
    // a word broken in two (a typed name with nowhere else to break may be)
    // Chinese, Japanese, Korean, and Thai wrap without Latin word delimiters.
    const words = localized && /^(zh|ja|ko|th)/.test(document.documentElement.lang) ? [] : n.textContent.matchAll(/[^\s\-/]+/g);
    for (const m of words) { if (m[0].length < 3 || /^[WM]{9,}$/.test(m[0])) continue; r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const tops = [...r.getClientRects()].filter(q => q.width > 0.5).map(q => Math.round(q.top)); if (Math.max(...tops) - Math.min(...tops) > size * 0.5) { say(`"${m[0]}" broken across lines`); break; } }
    if (!hidden) seen.push({ e, lines, text, box });
    // there to see: at least as clear as a card that is off (0.35), and on the screen or where a scroll brings it, with nothing solid in front
    let clear = 1; for (let a = e; a && a !== ui.parentElement; a = a.parentElement) clear *= +getComputedStyle(a).opacity;
    if (clear < 0.3 || (!hidden && (box.right < 0 || box.left > W || box.bottom < 0 || box.top > H))) continue;
    showing.push({ text: text.replace(/\s+/g, ' '), e, at: hidden ? null : lines[0] });
  }
  for (const e of ui.querySelectorAll('input[type=text]')) if (e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden') showing.push({ text: e.value || e.placeholder, e, at: null });
  // (the HUD lets touches through, so for this question everything takes them)
  const all = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '* { pointer-events: auto !important; } .scroll-fade { display: none !important; }' }));
  const solid = a => { const s = getComputedStyle(a), m = s.backgroundColor.match(/[\d.]+/g) || []; let o = 1; for (let b = a; b; b = b.parentElement) o *= +getComputedStyle(b).opacity; return o > 0.6 && s.visibility !== 'hidden' && ((m.length < 4 ? m.length > 0 : +m[3] > 0.6) || (s.backgroundImage !== 'none' && !/rgba\(|transparent/.test(s.backgroundImage)) || a.tagName === 'IMG' || a.tagName === 'CANVAS'); };
  const behind = ({ e, at }) => { if (!at) return false; for (const a of document.elementsFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2)) { if (a === e || a.contains(e) || e.contains(a)) return false; if (solid(a)) return true; } return false; };
  const visible = showing.filter(t => !behind(t)), plain = visible.map(t => t.text); all.remove();
  if (localized && !plain.length) faults.push({ at:'the screen', text:'', what:'no visible translated content' });
  if (!wants) faults.push({ at: 'the check', text: '', what: 'has no list of what this screen must show' });
  for (const w of wants || []) {
    if (w.portraits) {
      // Compact grids devote the whole button to the portrait. Every racer
      // still needs an accessible name and the selected name on the card.
      const tiles = [...ui.querySelectorAll('.racer-tile')];
      const plates = tiles.some(t => t.querySelector('span')?.getClientRects().length);
      if (tiles.length !== w.portraits.length) faults.push({ at: 'picker', text: '', what: 'missing portraits' });
      for (const [i, tile] of tiles.entries()) {
        const text = w.portraits[i];
        if (tile.getAttribute('aria-label') !== text || !tile.getClientRects().length) faults.push({ at: 'portrait', text, what: 'missing or misnamed' });
        if (plates && !visible.some(t => tile.contains(t.e) && t.text === text)) faults.push({ at: 'portrait', text, what: 'missing caption' });
      }
      const selected = tiles.filter(t => t.getAttribute('aria-pressed') === 'true');
      const text = selected[0]?.getAttribute('aria-label');
      if (selected.length !== 1 || !visible.some(t => t.e.matches('.racer-card h2') && t.text === text) || !plain.includes('Choose ' + text))
        faults.push({ at: 'picker', text, what: 'selection, heading, and confirmation disagree' });
      continue;
    }
    const [ask, n] = [].concat(w), whole = ask[0] === '=', text = ask.slice(+whole).replace(/\s+/g, ' ').trim(), found = plain.filter(t => whole ? t === text : t.includes(text)).length;
    if (found < (n || 1)) faults.push({ at: 'the screen', text, what: 'does not show', few: `${found} of ${n || 1}` });
  }
  // a name in a field: all of it, without moving the cursor
  for (const e of ui.querySelectorAll('input[type=text]')) {
    if (!e.getClientRects().length) continue;
    const cs = getComputedStyle(e), g = document.createElement('canvas').getContext('2d'), text = e.value || e.placeholder; g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const over = g.measureText(text).width - (e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    if (over > 0.5) faults.push({ at: where(e), text, what: `${Math.ceil(over)} px wider than its field` });
  }
  // Safari cuts the outline off moving text that does not say how far it reaches: the list in styles/main.css
  const room = e => getComputedStyle(e).boxShadow !== 'none', inked = e => { const c = getComputedStyle(e); return parseFloat(c.webkitTextStrokeWidth) > 0 && !/, 0\)$/.test(c.webkitTextStrokeColor); };
  for (const e of ui.querySelectorAll('*')) {
    if (e.closest('svg') || !inked(e) || !e.getClientRects().length || ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue;
    let a = e; while (!room(a) && a.parentElement && inked(a.parentElement)) a = a.parentElement;
    if (!room(a)) faults.push({ at: where(e), text: e.textContent.trim().slice(0, 60), what: 'is outlined, and missing from the list in main.css that keeps Safari from cutting outlines' });
    for (a = e; a && a !== ui; a = a.parentElement) if (getComputedStyle(a).filter !== 'none') { if (!room(a)) faults.push({ at: where(a), text: e.textContent.trim().slice(0, 60), what: 'has a filter, and needs a clear ring like the logo has, or Safari cuts the outlines inside it' }); break; }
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
    const ctx = await browser.newContext({ viewport: { width: sizes[0].w, height: sizes[0].h }, ...(place.touch ? { isMobile: true, hasTouch: true } : {}), timezoneId: 'Europe/Berlin', serviceWorkers: 'block' });
    await ctx.addInitScript(init); if (place.shell) await ctx.addInitScript(fakeShell, place.shell);
    await ctx.addInitScript(() => { try { sessionStorage.setItem('bk-sheet-seen', '1'); } catch { /* no storage */ } });
    const page = await ctx.newPage(); page.on('pageerror', e => { bad++; console.log(`FAIL ${place.name}: page error: ${e.message}`); });
    await page.goto(`http://${LOCAL}/?q=low&lang=${encodeURIComponent(lang)}${place.name === 'touch' ? '&install=ios' : ''}`, { waitUntil: 'load' });   // a phone's browser, which offers the app
    await page.waitForFunction(() => ['title', 'main'].includes(window.BK?.app?.menus?.screen?.spec.name) && !document.getElementById('boot'), null, { timeout: 120000 });
    const loaded = await page.locator('html').getAttribute('lang');
    if (loaded !== lang) throw Error('Expected ' + lang + ' but loaded ' + loaded);
    const known = await page.evaluate(fillWithLongest, lang !== 'en');
    const list = known.screens.filter(n => (only ? only.some(o => n === o || (o.endsWith('*') && n.startsWith(o.slice(0, -1)))) : true)
      && !(place.name !== 'touch' && /^(install|gasPedal|steering)/.test(n)) && !(n === 'quit' && !place.shell?.caps.includes('quit')) && !(place.name === 'tv' && /flick|keyboard|players-4/.test(n)));
    for (const { w, h, safe } of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForFunction(([w, h]) => innerWidth === w && BK.gfx.width === w && BK.gfx.height === h, [w, h], { timeout: 20000 });   // the turn has reached the game before a screen opens
      await page.evaluate(s => { for (const [k, v] of Object.entries({ t: s[0], r: s[1], b: s[2], l: s[3] })) for (const p of ['--safe-', '--inset-']) document.documentElement.style.setProperty(p + k, v + 'px'); }, safe || [0, 0, 0, 0]);
      for (const name of list) {
        const faults = await page.evaluate(async ([name, code, localized]) => {
          await window.__screens[name]();
          for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r));
          await document.fonts.ready;
          return (0, eval)('(' + code + ')')(localized ? [] : window.__wants(name), localized);
        }, [name, String(measure), lang !== 'en']);
        looked++;
        const tag = `${place.name === 'touch' || place.name === 'computer' ? '' : place.name + ' '}${w}x${h}`;
        for (const f of faults) {   // one line for each place and kind of fault, with the texts and sizes that show it
          const px = +(f.what.match(/^(\d+) px/)?.[1] || 0), k = `${name} | ${f.at} | ${f.what.replace(/^\d+ px /, '').replace(/ ?".*?"/g, '')}`;
          if (!found.has(k)) found.set(k, { texts: new Set(), at: new Map() });
          const x = found.get(k); x.texts.add(f.few ? `${f.text} (${f.few})` : f.text); x.at.set(tag, Math.max(px, x.at.get(tag) || 0));
        }
        if (opt.shots || faults.length) await page.screenshot({ path: join(outdir, `${name}-${tag.replace(/ /g, '-')}.jpg`), type: 'jpeg', quality: 80 });
      }
    }
    if (place.name === 'computer' && (!only || list.includes('race-friend'))) {
      const drawn = (await page.evaluate(() => window.__canvases())).filter(r => r.squash < 0.995 || r.off > 0 || r.offY > 0);
      for (const where of new Set(drawn.map(r => r.where))) {
        const list = drawn.filter(r => r.where === where).sort((a, b) => a.squash - b.squash || b.off + b.offY - a.off - a.offY), r = list[0]; bad++;
        console.log(`FAIL ${where}: ${new Set(list.map(r => r.text)).size} texts, the worst "${r.text}" ${r.squash < 0.995 ? `squeezed to ${Math.round(r.squash * 100)}%` : `${Math.max(r.off, r.offY)} px off its picture`}, ${r.cw}x${r.ch}, ${r.font.slice(0, 30)}`);
      }
    }
    await ctx.close();
  }
  for (const [k, { texts, at }] of [...found].sort((a, b) => a[0].localeCompare(b[0]))) console.log(`FAIL ${k}: ${[...texts].slice(0, 3).map(t => `"${t}"`).join(', ')}${texts.size > 3 ? `, and ${texts.size - 3} more` : ''}\n       ${[...at].map(([tag, px]) => tag + (px ? ` (${px} px)` : '')).join(', ')}`);
  console.log(`screens: ${looked} looked at, ${found.size + bad} faults`);
  return found.size + bad;
}
