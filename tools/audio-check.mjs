// Exercise the sound graph using the same Web Audio implementation that runs the game.
// Covers colliding recording names, pause and mute while ducked, and music handovers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

await takeSlot('audio-check');
const root = new URL('../', import.meta.url);
const importMap = (await readFile(new URL('index.html',root), 'utf8')).match(/<script type="importmap">[\s\S]*?<\/script>/)[0];
const server = http.createServer(async (req, res) => {
  try {
    if (req.url === '/') { res.end(importMap + '<button>Start</button>'); return; }
    // Serve the same JS modules under an archived race revision, without
    // putting any of the web-only voice files into that game bundle.
    const asset = new URL('.' + req.url.replace(/^\/v\/[0-9a-f]{14}\/(?=src\/)/, '/'), root);
    if (!asset.href.startsWith(root.href)) throw Error('outside root');
    const bytes = await readFile(fileURLToPath(asset));
    res.writeHead(200, { 'Content-Type': asset.pathname.endsWith('.mp3') ? 'audio/mpeg' : 'text/javascript' }); res.end(bytes);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  const local = process.platform === 'darwin' && !process.env.CI;
  browser = await chromium.launch(local ? { channel: 'chrome' } : {});
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.evaluate(async () => {
    const { AudioEngine } = await import('/src/audio/audio.js');
    window.engine = new AudioEngine({ settings: { music: .7, sfx: .9 } });
    document.querySelector('button').onclick = () => engine.unlock();
  });
  await page.click('button');
  await page.evaluate(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const audio = window.engine;
    await Promise.all(audio.loading.values());
    check(audio.buffers.has('ui_select') && !audio.buffers.has('go') && !audio.buffers.has('crowd'), 'menu loaded race sounds');
    audio.event('introStart', { id: 'davos' });
    await Promise.all(audio.loading.values());
    check(audio.buffers.has('voice:track_davos') && !audio.buffers.has('voice:track_mars-colony'), 'wrong track announcements preloaded');
    const [horn, voice] = await Promise.all([audio.load('go'), audio.load('voice:go')]);
    check(horn && voice && Math.abs(horn.duration - voice.duration) > .3, 'GO should have a spoken line and a separate start horn');
    audio.raceEvent({ type: 'go' }, {});
    check(audio.voice?.source.buffer === voice, 'GO spoke the wrong recording');
    audio.event('pause');
    audio.setVolumes(.7, .9);
    await sleep(250);
    check(audio.motors.gain.value < .002 && audio.mus.gain.value < .25, 'pause or adjusting a slider left the engine or music at racing volume');
    audio.event('resume');
    audio.toggleMute();
    await sleep(160);
    check(audio.sfx.gain.value < .001 && audio.mus.gain.value < .001, 'mute recovered during a duck');
    audio.toggleMute();
    await sleep(100);
    check(audio.sfx.gain.value > .6 && audio.mus.gain.value > .6, 'unmute failed to restore both saved levels');
    audio.music('davos');
  });
  await page.waitForFunction(() => engine.musicNode?.id === 'davos');
  await page.evaluate(() => {
    const a = window.engine, original = a.musicNode.s;
    if (!original.loop || original.loopStart !== 0) throw Error('authored score missed its first bar on repeat');
    a.setMusicRate(1.1); a.setStarTheme(true); a.setStarTheme(false);
    if (a.musicNode?.s !== original) throw Error('star restarted the course music');
  });
  // A late failure from an abandoned request must not cancel the *current* fallback watchdog.
  let releaseOld;
  const hold = new Promise(r => { releaseOld = r; });
  let reportRequested;
  const requested = new Promise(r => { reportRequested = r; });
  await page.route('**/music/mars-colony.mp3', async route => { reportRequested(); await hold; await route.abort(); });
  let releaseNew;
  const newer = new Promise(r => { releaseNew = r; });
  await page.route('**/music/crypto-cove.mp3', async route => { await newer; await route.continue(); });
  await page.evaluate(() => engine.music('mars-colony'));
  await requested;
  await page.evaluate(() => engine.music('crypto-cove'));
  releaseOld();
  await page.waitForFunction(() => engine.seq && engine.musicId === 'crypto-cove', null, { timeout: 4500 });
  releaseNew();
  await page.waitForFunction(() => !engine.seq && engine.musicNode?.id === 'crypto-cove');
  await page.evaluate(async () => {
    // Both clients can think they crossed first. Only the results may confirm that.
    const race = { time: 60, net: {}, players: [{ x: 0, z: 0 }] }, kart = { race, finished: true, x: 0, z: 0 };
    const finish = { type: 'finish', data: 1 };
    engine.kartEvent({ type: 'rankUp', data: 1 }, kart, true);
    if (engine.cool.has('rank_first')) throw Error('the last step called first place online');
    const before = engine.voiceRequest;
    engine.kartEvent(finish, kart, false);
    if (engine.voiceRequest !== before) throw Error('a shared-screen rival called the finish');
    for (const mode of ['online', 'race', 'timetrial']) {
      race.net = mode === 'online' ? {} : null; race.mode = mode === 'timetrial' ? mode : 'race';
      engine.cool.clear();
      engine.kartEvent(finish, kart, true);
      const won = mode === 'race';
      if (engine.voice?.source.buffer !== engine.buffers.get(won ? 'voice:winner' : 'voice:finish') || engine.cool.has('finish_good') !== won)
        throw Error(mode + ' played the wrong finish announcement or fanfare');
    }
    // Leaving at the grid must release both the motors and any rival karts held by the mix.
    const me = { isPlayer: true, x: 0, z: 0, yaw: 0, s: 0, speed: 0, baseTop: 40, lap: 0, rescueT: 0, driftTier: 0 };
    const rival = { ...me, isPlayer: false, z: 5 };
    const grid = { track: { length: 500 }, players: [me], karts: [me, rival], frozen: true, state: 'countdown', laps: 3 };
    engine.frame(1 / 60, grid);
    if (!engine.loops.length || engine.rivalPool[0].kart !== rival) throw Error('missing engines on grid');
    engine.event('pause'); engine.music('menu');
    if (engine.loops.length || engine.rivalPool) throw Error('return to menu kept engines or rivals');
    engine.event('countdownStart', { id: 'davos' }); engine.frame(1 / 60, grid);
    const phone = { ...me, isPlayer: false, coins: 1 };
    const tv = { ...grid, players: [], karts: [phone, rival], net: { shared: new Set([phone]) } };
    phone.race = tv;
    engine.frame(1 / 60, tv);
    engine.cool.clear();
    engine.kartEvent({ type: 'coin' }, phone, false);
    if (engine.loops.length !== 1 || engine.rivalPool[0].kart !== rival || engine.rivalPool[1].kart || !engine.cool.has('coin') || tv.players.length)
      throw Error('display-only race lost or doubled the assigned engine or missed its pickup');
    tv.net = {}; // ordinary spectators have no assigned panes
    engine.frame(1 / 60, tv);
    if (engine.loops.length || engine.rivalPool) throw Error('spectator inherited a shared-screen engine');
    engine.frame(1 / 60, grid);
    engine.event('results', 2); engine.music('results');
    engine.frame(1 / 60, { ...grid, state: 'done' });
    if (engine.loops.length || engine.rivalPool) throw Error('a results frame restarted the engines');
    engine.music(null); engine.stopLoops(); await engine.ctx.close();
  });
  // WebKit without navigator.audioSession uses a silent media element to claim playback.
  // Exercise the bridge too. iOS returns to the foreground before the scene becomes active.
  await page.reload();
  await page.evaluate(async () => {
    Object.defineProperties(navigator, { userAgent: { value: 'iPhone' }, audioSession: { value: undefined } });
    let receive;
    window.BKShell = { v: 1, platform: 'ios', caps: ['audioMix'], otherAudio: true, listen(fn) { receive = fn; }, post() {} };
    const { AudioEngine } = await import('/src/audio/audio.js');
    const { default: P } = await import('/src/platform/platform.js');
    const a = new AudioEngine({ settings: { music: .7, sfx: .9 } });
    P.on('pause', () => a.suspend());
    P.on('resume', () => a.resumeIfAllowed());
    const tell = (ev, data) => receive({ v: 1, ev, data });
    let playing = false;
    HTMLMediaElement.prototype.play = async () => { playing = true; };
    HTMLMediaElement.prototype.pause = () => { playing = false; };
    a.unlock();
    if (playing) throw Error('launch interrupted the player’s podcast');
    tell('audio.otherPlaying', { on: false });
    if (!playing) throw Error('the game stayed silent after the podcast ended');
    tell('app.pause', { reason: 'inactive' });
    tell('app.pause', { reason: 'background' });
    tell('app.resume', { reason: 'background' });
    if (playing || !a.asleep) throw Error('the game resumed while the scene was still inactive');
    tell('audio.otherPlaying', { on: true });
    tell('app.resume', { reason: 'inactive' });
    a.unlock();
    if (playing || a.asleep) throw Error('resuming the game disrupted the player’s own music');
    tell('audio.otherPlaying', { on: false });
    if (!playing) throw Error('playback did not return');
    tell('audio.otherPlaying', { on: true });
    if (playing) throw Error('starting a podcast left the silent loop running');
    await a.ctx.close();
  });
  // Stand in for a translated recording with a different existing take so
  // this exercises the real decoder even on a checkout without voice packs.
  await page.reload();
  const winner = (await readFile(new URL('assets/audio/voice/winner.mp3',root))).toString('base64');
  const body = JSON.stringify({ go:winner, title:winner });
  const hash = createHash('sha256').update(body).digest('hex');
  let downloads = 0;
  await page.route('**/i18n/packs/voices/*.json', route => {
    downloads++;
    return route.fulfill({ body, contentType:'application/json' });
  });
  await page.evaluate(async hash => {
    const { loadLanguage } = await import('/src/i18n/index.js');
    const { AudioEngine } = await import('/src/audio/audio.js');
    const { fetchRecordings } = await import('/src/audio/recordings.js');
    await loadLanguage('es', { request: async () => Response.json({ '@voice':hash, 'Go!':'¡Ya!' }) });
    const a = new AudioEngine({ settings: { music: 0, sfx: .9 } });
    a.unlock();
    a.say('title', {force:true, delay:.4});
    await a.load('voice:go');
    await Promise.all(a.localized.pending.values());
    await new Promise(r => setTimeout(r, 420));
    if (!a.voice || a.voice.source.buffer !== a.localized.decoded.get('title')) throw Error('missed the opening cue while decoding');
    const clip = a.localized.decoded.get('go');
    if (!clip || clip === a.buffers.get('voice:go')) throw Error('did not decode the separate localized cue');
    a.say('go', {force:true});
    if (a.voice?.source.buffer !== clip) throw Error('did not use the cached translation');
    let url;
    const invalid = await fetchRecordings(hash, { device:true, origin:'https://example.invalid',
      request:async (u, init) => { url = u.href; if (init.credentials !== 'omit') throw Error(); return Response.json({ go:'invalid' }); } });
    if (invalid || url !== 'https://example.invalid/api/voices/' + hash) throw Error('native digest or origin check');
    const cache = await caches.open('bk-voices-es');
    for (let i = 0; i < 50 && !(await cache.keys()).length; i++) await new Promise(r => setTimeout(r, 20));
    const offline = await fetchRecordings(hash, { request:async () => { throw Error('offline'); } });
    if (!offline?.go) throw Error('voice pack was not saved for the next launch');
    const archived = await import('/v/0123456789abcd/src/audio/recordings.js');
    const kept = await archived.fetchRecordings(hash, {request:async url => {
      if (url.pathname !== '/i18n/packs/voices/' + hash + '.json') throw Error('wrong voice URL for retained game');
      return Response.json({go:'invalid'});
    }});
    if (kept) throw Error('corrupt historical voice pack was accepted');
    await a.ctx.close();
  },hash);
  assert.equal(downloads, 1);
  assert.deepEqual(errors, []);
  console.log('audio-check: ok');
} finally {
  await browser?.close(); server.closeAllConnections(); server.close();
}
