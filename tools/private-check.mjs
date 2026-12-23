#!/usr/bin/env node
/* A private Quick Race with a shared keyboard, a gamepad, a phone on their screen, an
   independent tablet, and a spectator. Each has its own page, storage, and connection.
   Usage: node tools/private-check.mjs [--port 5217] [--out dir] */
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import { takeSlot } from './slot.mjs';

await takeSlot('private play');
const arg = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const site = fileURLToPath(new URL('../', import.meta.url)), project = join(site, 'server/src/BillionaireKart.Server');
const out = resolve(arg('--out', join(tmpdir(), 'bk-private-check'))), port = Number(arg('--port', 5217));
const url = 'http://localhost:' + port, db = 'billionaire_kart_private_check_' + process.pid;
const errors = [], pages = new Map();
let browser, server;
mkdirSync(out, { recursive: true });

async function start() {
  const up = () => fetch(url + '/healthz').then(r => r.ok, () => false);
  assert(!await up(), 'another server is using port ' + port);
  execFileSync('dotnet', ['build', project, '-v', 'q', '-nologo'], { stdio: 'inherit' });
  execFileSync('createdb', [db]);
  process.on('exit', () => {
    server?.kill('SIGKILL');
    execFileSync('dropdb', ['--if-exists', '--force', db]);
  });
  const log = openSync(join(out, 'server.log'), 'w');
  server = spawn('dotnet', [join(project, 'bin/Debug/net10.0/BillionaireKart.Server.dll'), '--urls', url], {
    cwd: project, stdio: ['ignore', log, log], env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development',
      ConnectionStrings__Kart: 'Host=localhost;Database=' + db, Kart__StaticRoot: site, Kart__KeyDirectory: join(out, 'keys') },
  });
  server.unref();
  for (let n = 0; !await up(); n++) {
    assert(n < 180 && server.exitCode == null, 'the server did not start, see ' + join(out, 'server.log'));
    await new Promise(r => setTimeout(r, 250));
  }
  browser = await launchBrowser();
}

async function device(name, width, height, touch = false, link = '', interrupt = []) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, serviceWorkers: 'block' });
  await ctx.addInitScript(() => {
    window.pads = [];
    Object.defineProperty(navigator, 'getGamepads', { value: () => window.pads });
  });
  // Drop the connection right as a message leaves, before the server
  // can process it. The same invitation should finish after reconnecting.
  if (interrupt.length) await ctx.addInitScript(types => {
    const send = WebSocket.prototype.send;
    window.dropped = [];
    WebSocket.prototype.send = function (message) {
      if (types.length && typeof message === 'string' && JSON.parse(message).t === types[0]) {
        window.dropped.push(types.shift());
        this.close();
        return;
      }
      return send.call(this, message);
    };
  }, interrupt);
  const p = await ctx.newPage();
  pages.set(name, p);
  p.setDefaultTimeout(20000);
  p.on('pageerror', e => errors.push(name + ' ' + e.stack));
  p.on('console', m => { if (m.type() === 'error') errors.push(name + ' ' + m.location().url + ' ' + m.text()); });
  p.on('websocket', ws => ws.on('framereceived', ({ payload }) => {
    if (typeof payload === 'string' && payload.includes('"t":"err"')) errors.push(name + ' ' + payload);
  }));
  await p.goto(link || url + '/play');
  // A phone that scanned a screen's own code is in the room without a tap (src/main.js). Everybody else starts at the title.
  const scanned = !!link && touch && Math.min(width, height) < 600 && new URL(link).searchParams.has('screen');
  await p.waitForFunction(scanned => !document.getElementById('boot') && (scanned ? !!window.BK?.app?.online?.room : window.BK?.app?.menus?.screen?.spec.name === 'title'), scanned, { timeout: 60000 });
  if (scanned) return p;
  if (touch) await p.touchscreen.tap(width / 2, height / 2);
  else await p.keyboard.press('Enter');
  if (!link) await p.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main' && BK.app.onlineState === 'ok');
  return p;
}
async function screenshot(p, name) {
  if (!name.endsWith('failed')) await p.waitForFunction(() => !BK.app.wipe.active && !BK.app.staging);
  return p.screenshot({ path: join(out, name + '.png'), animations: 'disabled' });
}
const button = (p, name) => p.getByRole('button', { name });
const kartCount = (p, n) => p.waitForFunction(n => BK.app.online?.room?.members.filter(m => !m.displayOnly).length === n, n);
const pad = (p, pressed) => p.evaluate(pressed => {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: !i && pressed, value: Number(!i && pressed) }));
  window.pads = [{ index: 0, id: 'Xbox Wireless Controller', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons }];
}, pressed);

// Give the in-game reader pixels from the rendered invitation. This also catches
// codes whose text is correct but whose size or contrast makes the QR unreadable.
async function scan(p) {
  await p.waitForFunction(() => !BK.app.wipe.active && !BK.app.staging);
  await p.locator('.pr-invite .ol-qr').click();
  const png = await p.locator('.ol-qr-big svg').screenshot({ path: join(out, 'qr.png'), animations: 'disabled' });
  await p.locator('.ol-qr-big').click();
  const link = await p.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    const width = canvas.width = image.width, height = canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const reader = new Worker('/src/ui/qr-worker.js');
    const result = new Promise((resolve, reject) => {
      reader.onmessage = e => resolve(e.data);
      reader.onerror = reject;
    });
    reader.postMessage({ width, height, data: ctx.getImageData(0, 0, width, height).data });
    try { return await result; } finally { reader.terminate(); }
  }, 'data:image/png;base64,' + png.toString('base64'));
  assert(link && new URL(link).origin === url, 'expected a readable invitation for our server');
  return link;
}

// Reassign the current kart immediately. A second driver waits for a new grid.
async function localLineup() {
  const p = await device('keyboard', 1280, 720);
  await p.evaluate(() => {
    const A = BK.app;
    A.flow = { mode:'vs', players:1, racers:['elon'], devices:['any'], cc:100, level:'easy' };
    A.startSingle('silicon-valley');
  });
  await p.waitForFunction(() => !BK.app.attract && !BK.app.wipe.active && BK.session?.race);
  await p.evaluate(() => { BK.session.skipIntro(); BK.app.pause(); });
  await button(p, /^Add players$/i).click();
  await p.waitForFunction(() => BK.app.online?.room?.solo);
  await p.locator('.pr-pane').first().click();
  await p.locator('[data-command=changeControls]').click();
  await p.locator('.pr-inputs button[data-device=kb2]').click();
  assert(await p.evaluate(() => BK.app.input.assign[0] === 'kb2' && BK.session.paused));
  await p.keyboard.press('Escape');
  await p.locator('.pr-open').click();
  await p.locator('.pr-options button').first().click();
  await kartCount(p, 2);
  await button(p, /^Continue$/i).click();
  assert(await p.evaluate(() => BK.session.race.players.length === 1 && BK.session.paused));
  await button(p, /Restart with everyone/i).click();
  await p.waitForFunction(() => BK.session?.race.players.length === 2 && !BK.app.wipe.active);
  assert(await p.evaluate(() => !BK.session.net && BK.app.input.assign.join() === 'kb2,kb1'));
  await p.context().close();
  pages.clear();
  console.log('PASS  controls switch immediately and two keyboards restart on a local clock');
}

// The room code is an invitation. Confirming a race alone must go through the
// ordinary local start, including the controls, the clock, and the finish.
async function soloAfterInvite() {
  const intro = p => p.waitForFunction(() => !BK.app.attract && !BK.app.staging && !BK.app.wipe.active &&
    BK.app.session?.phase === 'intro' && !BK.app.menus.visible);
  const local = async p => {
    await intro(p);
    assert(await p.evaluate(() => {
      const { online, session: s, input, flow } = BK.app;
      return online.room.solo?.owner === online.you && !online.room.race && !s.net &&
        input.assign[0] === 'any' && s.race.karts.length === 8 && s.race.players.length === 1 &&
        s.race.players[0].racer.id === flow.racers[0] && s.config.cc === flow.cc && s.config.level === flow.level;
    }), 'solo race keeps the setup and only a waiting room');
  };
  const invite = async p => {
    await p.locator('.players-button').tap();
    await p.waitForFunction(() => BK.app.online?.room?.code);
    await p.locator('.pr-foot .go').tap();
  };
  const phone = await device('solo', 844, 390, true);
  let frames = 0, updates = 0;
  phone.on('websocket', ws => ws.on('framesent', ({ payload }) => {
    if (typeof payload === 'string' && JSON.parse(payload).t === 'soloStatus') updates++;
    if (typeof payload !== 'string' || ['loaded','ev','finish'].includes(JSON.parse(payload).t)) frames++;
  }));
  await button(phone.locator('.main-nav'), /Quick Race/i).tap();
  await phone.locator('.racer-tile').nth(2).tap();
  await invite(phone);
  await phone.locator('.r-go').tap();
  await phone.locator('[data-cc="100"]').tap();
  await phone.locator('[data-lv="hard"]').tap();
  await button(phone, /Choose a track/i).tap();
  await phone.locator('.card.track').first().tap();
  await local(phone);
  assert.deepEqual(await phone.evaluate(() => [BK.session.config.cc, BK.session.config.level]), [100, 'hard']);
  await phone.touchscreen.tap(403, 184);
  assert.equal(await phone.evaluate(() => BK.session.view.intro.done), false);
  await phone.touchscreen.tap(403, 184);
  await phone.waitForFunction(() => BK.session.phase === 'countdown', null, { timeout: 1200 });
  await screenshot(phone, 'solo-skipped');
  await phone.locator('.tc-pause').tap();
  await phone.waitForFunction(() => BK.app.menus.screen?.spec.name === 'pause' && BK.session.paused);
  await screenshot(phone, 'solo-paused');
  await button(phone, /Restart race/i).tap();
  await local(phone);
  await phone.evaluate(async () => {
    const { AIDriver } = await import('/src/race/ai.js'), { makeRng } = await import('/src/core/util.js');
    const s = BK.session;
    s.skipIntro();
    s.race.laps = 1;
    s.autopilots = s.race.players.map(k => new AIDriver(k, 'hard', makeRng(5)));
  });
  const code = await phone.evaluate(() => BK.app.online.room.code);
  await phone.waitForFunction(() => BK.session.race.time > 0);
  assert.equal(updates, 0, 'no progress traffic without a guest');
  const friend = await device('late-friend', 1280, 720, false, url + '/r/' + code);
  await friend.waitForFunction(() => BK.app.online?.room?.solo && BK.app.menus.screen?.spec.name === 'privateRoom');
  await phone.waitForFunction(() => document.querySelector('.hud-feed-row[data-who]'));
  assert(await phone.evaluate(() => !BK.session.net && BK.session.race.players.length === 1 && BK.session.race.time > 0));
  await screenshot(phone, 'solo-arrival');
  await friend.waitForFunction(() => BK.app.online.room.solo?.lap === 1);
  await screenshot(friend, 'waiting');
  await phone.waitForFunction(() => BK.app.menus.screen?.spec.name === 'results', null, { timeout: 130000 });
  assert.equal(frames, 0, 'local race sends no snapshots, item events or finish times');
  await friend.waitForFunction(() => !BK.app.online.room.solo && BK.app.menus.screen?.spec.name === 'privateRoom');
  await screenshot(friend, 'waiting-done');
  await screenshot(phone, 'solo-with-friend');
  await friend.keyboard.press('Escape');
  await kartCount(phone, 1);
  await friend.context().close();
  pages.delete('late-friend');
  assert.equal(await phone.evaluate(() => BK.app.save.data.stats.races), 1);
  await screenshot(phone, 'solo-finish');
  await invite(phone);
  assert.equal(await phone.evaluate(() => BK.app.online.room.code), code);
  await button(phone, /Replay track/i).tap();
  await local(phone);
  assert.equal(await phone.evaluate(() => BK.session.config.trackId), 'silicon-valley');
  console.log('PASS  unused invitation, double-tap, pause, restart, saved finish and replay');

  // Two more friends follow the same link. The first one stays in the picker
  // through a pause and the second arrival. Neither should take over the race.
  await phone.evaluate(() => BK.session.skipIntro());
  await phone.waitForFunction(() => BK.session.race.time > 0);
  const first = await device('first', 390, 844, true, url + '/r/' + code);
  await first.waitForFunction(() => BK.app.online?.room?.solo?.lap === 1);
  await button(first, /^Change racer$/i).tap();
  await phone.locator('.tc-pause').tap();
  const second = await device('second', 1024, 768, true, url + '/r/' + code);
  for (const p of [first, second]) await p.waitForFunction(() => BK.app.online?.room?.solo?.paused && BK.app.online.room.members.length === 3);
  await screenshot(second, 'waiting-paused');
  // A brief loss of the host's connection can't start another race or
  // close the picker on a waiting guest.
  await phone.evaluate(() => { window.localRace = BK.session; BK.app.online.conn.t.close(); });
  await first.waitForFunction(() => !BK.app.online.room.members.find(m => m.id === BK.app.online.room.solo.owner).connected);
  await first.waitForFunction(() => BK.app.online.room.members.find(m => m.id === BK.app.online.room.solo.owner).connected);
  assert(await phone.evaluate(() => BK.session === window.localRace && BK.session.paused && BK.app.online.solo));
  await button(second, /^Change racer$/i).tap();
  for (const p of [first, second]) {
    const previous = await p.evaluate(() => BK.app.online.mine().racer);
    await p.locator('.racer-tile:not(.sel):enabled').last().tap();
    await p.locator('.r-go').tap();
    await p.waitForFunction(id => BK.app.online.mine().racer !== id && BK.app.menus.screen?.spec.name === 'privateRoom', previous);
  }
  const racers = await phone.evaluate(() => BK.app.online.room.members.map(m => m.racer));
  assert.equal(new Set(racers).size, 3);
  await button(phone, /^Resume$/i).tap();
  await first.waitForFunction(() => BK.app.online.room.solo?.paused === false);
  await screenshot(first, 'waiting-phone');
  await phone.locator('.tc-pause').tap();
  await screenshot(phone, 'pause-friends');
  await button(phone, /^Players$/i).tap();
  await screenshot(phone, 'paused-players');
  await button(phone, /^Continue$/i).tap();
  await screenshot(phone, 'restart-together');
  assert.equal(frames, 0);
  await button(phone, /Restart with everyone/i).tap();
  for (const p of [phone, first, second]) {
    await p.waitForFunction(() => BK.session?.net && BK.session.race.time > 0, null, { timeout:60000 });
    assert.equal(await p.evaluate(() => BK.session.race.players[0].racer.id === BK.app.online.mine().racer), true);
  }
  assert.deepEqual(await phone.evaluate(() => BK.app.online.room.members.map(m => m.racer)), racers);
  assert.equal(await phone.evaluate(() => BK.app.save.data.stats.races), 1, 'restarting records no false finish');
  await screenshot(first, 'friends-racing');
  await phone.evaluate(() => BK.app.pause());
  assert.equal(await button(phone, /^(Add players|Players)$/i).count(), 0);
  await screenshot(phone, 'online-menu');
  for (const p of [phone, first, second]) await p.context().close();
  pages.clear();
  console.log('PASS  multiple guests pick racers, see progress, and join from pause');

  const tablet = await device('cup', 1024, 768, true);
  await button(tablet.locator('.main-nav'), /Grand Prix/i).tap();
  await tablet.locator('.card.cup').first().tap();
  await tablet.locator('.r-go').tap();

  await button(tablet, /Start cup/i).tap();
  await intro(tablet);
  await tablet.evaluate(() => { BK.session.skipIntro(); BK.app.pause(); });
  await screenshot(tablet, 'cup-pause');
  await button(tablet, /^Add players$/i).tap();
  await tablet.waitForFunction(() => BK.app.online?.room?.solo?.scores);
  assert(await tablet.evaluate(() => BK.app.gp.index === 0 && BK.app.gp.cup === BK.app.flow.cup && BK.app.shortcuts().cup.race === 1));
  await screenshot(tablet, 'solo-cup');
  const guest = await device('cup-friend', 390, 844, true, url + '/r/' + await tablet.evaluate(() => BK.app.online.room.code));
  await kartCount(tablet, 2);
  await screenshot(tablet, 'cup-invite');
  await button(tablet, /^Continue$/i).tap();
  await button(tablet, /Join next race/i).tap();
  assert(await tablet.evaluate(() => !BK.session.paused && !BK.session.net && BK.session.race.players.length === 1));
  await tablet.evaluate(() => {
    const s = BK.session;
    s.skipIntro(); s.race.laps = 1; s.autopilots = s._standIns();
  });
  await tablet.waitForFunction(() => BK.app.menus.screen?.spec.name === 'results', null, { timeout: 130000 });
  await screenshot(tablet, 'cup-together');
  const standings = await tablet.evaluate(() => BK.app.gp.totals);
  await guest.waitForFunction(() => Object.values(BK.app.online.room.solo.scores).some(n => n > 0));
  await button(guest, /^Change racer$/i).tap();
  await screenshot(guest, 'inherited-points');
  await guest.locator('.racer-tile:not(.sel):enabled').first().tap();
  await guest.locator('.r-go').tap();
  await button(tablet, /^Next race$/i).tap();
  for (const p of [tablet, guest]) {
    await p.waitForFunction(() => BK.session?.net && BK.app.online.room.cupState?.index === 1);
    assert.deepEqual(await p.evaluate(() => BK.app.online.room.cupState.totals), standings);
    assert.equal(await p.evaluate(() => new Set(BK.app.online.room.race.slots.map(s=>s.racer)).size), 8);
  }
  assert(await tablet.evaluate(() => !BK.app.gp && BK.app.shortcuts().cup.race === 2));
  await screenshot(tablet, 'cup-together-next');
  await guest.context().close();
  await tablet.context().close();
  pages.clear();
  console.log('PASS  starting a cup alone keeps the local save');
}

// Open the room late, directly from the solo track picker. A second input must
// move the same selection, even though the phone runs on a separate connection.
async function lateJoin() {
  const mac = await device('late', 1280, 720, false, '', ['create']);
  await button(mac.locator('.main-nav'), /Quick Race/i).click();
  await mac.locator('.r-go').click();
  await button(mac, /Choose a track/i).click();
  assert.equal(await mac.evaluate(() => !!BK.app.online?.room), false);
  await button(mac, /Add players/i).click();
  await mac.waitForFunction(() => BK.app.online?.room?.unified);
  const phone = await device('controller', 390, 844, true, await scan(mac), ['preview', 'join']);
  await phone.waitForFunction(() => !!BK.app.online?.room && BK.app.online.mine()?.screen === BK.app.online.room.host);
  assert.deepEqual(await mac.evaluate(() => window.dropped), ['create']);
  assert.deepEqual(await phone.evaluate(() => window.dropped), ['preview','join']);
  console.log('PASS  interrupted room creation and join resume on the intended screen');
  await button(phone, /Change screen/i).tap();
  await button(phone, /This device/i).tap();
  await mac.waitForFunction(() => BK.app.online.room.rules.pick === 'vote');
  await button(mac, /Choose a track/i).waitFor();
  await mac.keyboard.press('Escape');
  await button(mac, /Choose a track/i).waitFor();
  assert.equal(await mac.evaluate(() => BK.app.online.room.phase), 'lobby');
  await mac.locator('.players-button').click();
  await button(phone, /Change screen/i).tap();
  await phone.locator('.pr-picker button').nth(1).tap();  // the Mac is the only other display
  await mac.waitForFunction(() => BK.app.online.room.rules.pick === 'shared');
  await kartCount(mac, 2);
  await button(mac, /Back to engine class/i).click();
  await button(mac, /Choose a track/i).click();
  for (const p of [mac, phone]) {
    await p.waitForFunction(() => BK.app.online.room?.phase === 'track');
    assert.equal(await p.evaluate(() => BK.app.online.room.rules.pick), 'shared');
  }
  await mac.keyboard.press('ArrowRight');
  const active = await mac.evaluate(() => BK.app.online.room.highlight);
  assert(active, 'a movement on the Mac sets a shared selection');
  await phone.waitForFunction(id => BK.app.online.room.highlight === id, active);
  await screenshot(mac, 'shared-track');
  // A returning player can temporarily block a direct pick. The requester needs a
  // visible answer, even though the rest of the snapshot is unchanged.
  await mac.evaluate(() => {
    const O = BK.app.online;
    O.conn.emit('room', { t: 'room', room: O.room, waitingForUpdate: true });
  });
  await mac.locator('.menu-head [role=status].noted').waitFor({ state: 'visible' });
  assert.equal(await mac.evaluate(() => BK.app.online.room.phase), 'track');
  await screenshot(mac, 'update-wait');
  await button(mac, /Players/i).click();
  await mac.waitForFunction(() => BK.app.menus.screen?.spec.name === 'privateRoom');
  console.log('PASS  adding a phone from solo track selection resumes a shared cursor');

  // A paired controller's nickname follows that input. An additional keyboard
  // driver and a gamepad stay local even if this screen loses its connection.
  await mac.waitForFunction(() => !BK.app.wipe.active);
  await mac.keyboard.press('ArrowUp');
  await kartCount(mac, 3);
  await pad(mac, true);
  await kartCount(mac, 4);
  await pad(mac, false);
  await mac.evaluate(async () => {
    const { Phones } = await import('/src/pad/screen.js');
    const paired = new Phones(BK.app);
    paired.ids = () => ['phone0'];
    paired.testController = {device:'phone0', name:'Nora'};
    paired.nameOf = d => d === 'phone0' ? paired.testController.name : '';
    paired._picture = () => ({});
    BK.app.input.phones = paired;
  });
  const localName = () => mac.evaluate(() => {
    const O = BK.app.online;
    return O.nameOf(O.room.members.find(m => m.local === 'p3').id);
  });
  const preset = 'Casey';
  const pass = mac.locator('button.pr-pane');
  await pass.nth(2).click();
  await button(mac, /Change name/i).click();
  await mac.getByLabel('Your name').fill(preset);
  await mac.keyboard.press('Enter');
  await button(mac, /Change controls/i).click();
  await button(mac, /^Phone Nora$/i).click();
  await phone.waitForFunction(() => BK.app.online.room.members.some(m => m.local === 'p3' && m.name === 'Nora'));
  assert.equal(await mac.evaluate(() => BK.app.menus.focusEl.dataset.command), 'changeControls',
    'hiding Change name for a named phone keeps focus on Change controls, away from Remove player');
  await mac.evaluate(() => {
    const phones = BK.app.input.phones;
    phones._said(phones.testController, {name:'Noor'});
  });
  await phone.waitForFunction(() => BK.app.online.room.members.some(m => m.local === 'p3' && m.name === 'Noor'));
  await button(mac, /Change controls/i).click();
  await button(mac, /^Gamepad 1$/i).click();
  for (const p of [phone, mac]) await p.waitForFunction(() => BK.app.online.room.members.some(m => m.local === 'p3' && m.name === 'Casey'));
  assert.equal(await localName(), preset);
  await mac.waitForFunction(() => BK.app.menus.screen?.spec.name === 'privatePlayer' && !BK.app.wipe.active);
  await mac.keyboard.press('Escape');
  await pass.nth(1).click();
  await button(mac, /Remove player/i).click();
  await kartCount(mac, 3);
  await mac.waitForFunction(() => BK.app.menus.screen?.spec.name === 'privateRoom' && !BK.app.wipe.active);
  await mac.evaluate(() => BK.app.online.unreachable());
  await mac.waitForFunction(() => !BK.app.online.room && document.querySelectorAll('.pr-pane').length === 2);
  assert.equal(await pass.nth(1).locator('strong').textContent(), preset);
  assert.deepEqual(await mac.evaluate(() => BK.app.flow.devices), ['kb1','pad0']);
  console.log('PASS  paired phone names follow controls and local seats keep their names offline');
  for (const p of [mac, phone]) await p.context().close();
  pages.clear();
}

// The same QR should do the opposite of lateJoin when both devices
// are phones. Everyone sees their own race until they choose to share.
async function separatePhones() {
  const host = await device('Roger', 390, 844, true);
  await host.evaluate(() => { BK.app.save.roomName = 'Rory'; });
  await button(host.locator('.main-nav'), /Quick Race/i).tap();
  await button(host, /Add players/i).tap();
  await host.waitForFunction(() => BK.app.online?.room?.unified);
  await host.locator('button.pr-pane').tap();
  const choices = button(host, /Change screen|Change controls|display only/i);
  assert.equal(await choices.count(), 0, 'a lone phone has neither a spare input nor another screen');
  await screenshot(host, 'player-solo');
  await pad(host, false);
  await button(host, /Change controls/i).tap();
  await screenshot(host, 'change-controls');
  await button(host, /Configure touch/i).tap();
  await button(host, /^Left$/i).tap();
  await button(host, /^Done$/i).tap();
  assert.equal(await host.evaluate(() => BK.app.save.settings.gasLeft), true);
  assert.equal(await button(host, /^Touch$/i).getAttribute('aria-pressed'), 'true');
  await button(host, /Configure gamepad 1/i).tap();
  await host.locator('.pad-row').first().waitFor();
  await host.locator('.back').tap();
  assert.deepEqual(await host.evaluate(() => BK.app.flow.devices), ['touch'], 'configuring a spare pad never assigns it');
  await host.evaluate(() => window.pads.push({ ...structuredClone(window.pads[0]), index:1, id:'Sony DualSense' }));
  await button(host, /^Gamepad 2$/i).waitFor();
  assert.deepEqual(await host.locator('[data-device][aria-pressed=true]').evaluateAll(bs => bs.map(b => b.dataset.device)),
    ['touch'], 'connecting more controllers keeps exactly one active input');
  const confirmWithFirstPad = async option => {
    await host.waitForFunction(() => !BK.app.wipe.active);
    await button(host, option).evaluate(el => {
      BK.app.menus.focus(el);
      window.pads[0].buttons[0] = { pressed:true, value:1 };
    });
    await host.waitForFunction(() => BK.app.menus.screen.spec.name !== 'privateInputs');
    await host.evaluate(() => { window.pads[0].buttons[0] = { pressed:false, value:0 }; });
  };
  await confirmWithFirstPad(/Configure gamepad 2/i);
  await host.locator('.pad-row').first().waitFor();
  await host.locator('.back').tap();
  assert.deepEqual(await host.evaluate(() => BK.app.flow.devices), ['touch']);
  await button(host, /^Gamepad 2$/i).tap();
  assert.deepEqual(await host.evaluate(() => BK.app.flow.devices), ['pad1']);
  await button(host, /Change controls/i).tap();
  await confirmWithFirstPad(/^Gamepad 2$/i);
  assert.deepEqual(await host.evaluate(() => BK.app.flow.devices), ['pad0'], 'a spare pad selects itself even with another pad focused');
  await button(host, /Change controls/i).tap();
  await button(host, /^Touch$/i).tap();
  assert.deepEqual(await host.evaluate(() => BK.app.flow.devices), ['touch']);
  await button(host, /Change controls/i).tap();
  await host.evaluate(() => { window.pads = []; });
  await host.waitForFunction(() => BK.app.menus.screen.spec.name === 'privatePlayer');
  assert.equal(await choices.count(), 0, 'disconnecting the only spare pad closes its picker');
  assert.equal(await host.evaluate(() => document.activeElement.dataset.command), 'changeRacer',
    'disconnect never puts focus on Watch instead');
  await host.setViewportSize({width:720, height:820});
  await button(host, /Use as display only/i).waitFor();
  await host.setViewportSize({width:390, height:844});
  await button(host, /Use as display only/i).waitFor({state:'hidden'});
  await host.locator('.back').tap();
  const second = await device('Maya', 390, 844, true, await scan(host));
  await kartCount(second, 2);
  const third = await device('Leo', 320, 568, true, await scan(host));
  await kartCount(third, 3);
  for (const p of [host, second, third]) {
    await kartCount(p, 3);
    assert(await p.evaluate(() => {
      const { room, you } = BK.app.online;
      const seats = document.querySelectorAll('.pr-pane');
      return room.rules.pick === 'vote' && room.members.every(m => m.screen === m.id) &&
        seats.length === 3 && seats[0].dataset.id === String(you) &&
        document.querySelectorAll('button.pr-pane').length === 1;
    }), 'one screen per driver and my own racer first');
  }
  // Renaming the creator updates the room and its selectable screen for guests.
  for (const [p, name] of [[host,'Roger'], [second,'Maya'], [third,'Leo']]) {
    await p.locator('button.pr-pane').tap();
    await button(p, /Change name/i).tap();
    await p.getByLabel('Your name').fill(name);
    if (p === second) {
      await p.waitForTimeout(1300);
      await screenshot(p, 'guest-name');
      await button(p, /^Done$/i).tap();
    } else await p.keyboard.press('Enter');
    await host.waitForFunction(n => BK.app.online.room.members.some(m => m.name === n), name);
    await p.waitForFunction(() => BK.app.menus.screen?.spec.name === 'privatePlayer' && !BK.app.wipe.active);
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => BK.app.menus.screen?.spec.name === 'privateRoom' && !BK.app.wipe.active);
  }
  await screenshot(host, 'three-phones-roger');
  await screenshot(third, 'own-phone');
  await screenshot(second, 'three-phones');
  await button(second, /engine class/i).tap();
  await button(second, /Choose a track/i).waitFor();
  await screenshot(second, 'three-phone-rules');
  await second.keyboard.press('Escape');
  await button(second, /Change screen/i).tap();
  await second.locator('.menu-head p').filter({hasText:'Roger’s room'}).waitFor();
  await screenshot(second,'screens');
  await button(second, /Roger’s phone/i).tap();
  await host.waitForFunction(() => BK.app.online.room.members.filter(m => m.screen === BK.app.online.you).length === 2);
  await host.locator('.pr-others').waitFor();
  await host.locator('button.pr-pane').tap();
  assert.equal(await button(host, /Change screen|Watch instead|display only/i).count(), 0,
    'a phone showing a shared race keeps its driver and screen');
  await host.locator('.back').tap();
  assert.equal(await host.locator('.pr-personal .pr-pane').count(), 1);
  await screenshot(host, 'sharing-phone');
  await button(second, /Change screen/i).tap();
  await button(second, /This device/i).tap();
  await host.waitForFunction(() => BK.app.online.room.members.every(m => m.screen === m.id));
  console.log('PASS  three phones from the same QR can share a screen and split again');

  // A spectator, a guest who isn't advertising, and the first driver
  // all see the same request. Only one answer should be needed.
  const friend = await device('friend', 390, 844, true);
  await friend.evaluate(() => { BK.app.save.roomName = 'Jules'; });
  const ask = friend.locator('.near-race').first();
  await ask.filter({hasText:'as Jules'}).waitFor();
  assert.match(await ask.textContent(), /Roger’s room/);
  await screenshot(friend, 'nearby');
  await friend.waitForTimeout(700); // ignore accidental taps as the nearby row slides in
  await ask.tap();
  const participants = [host, second, third];
  const accept = p => button(p, /^accept$/i);
  for (const p of participants) {
    await accept(p).waitFor();
    assert.match(await p.locator('.near-requests').textContent(), /Jules/);
  }
  await friend.locator('.near-pending').filter({hasText:'Joining as Jules'}).waitFor();
  assert.equal(await friend.locator('.ol-join button:visible').count(), 1);
  await screenshot(friend, 'asking');
  // A new request takes away vertical space. Three separate screens and
  // the add control should stay fully visible as the phone rotates.
  for (const [width, height] of [[844,390], [568,320], [390,844]]) {
    await host.setViewportSize({ width, height });
    await host.waitForFunction(w => {
      const list = document.querySelector('.pr-roster');
      return innerWidth === w && list?.scrollHeight <= list?.clientHeight + 1;
    }, width);
    if (width === 844) {
      await host.waitForFunction(() => {
        const cards = [...document.querySelectorAll('.pr-pane,.pr-open')].map(e => e.getBoundingClientRect());
        if (cards.length !== 4) return false;
        const [a,b,c,d] = cards;
        return a.top === b.top && c.top === d.top && a.left === c.left && b.left === d.left &&
          b.left > a.left && c.top > a.top && cards.every(rect => Math.abs(rect.width - a.width) < 1);
      });
      await screenshot(host, 'request-landscape');
    }
  }
  await button(third, /watch only/i).tap();
  await host.waitForFunction(() => BK.app.online.room.watchers === 1);
  await accept(third).waitFor();
  assert.equal(await second.evaluate(() => BK.app.online.near.switch.visible), false);
  await screenshot(second, 'guest-approval');
  await screenshot(third, 'spectator-approval');
  await accept(second).tap();
  for (const p of participants) await accept(p).waitFor({ state:'hidden' });
  await kartCount(friend, 3);
  await button(third, /Stop watching/i).tap();
  await third.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main' && !BK.app.online?.conn);
  // Keep the browser profile, but load a fresh game each time. A name
  // typed as a guest follows that player into both a new and a joined room.
  const restart = async link => {
    await second.evaluate(() => BK.app.online.leaveRoom());
    await host.waitForFunction(() => !BK.app.online.room.members.some(m => m.name === 'Maya'));
    await second.goto(link || url + '/play');
    await second.waitForFunction(() => !document.getElementById('boot') && (window.BK?.app?.online?.room || window.BK?.app?.menus?.screen?.spec.name === 'title'), null, { timeout: 60000 });
    if (!await second.evaluate(() => !!BK.app.online?.room)) await second.touchscreen.tap(195, 422);   // a scanned screen's code needs none
    if (!link) {
      await second.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main' && BK.app.onlineState === 'ok');
      await button(second.locator('.main-nav'), /Quick Race Any track/i).tap();
      await button(second, /Add players/i).tap();
    }
    await second.waitForFunction(() => BK.app.online?.mine()?.name === 'Maya');
  };
  const original = await second.evaluate(() => BK.app.online.mine().handle);
  await restart();
  await second.locator('.near-switch').filter({hasText:'Maya’s room'}).waitFor();
  await restart(await scan(host));
  await host.waitForFunction(() => BK.app.online.room.members.some(m => m.name === 'Maya'));
  await second.setViewportSize({width:820,height:1180});
  await second.locator('button.pr-pane').tap();
  await button(second, /Change name/i).tap();
  await button(second, /^Clear name$/i).tap();
  assert.equal(await second.getByLabel('Your name').inputValue(), '');
  assert(await second.getByLabel('Your name').evaluate(el => document.activeElement === el));
  await second.waitForTimeout(1300);
  await screenshot(second,'name-fallback');
  await second.keyboard.press('Enter');
  await second.waitForFunction(() => !BK.app.online.mine().name && !BK.app.save.roomName);
  assert.deepEqual(await second.evaluate(() => BK.app.online.mine().handle), original);
  await host.waitForFunction(() => !BK.app.online.room.members.some(m => m.name === 'Maya'));
  console.log('PASS  private names survive relaunch, creation and joining, clearing restores the same public handle');
  for (const p of [...participants, friend]) await p.context().close();
  pages.clear();
  console.log('PASS  a guest can admit a nearby friend for everyone');
}

async function race() {
  const host = await device('desktop', 1280, 720);
  await button(host.locator('.main-nav'), /Quick Race Any track/i).click();
  await button(host, /Add players/i).click();
  await host.waitForFunction(() => BK.app.online?.room?.unified);
  const code = await host.evaluate(() => BK.app.online.room.code);
  // The next space in the grid is a real join control. A keyboard driver
  // can reach it from their kart, inspect the choices, and back out.
  await host.locator('button.pr-pane').first().focus();
  await host.keyboard.press('ArrowRight');
  await host.waitForFunction(() => document.activeElement.matches('.pr-open'));
  await host.keyboard.press('Enter');
  await host.waitForFunction(() => BK.app.menus.screen.spec.name === 'privateInputs' && !BK.app.wipe.active);
  await host.keyboard.press('Escape');
  await host.waitForFunction(() => document.activeElement.matches('.pr-open') && !BK.app.wipe.active);
  await kartCount(host, 1);
  const qr = await scan(host);
  await screenshot(host, 'invitation');

  // A phone scans first, so two local drivers will need to use panes 3 and 4.
  const phone = await device('phone', 844, 390, true, qr);
  await button(phone, /Change screen/i).waitFor();
  await screenshot(phone, 'phone-joined');
  await kartCount(host, 2);
  await host.keyboard.press('ArrowUp');
  await kartCount(host, 3);
  await host.locator('.pr-open').waitFor();
  await screenshot(host, 'open-seat');
  assert.equal(await phone.locator('.pr-open').count(), 0, 'a phone controlling the host screen cannot claim a local seat');
  await pad(host, true);
  await kartCount(host, 4);
  await host.locator('.pr-open').waitFor({ state:'detached' });
  await pad(host, false);

  // A local player can type a private name without changing
  // their kart, the phone driver's private nickname, or the other controls.
  const seat = p => p.evaluate(() => {
    const m = BK.app.online.room.members.find(m => m.local === 'p2');
    return { id:m.id, racer:m.racer, handle:m.handle };
  });
  const before = await seat(host);
  assert(before.handle.number > 0);
  await host.locator('button.pr-pane').nth(1).click();
  await button(host, /Change name/i).click();
  await host.getByLabel('Your name').fill('Morgan');
  await screenshot(host, 'local-name');
  await host.keyboard.press('Enter');
  await phone.waitForFunction(id => BK.app.online.room.members.find(m => m.id === id)?.name === 'Morgan', before.id);
  const changed = await seat(phone);
  assert.deepEqual(changed, before);
  await host.waitForFunction(() => BK.app.menus.screen?.spec.name === 'privatePlayer' && !BK.app.wipe.active);
  assert.deepEqual(await seat(host), changed);
  await host.keyboard.press('Escape');
  await host.waitForFunction(() => BK.app.menus.screen?.spec.name === 'privateRoom' && !BK.app.wipe.active);
  console.log('PASS  keyboard seat edits reach the other players and preserve the kart');
  const tablet = await device('tablet', 820, 1180, true, qr);
  await kartCount(host, 5);
  assert(await tablet.evaluate(() => BK.app.online.mine().screen === BK.app.online.you), 'a full screen sends the guest straight to their own');
  await tablet.locator('button.pr-pane').waitFor();
  assert.equal(await button(tablet, /Change screen/i).count(), 0, 'no guest shortcut to a full screen');
  await tablet.locator('button.pr-pane').tap();
  assert.equal(await button(tablet, /Change screen/i).count(), 0, 'no fifth driver on a screen');
  await button(tablet, /Use as display only/i).waitFor();
  await tablet.locator('.back').tap();
  await kartCount(host, 5);
  const watcher = await device('watcher', 800, 450);
  await button(watcher, /Join (a race|by code)/i).click();
  await watcher.waitForFunction(() => BK.app.menus.screen?.spec.name === 'onlineJoin');
  await watcher.keyboard.type(code);
  await kartCount(host, 6);
  await button(tablet, /Change screen/i).tap();
  assert(await button(tablet, /Blue .*4 of 4/i).isDisabled(), 'the full display stays unavailable');
  await screenshot(tablet, 'tablet-choose-screen');
  await button(watcher, /watch only/i).click();
  await tablet.waitForFunction(() => BK.app.menus.screen.spec.name === 'privateRoom');
  assert.equal(await button(tablet, /Change screen/i).count(), 0, 'last open screen left while choosing');
  await host.waitForFunction(() => BK.app.online.room.watchers === 1);
  await button(watcher, /Join as racer/i).click();
  await kartCount(host, 6);
  await button(watcher, /watch only/i).click();
  await host.waitForFunction(() => BK.app.online.room.watchers === 1);
  const room = await host.evaluate(() => BK.app.online.room);
  assert.equal(room.members.filter(m => m.screen === room.host).length, 4);
  assert.equal(room.rules.pick, 'vote');
  // Each device identifies its own controls, regardless of who joined first.
  for (const [p, tags] of [[host, ['P1', 'P2', 'P3']], [phone, ['You']], [tablet, ['You']]]) {
    assert.deepEqual(await p.locator('.pr-pane .pr-identity').allTextContents(), tags);
  }
  await screenshot(host, 'desktop-players');
  await screenshot(phone, 'phone-players');
  await screenshot(tablet, 'tablet-players');
  console.log('PASS  five drivers, two screens, one spectator');

  // Start from the rules screen. Everyone votes for the same track to keep this check repeatable.
  await button(tablet, /engine class/i).tap();
  await button(phone, /engine class/i).tap();
  await button(phone, /^off$/i).tap();
  await host.waitForFunction(() => !BK.app.online.room.rules.cpus);
  await tablet.waitForFunction(() => !BK.app.online.room.rules.cpus);
  await screenshot(phone, 'phone-rules');
  await screenshot(tablet, 'tablet-rules');
  await button(phone, /Choose a track/i).tap();
  for (const [i, p] of [host, host, host, phone, tablet].entries()) {
    const track = button(p, /Silicon Valley Circuit/i);
    if (i === 0) {
      await track.waitFor();
      assert.equal(await host.evaluate(() => BK.app.online.room.until), null);
      assert.equal(await host.locator('.ol-count').innerText(), '');
      await screenshot(host, 'desktop-vote');
    }
    if (i === 3) {
      await host.locator('.pr-ballots').waitFor();
      await host.locator('.card.track').filter({hasNotText:/Silicon Valley Circuit/i}).first().evaluate(b => b.click());
      assert.equal(await host.evaluate(() => BK.app.online.room.members.filter(m => m.track === 'silicon-valley').length), 3);
    }
    if (i === 4) {
      // Both controls on one display use the same horn. Only the tablet is still choosing.
      await host.waitForFunction(() => document.querySelector('.pr-honk:enabled'));
      assert.ok(await host.evaluate(() => BK.app.online.room.until - BK.app.online.now() > 20000));
      assert.equal(await host.locator('.ol-count').innerText(), '');
      await screenshot(host, 'vote-progress');
      await screenshot(phone, 'phone-progress');
      for (const page of [tablet, phone]) await page.evaluate(() => {
        const audio = BK.app.audio, ui = audio.ui.bind(audio);
        window.honks = 0;
        audio.ui = (name, ...args) => {
          if (name === 'honk') window.honks++;
          return ui(name, ...args);
        };
      });
      await host.locator('.pr-honk').click();
      await tablet.locator('.pr-beep').waitFor();
      await tablet.waitForTimeout(180);
      await tablet.screenshot({path:join(out, 'vote-reminder.png')});
      await phone.waitForFunction(() => BK.app.online.room.honks === 1 && document.querySelector('.pr-honk:disabled'));
      await screenshot(host, 'vote-cooldown');
      await phone.waitForFunction(() => document.querySelector('.pr-honk:enabled'));
      await phone.locator('.pr-honk').tap();
      await host.waitForFunction(() => BK.app.online.room.honks === 2 && document.querySelector('.pr-honk:disabled'));
      await tablet.waitForFunction(() => window.honks === 2);
      assert.equal(await phone.evaluate(() => window.honks), 0);
    }
    if (p === host) await track.click(); else await track.tap();
    // Check that all three votes from one device reach the other screens as separate picks.
    await watcher.waitForFunction(n => BK.app.online.room.members.filter(m => m.track === 'silicon-valley').length === n, i + 1);
  }
  console.log('PASS  one track vote per racer, including two extra local inputs');
  await tablet.setViewportSize({ width: 1180, height: 820 });
  const racing = p => p.waitForFunction(() => !!window.BK?.app?.session?.net && BK.app.session.race.time > 0, null, { timeout: 60000 });
  await Promise.all([...pages.values()].map(racing));
  await phone.waitForFunction(() => BK.app.session.controlsOnly);
  const check = async (p, locals, panes) => {
    const actual = await p.evaluate(() => {
      const { race, net, view, playerPanes, hudOf, huds, panes } = BK.app.session;
      return {
        local: race.players.length, owners: race.karts.filter(k => net.owns(k)).length,
        humans: race.humans.length, total: race.karts.length, panes: panes.length,
        identified: race.humans.every(k => {
          const i = race.players.indexOf(k), who = BK.app.session.boardWho(k);
          if (i < 0) return who === BK.app.session.who(k); // guests and spectators keep the actual name
          return who.first === (race.players.length === 1 ? 'You' : 'P' + (i + 1)) && who.second === k.racer.name;
        }),
        routed: panes.every((k, i) => hudOf.get(k) === huds[i] && view.cams[i].kart === k) &&
          race.players.every((k, i) => !k.ai && hudOf.get(k) === huds[playerPanes[i]]) && BK.app.session.guides.length === race.players.length,
      };
    });
    assert.deepEqual(actual, { local: locals, owners: locals, humans: 5, total: 5, panes, identified: true, routed: true });
  };
  await check(host, 3, 4);
  await check(phone, 1, 1);
  await check(tablet, 1, 1);
  await check(watcher, 0, 0);
  assert.deepEqual(await host.evaluate(() => BK.app.input.assign), ['kb1', 'kb2', 'pad0']);
  assert.deepEqual(await host.evaluate(() => BK.app.session.playerPanes), [0, 2, 3]);
  console.log('PASS  no AI racers, separate controls, correct cameras, and HUDs');

  // Steer each source independently. Only the correct pane and its network peer should move.
  await host.keyboard.down('ArrowUp');
  await host.waitForFunction(() => BK.app.session.panes[2].speed > 2);
  assert(await host.evaluate(() => [0, 1, 3].every(i => BK.app.session.panes[i].speed < 1)));
  await host.keyboard.down('Comma');
  await host.waitForFunction(() => BK.app.session.view.cams[2].rear);
  assert(await host.evaluate(() => [0, 1, 3].every(i => !BK.app.session.view.cams[i].rear)));
  await host.keyboard.up('Comma');
  await host.keyboard.down('w');
  await pad(host, true);
  const cdp = await phone.context().newCDPSession(phone);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 740, y: 280 }] });
  await host.waitForFunction(() => BK.app.session.panes.every(k => k.speed > 2));
  await watcher.waitForFunction(() => BK.app.session.race.humans.filter(k => k.speed > 1).length >= 4);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await pad(host, false); await host.keyboard.up('w'); await host.keyboard.up('ArrowUp');
  await screenshot(host, 'desktop-race');
  await screenshot(phone, 'phone-race');
  await screenshot(tablet, 'tablet-race');
  console.log('PASS  both keyboard layouts, gamepad, and phone touch drive independent karts');

  await host.reload();
  await phone.waitForFunction(() => !BK.app.session.controlsOnly);
  await racing(host);
  await host.waitForFunction(() => BK.app.session.race.players.every(k => !k.puppet));
  await check(host, 3, 4);
  assert.deepEqual(await seat(host), changed);
  assert.deepEqual(await host.evaluate(() => BK.app.input.assign), ['kb1', 'kb2', 'pad0']);
  await pad(host, true);
  await host.waitForFunction(() => BK.app.inputs[2]?.throttle === 1);
  await pad(host, false);
  await button(phone, /controls only/i).tap();
  await phone.waitForFunction(() => BK.app.session.controlsOnly);
  console.log('PASS  display loss restores phone camera and reconnect keeps the original local seats');

  // Drive a complete lap with the built-in drivers. The real simulation still produces
  // every checkpoint and finish, and the server decides the order.
  for (const p of pages.values()) await p.evaluate(() => {
    const s = BK.app.session;
    s.race.laps = 1;
    s.autopilots = s._standIns();
  });
  const first = await host.evaluate(() => BK.app.session.net.raceN);
  const late = await device('queue', 844, 390, true, url + '/r/' + code);
  await late.waitForFunction(() => BK.app.online?.room?.queued && BK.app.session?.net && !BK.session.panes.length);
  await host.waitForFunction(() => BK.app.online.room.queuedCount === 1);
  await screenshot(late, 'queued-watcher');
  let order;
  for (const p of pages.values()) {
    await p.waitForFunction(() => BK.app.menus.screen?.spec.name === 'onlineResults', null, { timeout: 130000 });
    const results = await p.evaluate(() => BK.app.online.room.last.results.map(r => r.member));
    assert.equal(new Set(results).size, 5);
    if (order) assert.deepEqual(results, order); else order = results;
  }
  for (const [p, n] of [[host, 3], [phone, 1], [tablet, 1], [watcher, 0]]) {
    assert.equal(await p.locator('.ol-table .res-row.me').count(), n, 'results identify exactly the controlled drivers');
  }
  await screenshot(host, 'desktop-results');
  await screenshot(phone, 'phone-results');
  await tablet.setViewportSize({ width: 820, height: 1180 });
  await screenshot(tablet, 'tablet-results');
  console.log('PASS  completed a lap with the same five results at every seat');

  await late.waitForFunction(() => !BK.app.online.room.watching && BK.app.online.mine()?.racer);
  assert.equal(await watcher.evaluate(() => BK.app.online.room.watching), true);
  await screenshot(late, 'queued-results');
  await button(late, /^Leave$/i).tap();
  await kartCount(host, 5);
  await late.context().close();
  pages.delete('queue');
  console.log('PASS  invitation watches live and joins at results, explicit watcher stays watching');

  // Next race takes this group right back to their picks. Back keeps the finish.
  await button(host, /^Next race$/i).click();
  await tablet.waitForFunction(() => BK.app.online.room.phase === 'track');
  assert.equal(await tablet.evaluate(() => BK.app.online.room.rules.pick), 'vote');
  await host.waitForFunction(() => BK.app.menus.screen?.spec.name === 'onlineTrack' && !BK.app.wipe.active);
  await host.keyboard.press('Escape');
  await tablet.waitForFunction(() => BK.app.menus.screen?.spec.name === 'onlineResults' && !BK.app.wipe.active);
  console.log('PASS  Next race goes directly to the same group’s track picks');

  // The independent screen leaves. Everyone remaining shares a screen and can replay.
  await button(tablet, /^Leave$/i).tap();
  await kartCount(host, 4);
  await tablet.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main' && !BK.app.online?.conn);
  await button(host, /Replay track/i).waitFor();
  await screenshot(host, 'desktop-replay');
  await button(phone, /Replay track/i).tap();
  for (const p of [host, phone, watcher]) {
    await p.waitForFunction(n => BK.app.session?.net?.raceN > n && BK.app.session.race.time > 0, first, { timeout: 60000 });
    assert.equal(await p.evaluate(() => BK.app.session.race.karts.length), 4);
  }
  assert.deepEqual(await host.evaluate(() => BK.app.input.assign), ['kb1', 'kb2', 'pad0']);
  assert.deepEqual(await host.evaluate(() => BK.app.session.playerPanes), [0, 2, 3]);
  assert.deepEqual(await seat(host), changed);
  console.log('PASS  the last screen replays with the same controls and no extra race vote');
}

try {
  await start();
  await localLineup();
  await soloAfterInvite();
  await lateJoin();
  await separatePhones();
  await race();
  assert.deepEqual(errors, []);
  console.log('private-check: ok, screenshots at ' + out);
} catch (e) {
  console.error(e);
  for (const [name, p] of pages) {
    console.error(name, await p.evaluate(() => (document.querySelector('#ui') || document.body).innerText.slice(0, 500)).catch(() => 'closed'));
    await screenshot(p, name + '-failed').catch(() => {});
  }
  console.error(errors, out);
  process.exitCode = 1;
} finally { await browser?.close(); }
