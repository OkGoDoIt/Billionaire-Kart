/* The page with the Apple TV app's own controller filter (apps/apple/TV/Sources/pads.js) in front of it, and stand-in
   controllers behind that, as WebKit lists them: the Siri Remote first, with an empty mapping, then the real ones.
     - the remote is never a controller: one click on the title is one step, and in a race the gas is automatic;
     - a remote alone gets tricks by themselves and the steering help (none in a time trial), and a controller ends both;
     - four controllers beside the remote are Controllers 1 to 4, the last one works the menus, one that leaves frees its
       place, and the next one takes it;
     - a thumb sliding on the remote steers when Options says so (remote.steer), and an edge pressed then also drifts;
     - pad.light: each player's number and color go to their own controller, and a controller nobody plays with has none.
   Called by tools/platform-check.mjs (--only tv for these alone). */
import { readFile } from 'node:fs/promises';

export async function appleTVCases({ open, ok, wait, posts, racing, clean, root }) {
  const filter = await readFile(`${root}/apps/apple/TV/Sources/pads.js`, 'utf8');
  const standIns = () => {
    const pad = (index, id, mapping) => ({ index, id, mapping, connected: true, timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: mapping ? 17 : 16 }, () => ({ pressed: false, touched: false, value: 0 })) });
    const list = window.__gps = [pad(0, 'Siri Remote Gamepad', '')];
    delete navigator.getGamepads;
    Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: () => list.slice() });
    const tell = (type, gamepad) => dispatchEvent(Object.assign(new Event(type), { gamepad }));
    window.__come = (index, id) => { list[index] = pad(index, id, 'standard'); tell('gamepadconnected', list[index]); };
    window.__leave = index => { const gp = list[index]; gp.connected = false; list[index] = null; tell('gamepaddisconnected', gp); };
    window.__press = async (index, button, ms = 120) => { const b = list[index].buttons[button]; b.pressed = true; b.value = 1; await new Promise(r => setTimeout(r, ms)); for (let n = 0; n < 4; n++) await new Promise(r => requestAnimationFrame(r)); b.pressed = false; b.value = 0; };
    // a click of the remote as the app sends it: the key, while WebKit shows its button down
    window.__click = async (key = 'Enter', button = 0) => { const e = t => dispatchEvent(new KeyboardEvent(t, { key, code: '', bubbles: true })); e('keydown'); await window.__press(0, button); e('keyup'); };
  };
  const c = await open({ shell: { form: 'tv', platform: 'tvos', os: 'tvos', caps: ['store', 'insets', 'keepAwake', 'padRumble', 'padLights', 'remoteSteer'] },
    route: async ctx => { await ctx.addInitScript(standIns); await ctx.addInitScript({ content: filter }); } });
  const { page } = c, pads = () => page.evaluate(() => BK.app.input.pads().join());
  const help = () => page.evaluate(() => { const k = BK.app.session.race.players[0]; return { gas: BK.app.inputs[0].throttle, trick: k.autoTrick, steer: k.assist.steer || 0, alone: BK.app.input.remoteAlone() }; });

  // the remote
  await page.evaluate(() => window.__click()); await wait(page, 500);
  ok(await page.evaluate(() => BK.app.menus.screen.spec.name) === 'main' && await pads() === '' && await page.evaluate(() => !BK.app.input.hasPad()),
    'Apple TV: one click of the remote leaves the title and chooses nothing on the main menu; the remote is no controller');
  const start = () => page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, racers: ['elon'], devices: ['any'], cc: 100, level: 'normal' }; A.startSingle('silicon-valley'); });
  await start(); await racing(page); await wait(page, 300);
  let h = await help();
  ok(h.alone && h.gas === 1 && h.trick === true && h.steer === 1, 'Apple TV: with the remote alone the gas and the tricks are automatic, and the steering help is on: ' + JSON.stringify(h));
  const trial = await page.evaluate(async () => { const s = BK.app.session, was = s.config.mode; s.config.mode = 'timetrial'; for (let n = 0; n < 3; n++) await new Promise(r => requestAnimationFrame(r)); const v = s.race.players[0].assist.steer; s.config.mode = was; return v; });
  ok(trial === 0, 'Apple TV: no steering help in a time trial');
  // a phone that plays as a controller: the remote is not alone while somebody is at it, and is again once it has dropped out
  const phone = await page.evaluate(async () => {
    const A = BK.app, { Phones } = await import('/src/pad/screen.js'), p = new Phones(A), says = [];
    const look = async () => { for (let n = 0; n < 4; n++) await new Promise(r => requestAnimationFrame(r)); const k = A.session.race.players[0]; says.push([A.input.remoteAlone(), k.autoTrick, A.inputs[0].throttle].join(' ')); };
    A.input.phones = p; p._joined(0, true); const seat = p.seats[0]; A.input.lastDevice = seat.device;
    seat.now = { steer: 0, throttle: 0.5, brake: 0, flags: 0, presses: [] };   // (no flag: this phone is flicked for tricks)
    const here = setInterval(() => { seat.silent = 0; }, 5); await look(); clearInterval(here);
    seat.silent = 60; A.input.lastDevice = 'kb'; await look();
    A.input.phones = null; return says;
  });
  ok(phone.join() === 'false false 0.5,true true 1', 'Apple TV: a phone in somebody\'s hands keeps its own gas and tricks; once it has dropped out, the remote alone has the help: ' + phone.join());
  // a thumb that steers: only when Options says so, and a press on the edge drifts
  const thumb = await page.evaluate(async () => {
    const A = BK.app, frames = async () => { for (let n = 0; n < 4; n++) await new Promise(r => requestAnimationFrame(r)); }, asked = () => window.__posts.filter(m => m.cmd === 'remote.steer').map(m => m.args.on).join();
    const move = async x => { window.__deliver({ v: 1, ev: 'remote.steer', data: { x } }); await new Promise(r => setTimeout(r, 30)); await frames(); return Math.round(A.inputs[0].steer * 100) / 100; };
    const off = await move(0.4) + ' ' + asked(); A.save.settings.remoteSteer = 'slide'; await frames();
    const on = await move(0.4) + ' ' + asked(), e = t => dispatchEvent(new KeyboardEvent(t, { key: 'ArrowLeft', code: '', bubbles: true }));
    e('keydown'); await new Promise(r => setTimeout(r, 500)); await frames(); const edge = A.inputs[0].steer + ' ' + A.inputs[0].drift; e('keyup');
    A.save.settings.remoteSteer = 'press'; await frames(); await new Promise(r => setTimeout(r, 400)); await frames();
    return [off, on, edge, A.inputs[0].steer + ' ' + asked()];
  });
  ok(JSON.stringify(thumb) === JSON.stringify(['0 ', '0.4 true', '-1 true', '0 true,false']), 'Apple TV: a thumb on the remote steers only where Options says so, and a press on its edge then steers hard and drifts: ' + JSON.stringify(thumb));
  await page.evaluate(() => window.__come(1, 'Xbox Wireless Controller Extended Gamepad')); await wait(page, 500);
  h = await help();
  ok(await pads() === 'pad0' && !h.alone && h.gas === 0 && !h.trick && !h.steer, 'Apple TV: a controller is Controller 1 beside the remote, and the help of a remote alone ends: ' + JSON.stringify(h));

  // five places
  await page.evaluate(() => { for (let i = 2; i < 5; i++) window.__come(i, 'Xbox Wireless Controller Extended Gamepad'); window.__deliver({ v: 1, ev: 'pads.changed', data: { pads: [0, 1, 2, 3].map(slot => ({ slot, name: 'Xbox Wireless Controller', vendor: null, product: null, rumble: true, family: 'xb' })) } }); }); await wait(page, 400);
  ok(await pads() === 'pad0,pad1,pad2,pad3' && await page.evaluate(() => navigator.getGamepads().every((g, i) => g.index === i)), 'Apple TV: four controllers beside the remote are Controllers 1 to 4');
  const before = await page.evaluate(async () => { BK.app.pause(); await new Promise(r => setTimeout(r, 900)); return BK.app.menus.screen?.spec.name; });
  const said = await page.evaluate(async () => { const got = [], on = BK.app.input.onMenu; BK.app.input.onMenu = (a, d) => { got.push(a + ' ' + d); }; await window.__press(4, 13); await window.__click('ArrowDown', 13); BK.app.input.onMenu = on; return got; });
  ok(before === 'pause' && said.join() === 'down pad3,down kb', 'Apple TV: the fourth controller works the menus, and so does the remote, each press once: ' + said.join());
  const gone = await page.evaluate(async () => { window.__leave(2); await new Promise(r => setTimeout(r, 200)); const a = BK.app.input.pads().join(); window.__come(2, 'DualSense Wireless Controller Extended Gamepad'); await new Promise(r => setTimeout(r, 300)); return a + ' ' + BK.app.input.pads().join() + ' ' + navigator.getGamepads()[1].id; });
  ok(gone === 'pad0,pad2,pad3 pad0,pad1,pad2,pad3 DualSense Wireless Controller Extended Gamepad', 'Apple TV: a controller that leaves frees its place, the others keep theirs, and the next one takes it: ' + gone);

  // lights: Player 1 on the second controller, Player 2 on a phone, Player 3 on the first controller
  await page.evaluate(() => BK.app.quitToMenu());
  await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 30000 });
  await page.evaluate(() => { window.__mark = window.__posts.length; BK.app.flow = { mode: 'vs', players: 3, racers: ['elon', 'sam', 'mark'], devices: ['pad1', 'phone0', 'pad0'] }; window.__deliver({ v: 1, ev: 'pads.changed', data: { pads: ['Xbox Wireless Controller', 'DualSense Wireless Controller', 'Xbox Wireless Controller', 'Xbox Wireless Controller'].map((name, slot) => ({ slot, name, vendor: null, product: null, rumble: true, family: 'xb' })) } }); });
  await wait(page, 900);
  const lights = (await posts(page)).slice(await page.evaluate(() => window.__mark)).filter(m => m.cmd === 'pad.light').map(m => m.args).sort((a, b) => a.slot - b.slot);
  ok(JSON.stringify(lights) === JSON.stringify([{ slot: 0, player: 3, color: '#ffd23c' }, { slot: 1, player: 1, color: '#ff4d6d' }, { slot: 2, player: null, color: null }, { slot: 3, player: null, color: null }]),
    'pad.light: each controller gets its own player\'s number and color, once, and an unused one none: ' + JSON.stringify(lights));
  await clean(c, 'Apple TV');
}
