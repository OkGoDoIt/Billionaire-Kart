#!/usr/bin/env node
/* A player with only a controller can read every list: Records, How to play, a race's results, a cup's final
   standings, and the Rich List. A fake gamepad presses the D-pad down until the last row of each list is in view,
   then up until the first row is back, at phone (both ways up), tablet, and desktop sizes. The Rich List's rows come
   from a stand-in /api/leaderboard, so no server is needed. Presses go by frames drawn, not by the clock, so a machine
   without a GPU counts the same presses (BK_SOFTWARE_GL=1 tries that here).
   Usage: node tools/pad-scroll-check.mjs [--root <game folder>] [--shots <dir>]      exits 1 on any failure */
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';

await takeSlot('pad-scroll-check');   // two heavy jobs at a time on this machine: see slot.mjs

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) { const k = args[i].slice(2); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
const ROOT = resolve(opt.root || join(dirname(fileURLToPath(import.meta.url)), '..'));
if (opt.shots) await mkdir(opt.shots, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  try {
    let p = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (p.endsWith('/') || p === ROOT) p = join(p, 'index.html');
    const data = await readFile(p);
    res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

// phones and tablets as Safari: in a browser, How to play also carries the Home Screen steps, its longest form
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
// one landscape phone: 667x375 read the same as 844x390 in every list, so the suite stays quick
const SIZES = [
  { name: 'phone', viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, userAgent: IPHONE },
  { name: 'phone-upright', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: IPHONE },
  { name: 'tablet', viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true, userAgent: IPAD },
  { name: 'desktop', viewport: { width: 1280, height: 720 } },
];
const BOARD = { rows: Array.from({ length: 50 }, (_, i) => ({ rank: i + 1, handle: { title: i % 7, n: 1000 + i }, valuation: 5e9 - i * 7e7, me: false })), me: null };

// open each list; first and last are the rows that must come into view
const LISTS = [
  { name: 'records', open: "BK.app.menus.open('records')", first: '.records tbody tr:first-child', last: '.records tbody tr:last-child' },
  { name: 'howto', open: "BK.app.menus.open('howto')", first: '.howto .panel h3', last: '.screen-howto .foot' },
  { name: 'howtoPad', open: "BK.app.input.lastDevice = 'pad0'; BK.app.menus.open('howto')", first: '.howto .panel h3', last: '.screen-howto .foot' },
  { name: 'results', open: `(() => { const { RACERS, TRACKS } = window.__content;
      const results = RACERS.slice(0, 8).map((racer, i) => ({ racer, rank: i + 1, time: 95 + i * 1.7, bestLap: 30.5 + i / 3, isPlayer: i === 2, playerIndex: i === 2 ? 0 : -1, estimated: false, kart: { lapTimes: [31, 32, 32] }, stats: { drifts: 9, boosts: 4, topSpeed: 30, coins: 7, overtakes: 3 } }));
      BK.app.menus.open('results', { results, gp: null, track: TRACKS[0], records: null, best: 3 }); })()`, first: '.res-table .res-row:first-child', last: '.panel.results .foot' },
  { name: 'gpResults4', open: `(() => { const { RACERS, TRACKS } = window.__content, racers = RACERS.slice(0, 8);
      const results = racers.map((racer, i) => ({ racer, rank: i + 1, time: 95 + i * 1.7, bestLap: 30.5 + i / 3, points: 15 - i, isPlayer: i % 2 === 0, playerIndex: i % 2 === 0 ? i / 2 : -1, estimated: false, kart: { lapTimes: [31, 32, 32] }, stats: { hitsGiven: 2, hitsTaken: 1, drifts: 9, boosts: 4, topSpeed: 30, coins: 7, overtakes: 3 } }));
      const totals = Object.fromEntries(racers.map((r, i) => [r.id, 40 - i * 4]));
      BK.app.menus.open('results', { results, gp: { totals, index: 1, count: 4, last: false }, track: TRACKS[0], records: { newBestRace: true, newBestLap: true, players: 4, raceBy: 0, lapBy: 2 }, best: null }); })()`, first: '.panel.results h1', last: '.panel.results .foot' },
  { name: 'cupResults', open: `(() => { const { RACERS, CUPS } = window.__content;
      const standings = RACERS.slice(0, 8).map((racer, i) => ({ racer, points: 60 - i * 6, isPlayer: i === 1 }));
      BK.app.menus.open('cupResults', { cup: CUPS[0], standings, playerRanks: [2], stars: 0 }); })()`, first: '.res-table .res-row:first-child', last: '.panel.cupres .foot' },
  { name: 'richList', open: "(async () => { const A = BK.app; if (!A.online) A.online = new (await import('/src/ui/online.js')).Online(A); await A.online.css; A.menus.open('onlineBoard'); })()", first: '.ol-board .res-row:first-child', last: '.ol-board .res-row:last-child' },
];

const fails = [], log = [];
const browser = await launchBrowser({ draw: false });
for (const size of SIZES) {
  const { name: sizeName, ...ctxOpts } = size;
  const ctx = await browser.newContext({ ...ctxOpts, serviceWorkers: 'block' });
  await ctx.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons };
    window.__pad = pad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
  });
  // the game asks only addresses it knows a race server at: this one counts for the Rich List's stand-in
  await ctx.route('**/src/core/server.js', async r => r.fulfill({ status: 200, contentType: 'text/javascript', body: (await readFile(join(ROOT, 'src/core/server.js'), 'utf8')).replace(/DEV = \/.*?\$\//, 'DEV = /./') }));
  await ctx.route('**/api/leaderboard*', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BOARD) }));
  await ctx.route('**/api/me*', r => r.fulfill({ status: 404, body: '' }));
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '?intro=0', { waitUntil: 'load' });
  await page.waitForFunction(() => window.BK?.app?.menus?.screen?.spec.name === 'title' && !document.getElementById('boot'), null, { timeout: 120000 });
  if (await page.$('.install-overlay')) { await page.click('.install-play'); await page.waitForTimeout(300); }
  await page.evaluate(async () => {
    const [{ RACERS }, { TRACKS }, { CUPS }] = await Promise.all(['racers', 'tracks', 'cups'].map(n => import(`/src/content/${n}.js`)));
    window.__content = { RACERS, TRACKS, CUPS };
  });
  // the D-pad, as a player's thumb would do it: held for 70 ms, or until the game has drawn a frame with it down (the
  // game reads the controller once a frame); then let go until the game has seen that too and the smooth scroll has
  // stopped (nothing on the screen moved for three frames)
  const press = button => page.evaluate(async b => {
    const p = window.__pad, frame = () => new Promise(r => requestAnimationFrame(r)), wait = ms => new Promise(r => setTimeout(r, ms));
    const at = () => [...document.querySelectorAll('.menu-screen, .menu-screen *')].reduce((n, e) => n + e.scrollTop, 0);
    const set = down => { p.buttons[b] = { pressed: down, value: +down, touched: down }; p.timestamp++; };
    set(true); await Promise.all([frame(), wait(70)]);
    set(false); await Promise.all([frame(), wait(260)]);
    for (let was = at(), still = 0, n = 0; still < 3 && n < 200; n++) { await frame(); const now = at(); still = now === was ? still + 1 : 0; was = now; }
  }, button);
  // fully in view: inside the window and inside every box that clips it
  const inView = sel => page.evaluate(s => {
    const e = document.querySelector(s); if (!e) return null;
    const r = e.getBoundingClientRect();
    if (r.top < -1 || r.bottom > innerHeight + 1) return false;
    for (let a = e.parentElement; a; a = a.parentElement) {
      if (!/auto|scroll|hidden/.test(getComputedStyle(a).overflowY)) continue;
      const q = a.getBoundingClientRect(); if (r.top < q.top - 1 || r.bottom > q.bottom + 1) return false;
    }
    return true;
  }, sel);
  for (const L of LISTS) {
    const label = `${sizeName} ${L.name}`;
    try {
      await page.evaluate(`BK.app.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['zuck'], cc: 100, level: 'normal' }; BK.app.menus.reset('main'); ${L.open}`);
      await page.waitForSelector(L.last, { state: 'attached', timeout: 60000 });
      await page.waitForTimeout(900);
      // start from the top of the screen, as a player who just opened it and pressed up to the first thing
      for (let i = 0; i < 12 && !(await inView(L.first)); i++) await press(12);
      if (!(await inView(L.first))) {
        if (opt.shots) await page.screenshot({ path: join(opt.shots, `${sizeName}-${L.name}-start.png`) });
        fails.push(`${label}: the first row is not in view at the start ${JSON.stringify(await page.evaluate(s => { const e = document.querySelector(s); const r = e.getBoundingClientRect(); return [r.top, r.bottom, innerHeight, getComputedStyle(e).transform, getComputedStyle(e).opacity]; }, L.first))}`); continue; }
      let downs = 0;
      while (!(await inView(L.last)) && downs < 40) { await press(13); downs++; }
      if (opt.shots) await page.screenshot({ path: join(opt.shots, `${sizeName}-${L.name}-end.png`) });
      if (!(await inView(L.last))) { fails.push(`${label}: the last row never came into view (${downs} presses down)`); continue; }
      let ups = 0;
      while (!(await inView(L.first)) && ups < 40) { await press(12); ups++; }
      if (!(await inView(L.first))) { fails.push(`${label}: the first row never came back (${ups} presses up)`); continue; }
      log.push(`${label}: last row in view after ${downs} down, first row back after ${ups} up`);
    } catch (e) { fails.push(`${label}: ${e.message.split('\n')[0]}`); }
  }
  // A short landscape roster mixes editable and read-only cards. The
  // controller must reach every driver without clicking a scroll control.
  if (sizeName === 'phone') {
    // A touch start may have entered fullscreen. Chromium rejects a simulated rotation
    // while that window is fullscreen, even though a real phone can rotate.
    await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
    await page.setViewportSize({ width:568, height:320 });
    await page.waitForFunction(() => BK.gfx.width === 568 && BK.gfx.height === 320);
    await page.evaluate(() => {
      const A = BK.app, O = A.online;
      A.flow = { mode:'vs', privatePlay:true, players:1, devices:['pad0'], racers:['zuck'] };
      O.me = { id:1 };
      O.localDevices.set('p1','pad0');
      const members = window.__content.RACERS.slice(0,8).map((r, i) => {
        const id = i + 1, screen = i < 3 ? 1 : i < 7 ? 4 : 8;
        O.names.set(id, {name:'Driver ' + id});
        return {id, screen, racer:r.id, connected:true, kind:id===1?'Mac':id===4?'TV':'phone',
          label:id===1?'Blue Mac':id===4?'Gold TV':null};
      });
      O.room = {unified:true, code:'RQST', phase:'lobby', rules:{mode:'single'}, members};
      A.menus.open('privateRoom');
      O.near.knock({ id:'friend', label:'Jordan' });
    });
    await page.waitForTimeout(850);
    const list = page.locator('.pr-roster');
    const atTop = () => list.evaluate(e => e.scrollTop <= 1);
    const atBottom = () => list.evaluate(e => e.scrollHeight - e.clientHeight - e.scrollTop <= 1);
    if (opt.shots) await page.screenshot({path:join(opt.shots,'players-start.png')});
    for (let i=0; i<6 && !(await atBottom()); i++) await press(13);
    if (!await atBottom()) fails.push('Players: D-pad down never reached the last racer');
    if (opt.shots) await page.screenshot({path:join(opt.shots,'players-end.png')});
    for (let i=0; i<6 && !(await atTop()); i++) await press(12);
    if (!await atTop()) fails.push('Players: D-pad up never returned to the first racer');
    await page.keyboard.press('ArrowDown'); await page.waitForTimeout(450);
    if (!await atBottom() && await atTop()) fails.push('Players: keyboard did not scroll the roster');
    await page.keyboard.press('ArrowUp'); await page.waitForTimeout(450);
    if (!await atTop()) fails.push('Players: keyboard did not scroll back up');
    await list.hover(); await page.mouse.wheel(0,500); await page.waitForTimeout(450);
    if (!await atBottom()) fails.push('Players: wheel never reached the last racer');
    log.push('Players: D-pad, keyboard, and scroll wheel exercised');

    // With the request resolved and three people driving independently,
    // spare height should not let the larger type split a word in half.
    await page.evaluate(() => {
      const A = BK.app, O = A.online;
      O.near.knock({ id:'friend', status:'accepted' });
      O.room.members = O.room.members.slice(0,3).map(m => ({ ...m, screen:m.id, kind:'phone' }));
      ['Corporate Billionaire #9999', 'Self-Made Billionaire #9999', 'Leveraged Billionaire #9999']
        .forEach((name,i) => O.names.set(i+1,{name}));
      A.menus.open('privateRoom', {guest:true}, {replace:true});
    });
    await page.waitForTimeout(500);
    if (opt.shots) await page.screenshot({path:join(opt.shots,'players-preset.png')});
    const whole = await list.evaluate(el => {
      const names = [...el.querySelectorAll('.pr-pane strong')];
      return names.length === 3 && el.scrollHeight <= el.clientHeight + 1 && names.every(e => {
        const r = document.createRange();
        r.selectNodeContents(e.firstChild);
        for (const word of e.textContent.matchAll(/[a-z]+/gi)) {
          r.setStart(e.firstChild, word.index);
          r.setEnd(e.firstChild, word.index + word[0].length);
          if (r.getClientRects().length > 1) return false;
        }
        return true;
      });
    });
    if (!whole) fails.push('Players: long preset names break inside a word or require scrolling');

    // Every distribution of up to eight drivers, changing which group is
    // using this screen. Remote group order doesn't change the seat counts.
    const layouts = await page.evaluate(() => {
      const A = BK.app, O = A.online;
      const groups = (n, max = 4) => n === 0 ? [[]] : Array.from({length:Math.min(n,max)}, (_,i) =>
        groups(n-i-1,i+1).map(rest => [i+1,...rest])).flat();
      const kinds = ['phone','iPad','Mac','TV','tablet','phone','PC','TV'];
      const colors = ['Blue','Green','Gold','Red','Purple','Pink','Silver','Orange'];
      const errors = [];
      let count = 0;
      for (let n = 1; n <= 8; n++) for (const seats of groups(n)) for (const here of new Set(seats)) {
        const sizes = seats.slice();
        sizes.splice(sizes.indexOf(here),1);
        sizes.unshift(here);
        const members = [];
        for (const [i,size] of sizes.entries()) {
          const screen = members.length + 1, kind = kinds[i];
          for (let j=0; j<size; j++) {
            const id = members.length + 1;
            O.names.set(id, {name:'Driver ' + id});
            members.push({id, screen, kind:j ? 'phone' : kind, racer:window.__content.RACERS[id-1].id,
              connected:true, label:colors[i] + ' ' + kind});
          }
        }
        O.room.members = members;
        A.menus.screen.onRoom(O.room);
        const roster = document.querySelector('.pr-roster');
        const cards = [...roster.querySelectorAll('.pr-pane')];
        const labels = roster.querySelectorAll('.pr-label.named');
        const withIndividuals = sizes.some(n => n > 1) && sizes.slice(1).includes(1);
        if (!!roster.querySelector('.pr-others') !== withIndividuals) errors.push('group ' + sizes.join('+'));
        if (cards.length !== n || new Set(cards.map(c => c.dataset.id)).size !== n ||
            labels.length !== sizes.filter(s => s > 1).length ||
            roster.scrollWidth > roster.clientWidth + 1 || cards.some(c => c.scrollWidth > c.clientWidth + 1))
          errors.push(sizes.join('+'));
        count++;
      }
      return { count, errors };
    });
    if (layouts.errors.length) fails.push('Players: missing or overflowing seats in ' + layouts.errors.join(', '));
    log.push('Players: checked ' + layouts.count + ' screen arrangements');
  }
  if (errors.length) fails.push(`${sizeName}: page errors: ${[...new Set(errors)].join(' | ')}`);
  await ctx.close();
}
await browser.close(); server.close();
console.log(log.join('\n'));
if (fails.length) console.log('FAILED:\n' + fails.join('\n'));
else console.log('pad-scroll-check: ok');
process.exit(fails.length ? 1 : 0);
