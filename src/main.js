/* Boot. Normal visits get the title screen; a few URL parameters skip straight
   to a race or a model viewer for development and automated screenshots:
     ?track=<id>&r=<racer,...>&cc=150&level=hard&laps=1&seed=5&auto=1&intro=0&q=high
     ?fly=1 (with the above) parks the camera on the track; ?fly=top is an aerial view
     ?view=kart&r=elon,sam is a turntable of kart models
     ?debug=audio shows the state of the sound engine in a corner (for checking phones)
     ?lang=vi or ?lang=es-MX selects this launch without changing the saved choice
     ?go=<place> (src/platform/go.js), ?race=<track>, ?racer=<id>, ?get=app are the links into the game from the website and the apps
     ?race=<track>&quick=1 starts a guided web race at the lights, optionally as &racer=<id>
     ?debug=motion shows the motion sensor's recent peaks and the flick count (for tuning flick to trick) */
import { prepareLettering, requestedLanguage } from './i18n/index.js';
import { lettering } from './i18n/thumbnails.js';
import { configureUnits } from './core/units.js';
import { bridgeSigns } from './i18n/bridge.js';
import { startPage } from './i18n/dom.js';
import { playCard } from './i18n/share-language.js';
import * as THREE from 'three';
import { App, FEATURED_TRACKS } from './game/app.js';
import { quickGrid } from './game/guide-race.js';
import { RaceSession } from './game/session.js';
import { preloadFaces } from './models/driver.js';
import { fontsReady } from './render/fonts.js';
import { buildKart } from './models/kart.js';
import { RACERS, RACER_BY_ID } from './content/racers.js';
import { TRACKS, loadTrack, trackReady } from './content/tracks.js';
import { makeRng } from './core/util.js';
import { track, askApp } from './core/tally.js';
import { markAddress } from './core/links.js';
import P from './platform/platform.js';
import { notify } from './platform/bridge.js';
import { goLink, roomIn, screenIn, hasServer, keptAt, keepAddress } from './core/server.js';
import { goTo } from './platform/go.js';
import { startPaste } from './platform/paste.js';
import { watchEdges } from './platform/edges.js';
import { keepSize } from './platform/zoom.js';

// A solid, fixed edge tells iOS Home Screen apps where the status bar ends.
// Keep it outside #stage, whose layout containment would anchor it to the game.
if (navigator.standalone && !P.native) {
  document.body.appendChild(document.createElement('div')).id = 'status-edge';
}

watchEdges();
keepSize(zoom => track('zoom', { ...zoom, screen: window.BK?.app?.menus?.screen?.spec.name, phase: window.BK?.app?.attract ? undefined : window.BK?.app?.session?.phase }));

const boot = window.BKBoot || { step() {}, done() {}, fail() {} };
/** How the page's own loading went, for the tally: first byte, page ready, and how much came over the network. */
function loadTimes() {
  try {
    const n = performance.getEntriesByType('navigation')[0];
    if (!n) return {};
    const files = performance.getEntriesByType('resource');
    return { first_byte: Math.round(n.responseStart), page_ready: Math.round(n.domContentLoadedEventEnd), files: files.length, kb: Math.round(files.reduce((a, f) => a + (f.transferSize || 0), n.transferSize || 0) / 1024) };
  } catch { return {}; }
}
boot.step(3);                                                   // the code has arrived
addEventListener('error', () => boot.fail(), { once: true });   // anything thrown before the title still says so
const q = new URLSearchParams(location.search), go = goLink(q);
if (go) q.delete('track');   // the Time Trial it names, not a race to develop on
// A stale link may name a track or racer missing from this copy of the game.
if (q.has('track') && q.get('track') !== '_lab' && !TRACKS.some(t => t.id === q.get('track'))) q.delete('track');
if (q.has('r')) {
  const racers = q.get('r').split(',').filter(id => Object.hasOwn(RACER_BY_ID, id));
  if (racers.length) q.set('r', racers.join(',')); else q.delete('r');
}
if (q.get('c')?.includes('-')) {   // Apple's way of naming a room or a party (src/core/party-code.js), not a friend's challenge
  const room = roomIn(q);
  q.delete('c'); if (room) q.set('room', room);
  history.replaceState(history.state, '', location.pathname + (q.size ? `?${q}` : '') + location.hash);
}
// inside an app there is no address bar to leave the development race loop by: only the apps' own smoke test (auto=1)
// may start it, and a shared track page's forward (/t/<id>/ → ?track=) goes to the title instead
if (P.native && q.get('auto') !== '1' && ['track', 'r', 'fly', 'auto'].some(k => q.has(k))) {
  for (const k of ['track', 'r', 'fly', 'auto']) q.delete(k);
  history.replaceState(history.state, '', location.pathname + (q.size ? `?${q}` : '') + location.hash);
}
const toTitle = !['view', 'track', 'auto', 'r', 'fly'].some(k => q.get(k));
// A stale driver link should open the picker instead of racing as someone else. Never take over
// another destination (a room, challenge, version handoff, or native app link).
const race = TRACKS.find(t => t.id === q.get('race')), racer = RACERS.find(r => r.id === q.get('racer'));
const otherDestination = go || ['room', 'c', 'get', 'app'].some(k => q.has(k)) || location.hash.startsWith('#moved=');
const quick = P.mode === 'web' && toTitle && !keptAt && !otherDestination && !!race && (!q.has('racer') || !!racer) && q.get('quick') === '1';
/* A link into a room. The race that plays behind the title is for somebody deciding what to do: this player has decided, and
   building it held a phone up for twelve of the thirteen seconds that the first scan of a TV's code took. So it is left
   out, a picture stands in its place, and the main menu makes one if the player ever gets there.
   A phone that scanned a screen's own code is about to steer on that screen, with everybody waiting: it goes straight in,
   past the title's tap and the offer of the app, which the menus still have. */
const intoRoom = P.mode === 'web' && toTitle && !go && !keptAt ? roomIn(q) : null;
const scanned = intoRoom && screenIn(q) && P.form === 'phone' ? screenIn(q) : null;
// Record reaching the game even if loading fails or the player leaves before the grid.
if (P.mode === 'web') {
  if (document.prerendering) await new Promise(resolve => document.addEventListener('prerenderingchange', resolve, { once: true }));
  const route = keptAt ? 'resume' : roomIn(q) ? 'room' : /^[A-Za-z0-9]{10,16}$/.test(q.get('c') || '') ? 'challenge'
    : quick ? 'quick' : race || racer || q.has('track') ? 'tracklink' : go ? 'shortcut'
    : navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'installed' : 'play';
  track('game_open', { route, track: race?.id, racer: racer?.id });
}
// the title shows one track and eight drivers: wait for those, and bring in the others behind it (theRest).
// A previous visit can leave a track in storage that this edition only shows when selected.
const firstTrack = quick ? race.id : q.get('track') || (toTitle && FEATURED_TRACKS.find(t => t.id === boot.track)?.id) || FEATURED_TRACKS[0].id;
const rng = makeRng(Date.now() & 0xffff);
const firstGrid = quick ? quickGrid(race.id, rng, racer?.id) : toTitle ? rng.shuffle([...RACERS]).slice(0, 8).map(r => r.id) : undefined;
await Promise.all([
  (async () => {
    const language = P.native ? (await import('./platform/links.js')).launchLanguage : undefined;
    await startPage(undefined, language);
    configureUnits(requestedLanguage);
    await prepareLettering();
  })(),
  fontsReady,
  !intoRoom && preloadFaces(firstGrid),
  !intoRoom && loadTrack(firstTrack).catch(error => { boot.fail(); throw error; }),
]);
bridgeSigns();
// The TV, split-screen and pedal previews share the same start-line photo.
const startLine = lettering('silicon-valley').css;
if (startLine) document.documentElement.style.setProperty('--start-line-art', startLine);
/** The tracks and faces the title did without. Running them is spread out, so the title's race stays smooth, but
    not in an app, whose files are on the device: there all of them together take a few frames. */
async function runTheRest() {
  for (const t of TRACKS) if (!trackReady(t.id)) { await loadTrack(t.id).catch(() => {}); if (P.mode !== 'bundled') await new Promise(r => setTimeout(r, 50)); }
  await preloadFaces();
}
/** Ask for all their files together. Done once the files are in, which on a slow device is long before they have all run; a browser that does not say (Safari before 17) is done when they have. */
const theRest = () => { const files = boot.more?.(); return Promise.race([files, runTheRest()]); };
boot.step(4);
const cadence = await boot.cadence?.() || 0;   // read before anything is drawn: from here on the gaps between frames are the game's own doing
const canvas = document.getElementById('game');
// Request the renderer's actual drawing surface. The same canvas gives Three the same context.
// Some devices refuse the high-performance GPU but can still run on their default one.
function canDraw() {
  for (const powerPreference of ['high-performance', 'default']) {
    try { if (canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference })) return true; }
    catch { /* graphics may be blocked by browser settings */ }
  }
  return false;
}
if (canDraw()) await launch();
else {
  // The tracker is running, so this belongs to the failed visit. No standalone report or script error.
  if (!P.native) track('boot_fail', { reason: 'webgl', on: 'start', step: 4 });
  boot.fail('webgl');
}

async function launch() {
  const app = new App(canvas, document.getElementById('ui'), { quality: q.get('q'), quick });
  const gfx = app.gfx;
  gfx.beat(cadence);
  // A hot phone should already be drawing less when the title race starts.
  if (!q.has('q') && (P.has('power') || P.has('gameMode'))) import('./platform/power.js').then(m => m.startPower(app)).catch(() => {});
  window.BK = { app, gfx, THREE, RACERS };
  if (P.has('graphicsLost')) import('./platform/graphics.js').then(m => m.watchGraphics(gfx.canvas)).catch(() => {});   // an app that can load the game again
  if (q.get('debug') === 'audio') {
    const tag = Object.assign(document.createElement('div'), { style: 'position:fixed;left:50%;bottom:4px;transform:translateX(-50%);z-index:99;font:600 12px system-ui;color:#fff;background:#000a;padding:2px 8px;border-radius:8px;pointer-events:none' });
    document.body.appendChild(tag);
    setInterval(() => { const a = app.audio; tag.textContent = `audio: ${a.ctx ? a.ctx.state : 'no context'} · session ${navigator.audioSession ? navigator.audioSession.type : (a.silent ? (a.silent.paused ? 'silent element paused' : 'silent element playing') : 'n/a')} · ${a.buffers.size} sounds · music ${a.musicId || 'none'}`; }, 300);
  }
  if (q.get('debug') === 'motion') {
    const tag = Object.assign(document.createElement('div'), { style: 'position:fixed;left:50%;bottom:4px;transform:translateX(-50%);z-index:99;font:600 12px system-ui;color:#fff;background:#000a;padding:2px 8px;border-radius:8px;pointer-events:none' });
    document.body.appendChild(tag);
    const { FLICK } = await import('./core/input.js');
    setInterval(() => { const m = app.input.motion, p = m.peak, n = v => Math.round(v); tag.textContent = `motion: ${m.enabled ? (m.available ? 'on' : 'no data') : 'off'} · turn ${n(p.turn)}/${FLICK.turn} · twist ${n(p.twist)}/${app.input.tilt.enabled ? FLICK.twistTilt : FLICK.twist} · jolt ${n(p.jolt)}/${FLICK.jolt} · flicks ${m.seq} (last ${m.dir < 0 ? 'left' : m.dir > 0 ? 'right' : 'flip'})`; }, 200);
  }
  Object.defineProperty(BK, 'session', { get: () => app.session }); Object.defineProperty(BK, 'race', { get: () => app.session?.race });

  if (q.get('view') === 'kart') {
    gfx.fixedScale = true; gfx.setSky('day');
    const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 2400), focus = new THREE.Vector3();
    gfx.setViews([{ camera: cam, rect: [0, 0, 1, 1], focus }]);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: 0x8fa3b8, roughness: 0.9 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; gfx.scene.add(ground);
    const ids = (q.get('r') || 'elon').split(',');
    BK.rigs = ids.map((id, i) => { const rig = buildKart(RACER_BY_ID[id]); rig.root.position.x = ((ids.length - 1) / 2 - i) * 2.7; gfx.scene.add(rig.root); return rig; });
    const st = BK.st = { az: +(q.get('az') || 0.6), el: +(q.get('el') || 0.28), dist: +(q.get('d') || 6.5), y: 0.9, spin: 0, x: 0 };
    let last = performance.now();
    const frame = now => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; st.az += st.spin * dt;
      cam.position.set(st.x + Math.sin(st.az) * Math.cos(st.el) * st.dist, st.y + Math.sin(st.el) * st.dist, Math.cos(st.az) * Math.cos(st.el) * st.dist);
      cam.lookAt(st.x, st.y, 0); focus.set(st.x, 0, 0); gfx.render(dt); requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    boot.done();
  } else if (q.get('track') || q.get('auto') || q.get('r') || q.get('fly')) {
    // development: straight into a race
    const start = () => {
      app.session?.dispose();
      app._lockLandscape(true);
      app.session = new RaceSession(app, {
        trackId: firstTrack, cc: +(q.get('cc') || 150), level: q.get('level') || 'normal',
        players: (q.get('r') || 'elon').split(',').map((racerId, i, a) => ({ racerId, device: a.length === 1 ? 'any' : ['kb1', 'kb2', 'pad0', 'pad1'][i] })),
        seed: q.get('seed') ? +q.get('seed') : undefined, auto: q.get('auto') === '1', intro: q.get('intro') !== '0', laps: q.get('laps') ? +q.get('laps') : undefined,
      });
      app.audio.music(app.session.def.music || app.session.def.id);
    };
    app.onRaceDone = () => setTimeout(start, 5000);
    app.pause = () => { app.session.setPaused(!app.session.paused); app._lockLandscape(!app.session.paused); };
    app.onMenu = (action, device) => { if (action === 'pause' || action === 'back') app.pause(); if (action === 'confirm') app.session.skipIntro(); if (action === 'reset') app.rescue(app.playerFor(device)); };
    app.input.onMenu = (a, d) => app.onMenu(a, d);
    if (q.get('fly')) {
      const fly = BK.fly = { s: +(q.get('s') || 0), lat: 0, h: 5, back: 12, look: 22, top: q.get('fly') === 'top' };
      const P = new THREE.Vector3(), Q = new THREE.Vector3();
      app.afterUpdate = s => {
        const tr = s.race.track, cam = s.view.views[0].camera;
        for (const h of s.huds) h.setVisible(false);
        if (fly.top) { const b = tr.bounds, span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ); cam.position.set(b.cx, b.maxY + span * 0.95, b.cz + span * 0.35); cam.lookAt(b.cx, b.minY, b.cz); s.view.views[0].focus.set(b.cx, 0, b.cz); }
        else { tr.pointAt(fly.s - fly.back, fly.lat, P, fly.h); tr.pointAt(fly.s + fly.look, 0, Q, 1.2); cam.position.copy(P); cam.lookAt(Q); s.view.views[0].focus.copy(Q); }
        if (cam.fov !== 60) { cam.fov = 60; cam.updateProjectionMatrix(); }
      };
    }
    start();
    app.run();
    boot.done();
  } else {
    // Keep the opening art behind the menu on a cold GPU. No intervening still of a different track.
    const preview = (intoRoom || (P.native && ['phone', 'tablet'].includes(P.form))) && gfx.preview('assets/bridge-wide.webp', 'assets/bridge-portrait.webp');
    const up = intoRoom ? app.toRoom(intoRoom, scanned) : quick ? app.startQuick(firstTrack, firstGrid, racer?.id) : app.toTitle(firstGrid, firstTrack, gfx.prepareTitle());
    const title = app.menus.screen;
    if (P.native) app.audio.unlock();   // an app's sound needs no tap: the music comes with the title (a browser's waits for the first one)
    if (preview) {
      await Promise.race([up, preview.decode().catch(() => up)]);
      up.catch(error => console.error('Title race:', error));
    } else await up;
    boot.step(5);
    app.run();
    // ?go=: straight on to one place. The website's links say it (a room to share, a race with strangers), and so does
    // a page that has just reloaded itself for a new version (Online#_old), with the room to go back to.
    if (go) {
      q.delete('room');
      goTo(app, go);
      // a reload ended full screen, and only a tap may start it again: the first one does, as the title's would have
      if (matchMedia('(pointer: coarse)').matches && P.fullscreen.supported) addEventListener('pointerup', () => app.fullscreen(true), { once: true, capture: true });
    }
    // ?race=<track> and ?racer=<id> (its racers and tracks): choose a racer, then the race
    else if (!quick && !otherDestination && (race || racer)) {
      app.menus.reset('main');
      app.flow = { mode: 'vs', players: 1, devices: ['any'], track: race?.id };
      app.menus.open('racers', { player: 0, current: racer?.id });
    }
    for (const used of ['go', 'race', 'racer', 'quick', 'get', 'app']) q.delete(used);
    // The game's own address is /play, and the website is at / (ops/nginx/billionaire-kart.conf). A link that opened the
    // game at / (a room, a challenge, a track) takes the game's address, so a reload comes back to the game.
    history.replaceState(history.state, '', (location.pathname === '/' && P.mode !== 'bundled' && hasServer() ? '/play' : location.pathname) + (q.size ? `?${q}` : '') + location.hash);
    keepAddress(go?.room);
    playCard();
    app.comeBack(go || race || racer || (P.native && history.state?.bkLanguageLink));
    markAddress();
    startPaste(app);   // a friend's message, pasted, opens their room
    if (P.has('window')) import('./platform/quiet.js').then(m => { app.quiet = new m.Quiet(app); }).catch(() => {});   // an app on a computer: no drawing behind other windows
    if (P.has('menubar')) import('./platform/menubar.js').then(m => m.startMenubar(app)).catch(() => {});   // a desktop app's menu bar
    if (P.has('padLights') || P.has('padRumble')) import('./platform/pad-lights.js').then(m => m.startPadLights(app)).catch(() => {});
    if (P.has('cloudSave')) import('./platform/cloud.js').then(m => m.startCloud(app)).catch(() => {});   // one save on all of a player's devices
    if (P.has('backPreview')) import('./platform/back-preview.js').then(m => m.startBackPreview(app)).catch(() => {});   // Android's Back gesture
    // inside an app: the link it was opened with, and every one after (a browser reads its own address, as always)
    if (P.native) import('./platform/links.js').then(m => m.startLinks(app)).catch(() => {});
    /** What an app hears once the title is up, for its own menus and notices (docs/native/amendments-rooms.md). */
    const forApp = () => {
      if (P.has('rooms') && !app.online?.room) notify('room.state', { room: null });   // what it showed of an earlier one is over
      if (P.has('shortcuts')) import('./platform/shortcuts.js').then(m => m.startShortcuts(app)).catch(() => {});
    };
    // Lift the loading screen once the title has drawn.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      boot.done(theRest(), P.native ? () => app.titleUp(title) : null);
      if (P.native) forApp();
      track('boot', { ms: Math.round(performance.now()), scanned: !!scanned || undefined, quality: gfx.qualityName, ...loadTimes() });
      askApp();
    }));
  }
}
