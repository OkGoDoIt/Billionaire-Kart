/* A controller that keeps playing until reset models the reported stuck motor.
   Then (in a second process, as the page would see it inside an app) a fake app that offers 'padRumble' and
   'haptics': pads the app maps rumble through pad.rumble with the game's own numbers and stop with pad.stop, a pad it
   does not know keeps the browser's rumble, and a touch player's race moments become haptic.play effects within the
   rate limit, never in the title's attract race, and not at all with Vibration off. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const events = new EventTarget();
globalThis.addEventListener = events.addEventListener.bind(events);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

if (!process.argv.includes('--app')) {
  const { Input } = await import('../src/core/input.js');
  const { RaceSession } = await import('../src/game/session.js');
  const first = { active: false, playEffect(_, fx) { this.active = !!fx.strongMagnitude; }, reset() { this.active = false; } };
  const second = { active: false, playEffect: first.playEffect };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [first, second].map(vibrationActuator => ({ vibrationActuator })) } });
  const input = new Input();
  input.assign = ['pad0', 'pad1'];
  const run = (pad, strong = 1, weak = 1, ms = 150) => input.rumblePad(pad, pad, strong, weak, ms);
  run(0, 1, 1, 10);
  run(0, 1, 1, 50);
  run(1, 1, 1, 10);
  await wait(22);
  assert.equal(first.active, true);
  assert.equal(second.active, false);
  await wait(50);
  assert.equal(first.active, false);
  // a bump must not end the hit that it comes with, and has its turn once the hit is over
  run(0, 1, 1, 60); first.playEffect(0, { strongMagnitude: 0 });
  run(0, 0.4, 0.3, 200); assert.equal(first.active, false, 'a weaker effect leaves a stronger one alone');
  run(0, 1, 0.8, 30); assert.equal(first.active, true, 'one as strong takes its place');
  await wait(45); assert.equal(first.active, false);
  run(0, 0.4, 0.3, 200); assert.equal(first.active, true, 'and afterwards the weaker one is felt');
  input.stopRumble();
  // playing alone, only the controller in use: not the one on the table, and none for the keyboard
  input.assign = ['any'];
  for (const [last, on] of [['kb', null], ['pad1', 'pad1'], ['pad0', 'pad0'], ['pad5', null], ['touch', null]]) { input.lastDevice = last; assert.equal(input.feltOn(0), on, `last used: ${last}`); }
  input.touch.active = true;
  for (const [last, on] of [['kb', 'touch'], ['pad1', 'pad1'], ['pad5', 'touch'], ['touch', 'touch']]) { input.lastDevice = last; assert.equal(input.feltOn(0), on, `on a touch screen, last used: ${last}`); }
  input.touch.active = false; input.assign = ['pad0', 'pad1'];
  run(0);
  run(1);
  input.stopRumble(0);
  assert.equal(first.active, false);
  assert.equal(second.active, true);
  events.dispatchEvent(new Event('blur'));
  run(0); assert.equal(first.active, false); assert.equal(second.active, false);
  events.dispatchEvent(new Event('pointerdown'));
  run(0); assert.equal(first.active, true, 'a web view that never hears of its focus again rumbles once it is used');
  input.stopRumble();
  const session = { app: { input }, huds: [], guides: [], view: { dispose() {} } };
  for (const stop of [() => RaceSession.prototype.setPaused.call(session, true), () => RaceSession.prototype.dispose.call(session), () => events.dispatchEvent(new Event('pagehide')), () => events.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: { index: 0 } }))]) {
    run(0); assert.equal(first.active, true); stop(); assert.equal(first.active, false);
  }
  // Vibration off (settings.rumble false): nothing plays
  input.rumbleOn = () => false; run(0); assert.equal(first.active, false); input.rumbleOn = null;
  // the app's half, in its own process (the bridge reads window.BKShell once, when it is first imported)
  const app = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--app'], { stdio: 'inherit' });
  if (app.status !== 0) process.exit(app.status || 1);
  console.log('rumble-check: ok');
} else {
  /* ---------- inside an app ---------- */
  const posts = [];
  let sink = null;
  globalThis.window = globalThis;
  window.BKShell = { v: 1, platform: 'ios', os: 'ios', form: 'phone', store: 'dev', shellVersion: '1.0.0', shellBuild: '1', caps: ['store', 'padRumble', 'haptics'], mode: 'live',
    liveOrigin: 'http://localhost', liveAvailable: false, bundledBuild: '0'.repeat(40), launchUrl: null, save: {}, post: t => posts.push(JSON.parse(t)), listen: fn => { sink = fn; } };
  const deliver = (ev, data) => sink(JSON.stringify({ v: 1, ev, data }));
  const vibrated = [], played = [];
  const actuator = { playEffect: (_, fx) => played.push(fx), reset() { played.push('reset'); } };
  const XB = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', PS = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
  let gamepads = [{ index: 0, id: XB, connected: true }, { index: 1, id: PS, connected: true }, { index: 2, id: 'Some Arcade Stick', connected: true, vibrationActuator: actuator }];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'node', getGamepads: () => gamepads, vibrate: ms => vibrated.push(ms) } });   // userAgent: src/render/textures.js reads it when the session module loads
  const { Input } = await import('../src/core/input.js');
  const { Haptics, nativePadFor, canVibrate, motors } = await import('../src/platform/haptics.js');
  const { notePad } = await import('../src/platform/device.js');
  const { RaceSession } = await import('../src/game/session.js');
  deliver('pads.changed', { pads: [
    { slot: 0, name: 'Xbox Wireless Controller', vendor: '045e', product: '0b13', rumble: true, family: 'xb' },
    { slot: 1, name: 'DualSense Wireless Controller', vendor: '054c', product: '0ce6', rumble: true, family: 'ps' },
  ] });
  const cmds = name => posts.filter(m => m.cmd === name).map(m => m.args);
  const clear = () => { posts.length = 0; played.length = 0; vibrated.length = 0; };

  const input = new Input();
  input.assign = ['pad0', 'pad1', 'pad2'];
  // the numbers of 6.3, through the session's own calls: a tumble for player 1, a tier 3 mini-turbo for player 2
  const settings = { rumble: true };
  const app = { input, save: { settings }, attract: false, session: null };
  const { NetRace } = await import('../src/net/netrace.js');
  // Lost seat bindings on a reload must not invent keyboards for an app without one.
  {
    const members = [{ id: 'a' }, { id: 'b', device: 'a', local: 'p2' }];
    const slots = members.map(({ id }, slot) => ({ slot, member: id, device: 'a', racer: 'r' + slot }));
    const room = { unified: true, members, race: { slots, startAt: 0 } };
    const recover = devices => {
      const config = { net: { room, me: 'a', NetRace, devices, conn: { now: () => 0 } } };
      RaceSession.prototype._onlineConfig.call({ app }, config);
      return config.players.map(p => p.device);
    };
    assert.deepEqual(recover(), ['touch', 'pad0']);
    window.BKShell.form = 'tv';
    assert.deepEqual(recover(), ['pad0', 'pad1']);
    assert.deepEqual(recover(new Map([['p2', 'pad0']])), ['pad1', 'pad0']);
    window.BKShell.form = 'phone';
  }
  app.haptics = new Haptics(app);
  const kart = (p, extra = {}) => ({ playerIndex: p, isPlayer: true, finished: false, ...extra });
  const karts = [kart(0), kart(1), kart(2)];
  const hud = { onKartEvent() {}, feed() {}, talk() {}, countdown() {}, banner() {} };
  const fake = { app, config: {}, tally: null, hudOf: new Map(karts.map(k => [k, hud])), guides: [], autopilots: null, menuOpen: false, routeCues: null, race: { time: 0, order: [], laps: 3, karts }, def: {}, huds: [hud], _hitStop() {}, _slowMo() {} };
  app.session = fake;
  // A remote driver can occupy a pane without owning any local input.
  {
    const { RACERS } = await import('../src/content/racers.js');
    const guest = kart(-1, { isPlayer: false, human: true, racer: RACERS[0], x: 1, z: 0 });
    const rival = kart(-1, { isPlayer: false, racer: RACERS[1], x: 3, z: 0 });
    const local = kart(0, { racer: RACERS[2], x: 10, z: 0 });
    const warnings = [], feed = [], speakers = [], effects = [];
    const effect = () => effects.push('unexpected local effect');
    const screen = { ...hud, kart: guest, onKartEvent: e => warnings.push(e.type), feed: line => feed.push(line), talk: r => speakers.push(r) };
    const s = Object.assign(Object.create(RaceSession.prototype), fake, {
      app: { input: { rumblePad: effect, stopRumble: effect }, haptics: { kart: effect, race() {} } },
      race: { ...fake.race, karts: [guest, local, rival], players: [local] }, names: new Map(),
      huds: [screen, hud], hudOf: new Map([[guest, screen], [local, hud]]), who: k => ({ first: k.racer.name }),
      _hitStop: effect, _slowMo: effect,
    });
    s._onEvent('race', { type: 'count', data: 3 });
    assert.deepEqual(speakers, [rival.racer], 'no driver should greet themselves on the grid');
    s._onEvent('race', { type: 'blueArrive', data: { target: guest, shot: {} } });
    s._onEvent('race', { type: 'steal', data: { by: guest, from: local, id: 'boost' } });
    s._onEvent('race', { type: 'kartHit', data: { by: guest, victim: local, with: 'tweet' } });
    assert.ok(screen.suitNotice && feed.length === 3, 'shared pane receives the suit, theft, and hit');
    // Remote progress comes from snapshots, so no local kart crosses the stripe.
    const net = Object.assign(Object.create(NetRace.prototype), { race: s.race, shared: new Set([guest]) });
    guest.emit = (type, data) => s._onEvent('kart', { type, data }, guest);
    net._events(guest, { lap: 2 }, null);
    net._events(guest, { lap: 3 }, { lap: 2 });
    net._events(guest, { lap: 3 }, { lap: 3 });
    net._events(guest, { lap: 4, finished: true }, { lap: 3 });
    for (const e of [{ type: 'incoming' }, { type: 'hit', data: { kind: 'tumble' } }, { type: 'finish' }]) s._onEvent('kart', e, guest);
    assert.deepEqual(warnings, ['lap', 'incoming', 'hit', 'finish']);
    assert.deepEqual(effects, [], 'a guest cannot vibrate or stop a local controller');
  }
  assert.equal(typeof input.rumbleOn, 'function', 'the Vibration setting reaches the controllers (set once by app.haptics)');
  const ev = (k, type, data) => RaceSession.prototype._onEvent.call(fake, 'kart', { type, data }, k);
  ev(karts[0], 'hit', { kind: 'tumble' });
  ev(karts[1], 'miniTurbo', 3);
  ev(karts[2], 'wall', { v: 7, side: 0, hard: false });
  assert.deepEqual(cmds('pad.rumble'), [{ slot: 0, strong: 1, weak: 1, ms: 520 }, { slot: 1, strong: 0.65, weak: 0.5, ms: 210 }], 'pad.rumble carries the mapped slot and the 6.3 numbers');
  assert.deepEqual(played, [{ duration: 140, strongMagnitude: 0.5, weakMagnitude: 0.3 }], 'a pad the app does not know keeps the browser rumble');
  assert.equal(cmds('haptic.play').length, 0, 'controller players get no device haptics');
  // the same moments as on a phone, and nothing a phone does not get
  input.stopRumble(); clear();
  for (const [type, data] of [['itemReady', 'banana'], ['incoming', {}], ['finish', 1], ['boost', 'mini'], ['boost', 'trick'], ['coin', 1], ['lap', 2], ['driftStart', 1]]) { ev(karts[0], type, data); input.stopRumble(0); }
  RaceSession.prototype._onEvent.call({ ...fake, _poleSpoke: true }, 'race', { type: 'count', data: 3 }); input.stopRumble();
  assert.deepEqual(cmds('pad.rumble').map(a => [a.slot, a.ms]), [[0, 120], [0, 180], [0, 450], [0, 100], [1, 100]], 'an item, a warning, the finish, and the countdown are felt on controllers too: ' + JSON.stringify(cmds('pad.rumble')));
  for (const fx of ['count', 'go', 'itemGet', 'spark', 'turbo', 'boost', 'bump', 'wall', 'land', 'hit', 'warning', 'finish']) for (const k of [0, 0.5, 1]) {
    const [strong, weak, ms] = motors(fx, k);
    assert.ok(ms >= 100 && ms <= 600 && Math.max(strong, weak) >= 0.35 && strong <= 1 && weak <= 1, `${fx} at ${k} can be felt on a controller, and is no more than one`);
  }
  assert.ok(motors('bump', 1)[0] > motors('bump', 0)[0] && motors('hit', 0.4)[0] < motors('hit', 0.7)[0], 'harder is stronger');
  assert.equal(motors('uiMove'), null, 'menus never rumble a controller');
  // stops: pause, dispose, pagehide, blur
  for (const [name, stop] of [['pause', () => RaceSession.prototype.setPaused.call({ ...fake, paused: false }, true)], ['dispose', () => RaceSession.prototype.dispose.call({ ...fake, after: null, net: null, board: null, touch: null, huds: [], view: { dispose() {} }, tally: null })],
    ['pagehide', () => events.dispatchEvent(new Event('pagehide'))], ['blur', () => events.dispatchEvent(new Event('blur'))]]) {
    clear(); input.rumblePad(0, 0, 1, 1, 400); input.rumblePad(1, 1, 0.4, 0.3, 400); stop();
    assert.deepEqual(cmds('pad.stop').map(a => a.slot).sort(), [0, 1], `${name} stops every pad the app rumbles`);
    events.dispatchEvent(new Event('focus'));
  }
  // a pad that disconnects is stopped
  clear(); input.rumblePad(1, 1, 0.4, 0.3, 400); events.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: { index: 1 } }));
  assert.deepEqual(cmds('pad.stop'), [{ slot: 1 }], 'a disconnected pad is stopped');
  // Vibration off: no pad.rumble, no actuator
  clear(); settings.rumble = false; ev(karts[0], 'hit', { kind: 'spin' }); ev(karts[2], 'hit', { kind: 'spin' }); input.rumblePad(0, 0, 1, 1, 100);
  assert.equal(cmds('pad.rumble').length + played.length, 0, 'Vibration off: no rumble at all');
  settings.rumble = true;
  // matching: two identical pads map by slot; a third with the same name and no slot of its own is not guessed
  deliver('pads.changed', { pads: [{ slot: 0, name: 'Xbox Wireless Controller', vendor: '045e', product: '0b13', rumble: true }, { slot: 1, name: 'Xbox Wireless Controller', vendor: '045e', product: '0b13', rumble: true }] });
  gamepads = [{ index: 0, id: XB, connected: true }, { index: 1, id: XB, connected: true }, { index: 2, id: XB, connected: true }];
  assert.equal(nativePadFor(0, XB)?.slot, 0); assert.equal(nativePadFor(1, XB)?.slot, 1); assert.equal(nativePadFor(2, XB), null, 'two pads of that name: never the wrong one');
  // one pad each side, names that do not match: that one
  deliver('pads.changed', { pads: [{ slot: 0, name: 'Game Controller', vendor: null, product: null, rumble: true }] });
  gamepads = [{ index: 0, id: 'Some Pad', connected: true }];
  assert.equal(nativePadFor(0, 'Some Pad')?.slot, 0, 'exactly one pad on each side: that one');
  assert.equal(canVibrate(), true);

  // ---------- the phone itself: a touch player in a race ----------
  clear();
  input.assign = ['any']; input.touch.active = true;
  gamepads = [];
  const me = kart(0), solo = Object.assign(Object.create(RaceSession.prototype), fake, { hudOf: new Map([[me, hud]]), race: { ...fake.race, karts: [me] } });
  app.session = solo;
  const kev = (type, data, k = me) => solo._onEvent('kart', { type, data }, k);
  const rev = (type, data) => solo._onEvent('race', { type, data });
  rev('count', 3); rev('count', 2); rev('count', 1); rev('go');
  kev('itemReady', 'banana'); kev('driftTier', 2); kev('miniTurbo', 3); kev('boost', 'mini'); kev('boost', 'pad'); kev('bump', { v: 5 });
  kev('wall', { v: 14, side: 0, hard: true }); kev('land', 13.5); kev('land', 8); kev('hit', { kind: 'spin' }); kev('incoming', {}); rev('blueStrike', { target: me });
  kev('coin', 1); kev('lap', 2);
  kev('finish', 1);
  const fx = cmds('haptic.play');
  assert.deepEqual(fx, [
    { fx: 'count', k: 0.4 }, { fx: 'count', k: 0.4 }, { fx: 'count', k: 0.4 }, { fx: 'go', k: 1 },
    { fx: 'itemGet', k: 0.6 }, { fx: 'spark', k: 0.67 }, { fx: 'turbo', k: 1 }, { fx: 'boost', k: 0.6 }, { fx: 'bump', k: 0.5 },
    { fx: 'wall', k: 1, hard: true }, { fx: 'land', k: 0.5 }, { fx: 'hit', k: 0.7 }, { fx: 'warning', k: 0.5 }, { fx: 'warning', k: 1 },
    { fx: 'finish', k: 1 },
  ], 'a touch player\'s race moments as named effects: ' + JSON.stringify(fx));
  assert.deepEqual(vibrated, [], 'with the app\'s haptics the browser does not buzz as well');
  // the touch controls' tap
  clear(); for (const kind of ['gas', 'item', 'gas', 'brake']) app.haptics.control(kind);
  assert.deepEqual(cmds('haptic.play'), [{ fx: 'tap', k: 0.5 }, { fx: 'spark', k: 1 }, { fx: 'tap', k: 0.5 }, { fx: 'bump', k: 0.5 }], 'the gas, an item, and the brake each feel like themselves');
  // a controller in use: that one, and the phone stays still. One with no motors, in a grip around the phone: the phone
  gamepads = [{ index: 0, id: XB, connected: true, vibrationActuator: { playEffect: (_, fx) => { played.push(fx); return Promise.resolve(); } } }]; input.lastDevice = 'pad0';
  deliver('pads.changed', { pads: [{ slot: 0, name: 'Xbox Wireless Controller', vendor: '045e', product: '0b13', rumble: true }] });
  clear(); kev('hit', { kind: 'spin' }); assert.deepEqual([cmds('pad.rumble').length, cmds('haptic.play').length], [1, 0], 'the controller in use, not the phone as well'); input.stopRumble();
  gamepads = [{ index: 0, id: 'Backbone One', connected: true }]; deliver('pads.changed', { pads: [{ slot: 0, name: 'Backbone One', vendor: null, product: null, rumble: false }] });
  clear(); kev('hit', { kind: 'spin' }); assert.deepEqual([cmds('pad.rumble').length, cmds('haptic.play').map(a => a.fx)], [0, ['hit']], 'a grip without motors: the phone in it');
  gamepads = []; input.lastDevice = 'touch';
  // a device effect still playing is stopped with the pads (pause, blur, pagehide, quit), once; finish (one player) does not cut it
  clear(); input.stopRumble(0); assert.equal(cmds('haptic.stop').length, 0, 'one player\'s stop leaves the device effect');
  input.stopRumble(); input.stopRumble(); events.dispatchEvent(new Event('blur')); events.dispatchEvent(new Event('focus'));
  assert.deepEqual(cmds('haptic.stop'), [{}], 'haptic.stop once after an effect, not again while nothing plays');
  clear(); kev('bump', { v: 5 }); RaceSession.prototype.setPaused.call({ ...solo, paused: false }, true);
  assert.deepEqual(cmds('haptic.stop'), [{}], 'pausing stops the device effect');
  // menu moments: only for a player on the touch screen (a phone with nothing else used yet), never after a controller
  clear(); app.haptics.ui('uiMove'); app.haptics.ui('uiConfirm'); app.haptics.ui('uiBack');
  assert.deepEqual(cmds('haptic.play').map(a => a.fx), ['uiMove', 'uiConfirm', 'uiBack'], 'menu moments on touch');
  clear(); notePad(); app.haptics.ui('uiMove'); app.haptics.ui('uiConfirm'); app.haptics.ui('uiBack');
  assert.deepEqual(cmds('haptic.play').map(a => a.fx), [], 'menu moments are not felt when the menus are driven by a controller');
  // rate limit: a burst of 100 moments sends at most 30 in a second
  await wait(1100); clear();
  for (let i = 0; i < 100; i++) kev('bump', { v: 10 });
  assert.equal(cmds('haptic.play').length, 30, 'at most 30 haptic.play a second');
  // Vibration off, the attract race, an autopilot, a keyboard player: nothing
  await wait(1100); clear();
  settings.rumble = false; kev('hit', { kind: 'tumble' }); rev('go'); app.haptics.control('gas'); settings.rumble = true;
  solo.config = { quiet: true }; kev('hit', { kind: 'tumble' }); rev('go');
  solo.config = { auto: true }; kev('hit', { kind: 'tumble' }); rev('go');
  solo.config = {}; input.touch.active = false; kev('hit', { kind: 'tumble' }); rev('go');
  assert.equal(cmds('haptic.play').length, 0, 'no haptics with Vibration off, in attract mode, on autopilot, or for a keyboard player');
  console.log('rumble-check (app): ok');
}
