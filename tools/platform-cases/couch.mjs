/* Playing on one screen, from the page's side (docs/native/amendments-couch.md): a cup that goes on after the game was
   closed, the controller screen inside a phone app, the names on keys and buttons, controllers that Steam shows twice,
   motors in the triggers, what is shared from a TV, a Steam Deck, and a computer, and text a Deck can show.
   Phones as controllers for real, with the server, are in tools/pad-check.mjs.
   Run by tools/platform-check.mjs (--only couch), which hands over its tools. */
export async function couchCases({ open, ok, posts, wait, toMain, clean, racing, KEY }) {
  const deliver = (page, ev, data) => page.evaluate(([ev, data]) => { if (data.url) data.url = data.url.replace('SITE', location.origin); window.__deliver({ v: 1, ev, data }); }, [ev, data]);
  const last = async (page, cmd) => (await posts(page)).filter(m => m.cmd === cmd).at(-1)?.args;
  const screen = page => page.evaluate(() => BK.app.menus.screen?.spec.name || null);
  const on = (page, name) => page.waitForFunction(n => BK.app.menus.screen?.spec.name === n, name, { timeout: 60000 }).then(() => true, () => false);
  const scene = page => page.waitForFunction(() => BK.app.session && !BK.app.attract && !BK.app.wipe.active, null, { timeout: 60000 });
  /** Pretend controllers: __pad(index, id, extra), __press(index, button). */
  const pads = () => {
    window.__pads = [];
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => window.__pads });
    window.__pad = (index, id, extra = {}) => { while (window.__pads.length < index) window.__pads.push(null); window.__pads[index] = { index, id, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), ...extra }; };
    window.__press = (i, n) => new Promise(done => { const set = on => { for (const k of [i].flat()) window.__pads[k].buttons[n] = { pressed: on, value: +on }; }; set(true); const frames = (k, fn) => (k ? requestAnimationFrame(() => frames(k - 1, fn)) : fn()); frames(4, () => { set(false); frames(4, done); }); });
  };
  const cup = (page, id, racers, devices) => page.evaluate(async ([id, racers, devices]) => {
    const { CUP_BY_ID } = await import('/src/content/cups.js'), A = BK.app; A.motionNeedsTap = false;
    A.flow = { mode: 'gp', players: racers.length, racers, devices, cc: 150, level: 'easy' }; A.startCup(CUP_BY_ID[id]);
  }, [id, racers, devices]);
  /** The race on screen, run to its end at once. */
  const runOut = async page => {
    await scene(page);
    await page.evaluate(async () => {
      const { AIDriver } = await import('/src/race/ai.js'), { makeRng } = await import('/src/core/util.js'), r = BK.race, ai = r.players.map((k, i) => new AIDriver(k, 'hard', makeRng(i + 1)));
      BK.app.session.skipIntro(); r.laps = 1;
      for (let i = 0; i < 60 * 400 && r.state !== 'done'; i++) { r.step(1 / 60, ai.map(a => (a.kart.finished ? undefined : a.think(1 / 60)))); for (const k of r.karts) k.events.length = 0; r.events.length = 0; }
    });
    await on(page, 'results');
  };
  const standings = page => page.evaluate(() => JSON.stringify(BK.app.cupStandings().map(s => [s.racer.id, s.points])));

  // a cup goes on after the game was closed, with the standings as they were
  {
    const c = await open({ shell: { form: 'tv', platform: 'android', os: 'android', caps: ['store', 'links', 'shortcuts'] }, init: pads }), { page } = c;
    await toMain(page);
    ok(await page.evaluate(() => !document.querySelector('.cup-on') && BK.app.continueCup() === false), 'cup: nothing to continue at first');
    await cup(page, 'seed', ['dario', 'bezos'], ['pad0', 'pad1']); await runOut(page);
    const was = await standings(page), grid = await page.evaluate(() => BK.app.gp.grid.join());
    ok(JSON.stringify((await last(page, 'shortcuts.state')).cup) === JSON.stringify({ title: 'Seed Round Cup', race: 2, races: 4 }), 'cup: the app hears what can be continued: ' + JSON.stringify(await last(page, 'shortcuts.state')));
    await page.evaluate(() => BK.app.gpNext()); await scene(page);
    const kept = await page.evaluate(() => window.__native['billionaire-kart-v2:cup'] && JSON.parse(window.__native['billionaire-kart-v2:cup'].v).index);
    ok(kept === 1, 'cup: the app holds it too, at the start of race 2');
    const copy = await page.evaluate(() => ({ ...localStorage }));
    await clean(c, 'cup, before');
    // A private cup on an offline TV. Only one controller is there when the game returns.
    const tv = { ...copy, [KEY + ':cup']: JSON.stringify({ ...JSON.parse(copy[KEY + ':cup']), privateSeats: [0, 1] }) };
    const d = await open({ shell: { form: 'tv', platform: 'android', os: 'android', caps: ['store', 'links', 'shortcuts'] }, init: pads, local: tv }), p = d.page;
    // On a cold TV the title DOM can exist before the game polls controller buttons.
    await p.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 120000 });
    await toMain(p);
    const words = await p.evaluate(() => document.querySelector('.cup-on')?.innerText.replace(/\s+/g, ' '));
    ok(/Continue cup Seed Round Cup · Race 2 of 4 · [1-8](st|nd|rd|th)$/i.test(words) && await p.evaluate(() => BK.app.menus.focusEl.classList.contains('cup-on')), 'cup: first on the main menu, and chosen: ' + words);
    await p.evaluate(() => { window.__pad(0, 'Xbox Wireless Controller'); }); await wait(p, 200);
    await p.evaluate(() => BK.app.menus.focusEl.click());
    ok(await on(p, 'join') && await p.evaluate(() => !BK.app.canPair() && BK.app.flow.devices.join() === 'pad0,' &&
      document.querySelector('.pj-foot .go')?.disabled === false), 'cup: one returning controller can start offline without the second player');
    await p.evaluate(() => { window.__pad(1, 'Xbox Wireless Controller'); }); await wait(p, 200);
    await p.evaluate(() => window.__press(1, 0)); await p.evaluate(() => window.__press(0, 9)); await scene(p);
    ok(await standings(p) === was && await p.evaluate(g => BK.app.gp.grid.join() === g && BK.app.gp.index === 1 && BK.race.players.map(k => k.racer.id).join() === 'dario,bezos' && BK.app.session.config.trackId === BK.app.gp.tracks[1], grid), 'cup: the same standings, rivals, and players, and race 2 from its grid');
    await p.evaluate(() => BK.app.quitToMenu()); await on(p, 'main');
    ok(await p.evaluate(() => !!document.querySelector('.cup-on')), 'cup: left for the menu after a race, it can still be continued');
    // with both there already, straight on; and after its last race the final standings end it
    await p.evaluate(() => { const c = JSON.parse(localStorage.getItem('billionaire-kart-v2:cup')); BK.app.continueCup(); window.__at = BK.app.menus.screen?.spec.name || null; }); await scene(p);
    ok(await p.evaluate(() => window.__at !== 'join'), 'cup: everybody is here: no questions');
    for (let i = 1; i < 4; i++) { await runOut(p); await p.evaluate(() => BK.app.gpNext()); if (i < 3) await scene(p); }
    ok(await on(p, 'cupResults') && (await last(p, 'shortcuts.state')).cup === null && await p.evaluate(() => BK.app.continueCup() === false), 'cup: over, it is gone');
    await cup(p, 'unicorn', ['elon'], ['any']); await scene(p); await p.evaluate(() => BK.app.quitToMenu()); await on(p, 'main');
    ok(await p.evaluate(() => !document.querySelector('.cup-on')), 'cup: one left in its first race is not offered');
    const broken = await p.evaluate(async () => {
      const key = 'billionaire-kart-v2:cup';
      localStorage.setItem(key, JSON.stringify({ cup: 'constructor', at: Date.now() }));
      const { keptCup } = await import('/src/game/resume.js?damaged');
      return keptCup() === null;
    });
    ok(broken, 'cup: an unknown cup name cannot interrupt startup');
    await clean(d, 'cup, after');

    // The same race 2, with the tablet itself as player 2. No phone pairing server on this visit.
    const key = KEY + ':cup', local = { ...copy, [key]: JSON.stringify({ ...JSON.parse(copy[key]), devices: ['pad0', 'touch'], privateSeats: [0, 2] }) };
    const tablet = await open({ phone: true, viewport: { width: 1024, height: 768 }, shell: { form: 'tablet', os: 'ipados' }, init: pads, local }), t = tablet.page;
    await t.waitForFunction(() => !document.getElementById('boot'), null, { timeout: 120000 });
    await t.locator('.screen-title').tap();
    await t.evaluate(() => window.__pad(0, 'Xbox Wireless Controller'));
    await t.locator('.cup-on').tap();
    ok(await on(t, 'join') && await t.evaluate(() => !BK.app.canPair() && !BK.app._phones && BK.app.flow.devices.join() === 'pad0,touch'), 'cup offline: a controller and touch keep their seats without opening phone pairing');
    // Player 2 used to be in seat 3, before another player left the cup.
    await t.locator('.pj-seat.in').nth(1).tap();
    await t.getByLabel('Your name', { exact: true }).fill('Jules');
    await t.locator('.ol-name-btn').tap();
    await t.waitForFunction(() => BK.app.menus.screen.spec.name === 'join');
    ok(await t.evaluate(() => BK.app.save.data.racerNames.private[2] === 'Jules' && BK.app.playerName(1) === 'Jules'), 'cup offline: edit the returning player’s private nickname in the original seat');
    const touch = t.locator('.pj-foot .small').first();
    await touch.tap();
    ok(await t.evaluate(() => BK.app.flow.devices.join() === 'pad0,'), 'cup offline: the touch player can sit out');
    await touch.tap();
    await t.locator('.pj-foot .go').tap(); await scene(t);
    ok(await standings(t) === was && await t.evaluate(() => BK.app.gp.index === 1 && BK.app.input.assign.join() === 'pad0,touch' && BK.app.session.touchIndex === 1 && !!BK.app.session.touch && BK.race.players.map(k => k.racer.id).join() === 'dario,bezos'), 'cup offline: race 2 resumes with the same standings and touch controls for player 2');
    await clean(tablet, 'offline tablet cup');

    const bad = await open({ local: { 'billionaire-kart-v2:cup': '{"cup":"seed","index":2,"at":' + Date.now() + ',"cc":100,"racers":["nobody"],"grid":[],"totals":{},"places":{}}' } }); await toMain(bad.page);
    ok(await bad.page.evaluate(() => !document.querySelector('.cup-on')), 'cup: a damaged one is not offered');
    await bad.page.evaluate(() => {
      const m = BK.app.menus;
      BK.app.flow = { mode: 'vs', players: 2 };
      m.open('join', { n: 2 }); m.handle('confirm', 'kb1'); m.handle('confirm', 'kb2');
      m.back(); m.open('join', { n: 2 });
    });
    await wait(bad.page, 600);
    ok(await screen(bad.page) === 'join' && await bad.page.evaluate(() => !BK.app.flow.devices), 'join: reopening before the old countdown ends does not start the wrong players');
    await clean(bad, 'damaged cup');
  }

  // The first native pairing shares one deadline across the controller module, stylesheet, and relay.
  {
    const c = await open({ phone: true, quiet: true, shell: { platform: 'android', os: 'android', caps: ['store', 'links'], mode: 'bundled', site: 'http://127.0.0.1:1' },
      route: ctx => ctx.clock.install() }), { page } = c;
    await toMain(page);
    await page.evaluate(() => {
      BK.app.menus.open('options');
      window.sockets = [];
      window.WebSocket = class {
        constructor() { sockets.push(this); this.readyState = 1; setTimeout(() => this.onopen(), 1); }
        send() {}
        close() { this.readyState = 3; }
      };
    });
    const openWithDelay = async path => {
      let release;
      const held = new Promise(resolve => { release = resolve; });
      await page.route(path, async r => { await held; await r.continue(); });
      const started = page.waitForRequest(path);
      await page.evaluate(() => BK.app.openPad('BCDF'));
      await started;
      return release;
    };
    const back = () => deliver(page, 'app.back', {});
    const free = () => page.evaluate(() => !BK.app.pad && !BK.app.ui.inert && !document.querySelector('.pad-over') && BK.app.menus.screen.spec.name === 'options');
    const releaseScript = await openWithDelay('**/src/pad/app.js');
    await page.clock.fastForward(700);
    ok(await page.evaluate(() => BK.app.note && !BK.app.ui.inert), 'pad: a delayed import leaves the menu visible with a pairing notice');
    await back(); releaseScript();
    await page.evaluate(() => import('/src/pad/app.js').then(() => {}));
    ok(await free() && await page.evaluate(() => !sockets.length && !BK.app.note), 'pad: Back during import cancels it even if the script arrives later');
    const releaseStyle = await openWithDelay('**/styles/pad.css');
    await page.clock.fastForward(10100);
    ok(await free() && await page.evaluate(() => !!BK.app.note), 'pad: a stalled stylesheet gives the menu back with an error');
    // The browser may share an in-flight stylesheet request across both links.
    await page.evaluate(() => BK.app.openPad('BCDF'));
    await page.clock.fastForward(6000); releaseStyle();
    await page.waitForFunction(() => sockets.length);
    await page.clock.fastForward(4200);
    ok(await page.evaluate(() => sockets.length === 1 && BKPad.state.why === 'timeout'), 'pad: late styles cannot reopen an old attempt, and the socket gets only the remaining time');
    await page.getByRole('button', { name: 'Try again' }).tap();
    await page.evaluate(() => {
      const reply = msg => sockets.at(-1).onmessage({ data: JSON.stringify(msg) });
      reply({ t: 'seat', code: 'BCDF', key: 'key', screen: true });
      reply({ t: 'fx', m: { roster: [['dario', 'Dario', '#123456']] } });
      reply({ t: 'game', m: { phase: 'menu', chosen: true, lead: true, nav: true, racer: 'dario', p: 1 } });
    });
    ok(await page.evaluate(() => sockets.length === 2 && !BKPad.state.pairing && !!document.querySelector('.pad-over .pad-keys')), 'pad: retry after a slow first load can drive the menu');
    await clean(c, 'pad startup');
  }

  // the controller screen inside a phone app: over the game, which stands still, and back to exactly where it was
  {
    const c = await open({ phone: true, quiet: true, shell: { platform: 'android', os: 'android', caps: ['store', 'links', 'haptics', 'keepAwake'], mode: 'bundled', site: 'http://127.0.0.1:1' } }), { page } = c;
    await toMain(page); await page.evaluate(() => { BK.app.menus.open('options'); BK.app.motionNeedsTap = false; });
    const at = () => page.evaluate(() => ({ screen: BK.app.menus.screen?.spec.name || null, stack: BK.app.menus.stack.map(s => s.name).join(), focus: BK.app.menus.focusEl?.textContent, paused: !!BK.app.session?.paused, t: BK.race.time, assign: BK.app.input.assign.join(), touch: BK.app.input.touch.active, over: !!document.querySelector('.pad-over'), hidden: document.getElementById('ui').style.visibility }));
    const before = await at();
    await deliver(page, 'link.open', { url: 'http://127.0.0.1:1/pad/#BCDF' });
    ok(await page.waitForFunction(() => document.querySelector('.pad-over .pad.plain .back'), null, { timeout: 20000 }).then(() => true, () => false), 'pad: a scanned code opens the controller screen inside the app');
    const t0 = await page.evaluate(() => BK.race.time); await wait(page, 500);
    ok((await last(page, 'app.state')).screen === 'pad' && await page.evaluate(t => BK.race.time === t, t0) && await page.evaluate(() => getComputedStyle(document.getElementById('ui')).visibility === 'hidden'), 'pad: the game under it stands still, hidden, and the app is told');
    await page.evaluate(() => { window.__menu = 0; const was = BK.app.onMenu.bind(BK.app); BK.app.onMenu = (...a) => { window.__menu++; return was(...a); }; }); await page.keyboard.press('Enter'); await page.keyboard.press('ArrowDown'); await wait(page, 200);
    ok(await page.evaluate(() => window.__menu === 0), 'pad: keys do not reach the menus under it');
    await deliver(page, 'app.back', {}); await wait(page, 300);
    const after = await at();
    ok(!after.over && after.hidden === '' && ['screen', 'stack', 'focus', 'assign', 'touch'].every(k => after[k] === before[k]) && (await last(page, 'app.state')).screen === 'options', 'pad: Back leads to exactly where the player was: ' + JSON.stringify(after));
    await page.evaluate(() => BK.app.menus.back());
    // from a race of their own: it is paused, and waits
    await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' }; A.startSingle('davos'); }); await scene(page); await page.evaluate(() => BK.app.session.skipIntro()); await racing(page);
    await page.evaluate(() => BK.app.openPad('BCDF')); await page.waitForFunction(() => document.querySelector('.pad-over .back'), null, { timeout: 20000 });
    const mid = await page.evaluate(() => [BK.app.session.paused, BK.race.time]); await wait(page, 400);
    await page.evaluate(() => document.querySelector('.pad-over .back').click()); await wait(page, 300);
    ok(mid[0] && await page.evaluate(t => BK.race.time === t && BK.app.session.paused && BK.app.menus.screen.spec.name === 'pause' && BK.app.input.touch.active, mid[1]), 'pad: a race of their own waits, paused, on the same step');
    await page.evaluate(() => BK.app.resume()); await wait(page, 500);
    ok(await page.evaluate(t => BK.race.time > t, mid[1]), 'pad: and goes on');
    ok(await page.evaluate(() => { BK.app.online = { room: { code: 'BCDF' } }; const no = BK.app.openPad('BCDF'); BK.app.online = null; return no === false && !BK.app.pad; }), 'pad: not over an online room');
    await clean(c, 'pad in the app');
  }

  // key names as they are printed, and controller names by their maker
  {
    const c = await open({ shell: { platform: 'macos', os: 'macos', form: 'desktop', caps: ['store', 'links'] }, init: pads }), { page } = c;
    await page.evaluate(() => { navigator.keyboard && Object.defineProperty(navigator, 'keyboard', { configurable: true, value: undefined }); });
    await deliver(page, 'keyboard.layout', { keys: { KeyW: 'z', KeyA: 'q', KeyZ: 'w', KeyQ: 'a', KeyM: ',', Digit2: 'é', Minus: 'ß', Bogus: 'x', KeyE: '\u0007' } }); await wait(page, 100);
    const names = await page.evaluate(async () => { const { keyName: n } = await import('/src/core/keyboard.js'); return ['KeyW', 'KeyA', 'KeyS', 'KeyZ', 'Digit2', 'Minus', 'KeyE', 'ArrowUp'].map(n).join(' '); });
    ok(names === 'Z Q S W 2 ß E ↑', 'keyboard.layout: the names printed on a French keyboard: ' + names);
    await page.evaluate(() => { BK.app.menus.reset('main'); BK.app.menus.open('howto'); }); await wait(page, 150);
    ok(await page.evaluate(() => /Accelerate\s*↑\s*Z/.test(document.querySelector('table.ctl').innerText.replace(/\s+/g, ' '))), 'How to play shows them');
    const named = {};
    for (const [what, id, family] of [['xbox', 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'], ['switch', 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)'], ['deck', 'Microsoft X-Box 360 pad 0 (STANDARD GAMEPAD Vendor: 28de Product: 11ff)', 'deck'], ['dualsense', 'Microsoft X-Box 360 pad 0 (STANDARD GAMEPAD Vendor: 28de Product: 11ff)', 'ps']]) {
      await page.evaluate(id => window.__pad(0, id), id); await deliver(page, 'pads.changed', { pads: family ? [{ slot: 0, name: 'Microsoft X-Box 360 pad 0', family }] : [] }); await wait(page, 150);
      // Check the first paint, before the input loop has a chance to repair the diagram.
      named[what] = await page.evaluate(() => {
        const M = BK.app.menus;
        M.reset('main'); M.open('pad');
        return [...document.querySelectorAll('.bind-name')].slice(0, 4).map(e => e.textContent).join() +
          ' ' + [...document.querySelectorAll('.pad-svg .tx')].map(e => e.textContent).join('');
      });
    }
    ok(named.xbox === 'A,B,RB,LB YXBA' && named.switch === 'B,A,R,L XYAB' && named.deck === 'A,B,R1,L1 YXBA' && named.dualsense.startsWith('Cross,Circle,R1,L1'), 'controllers: the names printed on each: ' + JSON.stringify(named));
    // Steam shows each controller twice: one press counts once, and only while its double is there
    await page.evaluate(() => { for (let i = 0; i < 8; i++) window.__pad(i, i % 2 ? 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)' : 'Microsoft X-Box 360 pad (STANDARD GAMEPAD Vendor: 28de Product: 11ff)'); }); await wait(page, 150);
    const seen = () => page.evaluate(() => BK.app.input.pads().join());
    ok(await seen() === 'pad0,pad1,pad2,pad3,pad4,pad5,pad6,pad7', 'eight controllers are read: ' + await seen());
    await deliver(page, 'pads.changed', { pads: [], hide: ['054C:0CE6'] }); await wait(page, 150);
    ok(await seen() === 'pad0,pad2,pad4,pad6', 'a controller that Steam doubles is left out: ' + await seen());
    ok(await page.evaluate(async () => { const M = BK.app.menus; M.reset('main'); await new Promise(r => setTimeout(r, 400)); const all = [...M.screen.el.querySelectorAll('[data-f]')], was = all.indexOf(M.focusEl); let moves = 0; const f = M._move.bind(M); M._move = d => { moves++; f(d); }; await window.__press([0, 1], 13); M._move = f; return moves === 1; }), 'one press of it moves the menu once');
    await page.evaluate(() => { for (const i of [0, 2, 4, 6]) window.__pads[i] = null; }); await wait(page, 150);
    ok(await seen() === 'pad1,pad3,pad5,pad7', 'with no double there, the real ones count: ' + await seen());
    await deliver(page, 'pads.changed', { pads: [], hide: ['28de:11ff'] }); await page.evaluate(() => window.__pad(0, 'Microsoft X-Box 360 pad (STANDARD GAMEPAD Vendor: 28de Product: 11ff)')); await wait(page, 150);
    ok(await seen() === 'pad1,pad3,pad5,pad7', 'and Steam’s is the one left out where the app says so: ' + await seen());
    await clean(c, 'names of keys and controllers');
  }

  // motors in the triggers: boost on the right, a wall and hard braking on the left, and others as they were
  {
    const c = await open({ init: pads }), { page } = c;
    const felt = await page.evaluate(async () => {
      const played = [[], []], act = (i, effects) => ({ effects, playEffect: async (type, o) => { if (o.duration) played[i].push([type, o.leftTrigger, o.rightTrigger, o.strongMagnitude]); }, reset: async () => {} });
      window.__pad(0, 'Xbox Wireless Controller', { vibrationActuator: act(0, ['dual-rumble', 'trigger-rumble']) }); window.__pad(1, 'DualSense', { vibrationActuator: act(1, ['dual-rumble']) });
      const I = BK.app.input; I.rumbleFocused = true; I.assign = ['pad0', 'pad1'];
      const all = [0, 1];
      for (const p of all) I.rumblePad(p, p, 0.25, 0.6, 30, { right: 0.6 }); await new Promise(r => setTimeout(r, 80));
      for (const p of all) I.rumblePad(p, p, 1, 0.3, 30, { left: 1 }); await new Promise(r => setTimeout(r, 80));
      for (const p of all) I.rumblePad(p, p, 1, 1, 30); await new Promise(r => setTimeout(r, 80));
      for (const p of all) I.rumblePad(p, p, 0, 0, 30, { left: 0.45 }, true);
      return played;
    });
    ok(JSON.stringify(felt) === JSON.stringify([[['trigger-rumble', 0, 0.6, 0.25], ['trigger-rumble', 1, 0, 1], ['dual-rumble', null, null, 1], ['trigger-rumble', 0.45, 0, 0]], [['dual-rumble', null, null, 0.25], ['dual-rumble', null, null, 1], ['dual-rumble', null, null, 1]]]), 'triggers: ' + JSON.stringify(felt));
    await clean(c, 'triggers');
  }

  // sharing a result: a computer can copy the picture, a TV and a Deck show the link for a phone, a phone shares as ever
  const results = page => page.evaluate(async () => {
    const { RACERS } = await import('/src/content/racers.js'), { TRACKS } = await import('/src/content/tracks.js'), A = BK.app; A.onlineState = 'ok';
    A.flow = { mode: 'vs', privatePlay: true, players: 1, racers: ['elon'], devices: ['any'], cc: 100 };
    const kart = { lapTimes: [40, 39, 41] }, rows = RACERS.slice(0, 8).map((racer, i) => ({ kart, racer, rank: i + 1, time: 120 + i, bestLap: 39, points: 0, isPlayer: !i, playerIndex: i ? -1 : 0, estimated: false, stats: {} }));
    A.menus.reset('results', { results: rows, gp: null, track: TRACKS[0], records: null, best: 1 });
    return [...document.querySelectorAll('.foot .btn')].map(b => b.textContent);
  });
  {
    const c = await open({ quiet: true, init: () => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async items => { const b = await items[0].getType('image/png'); window.__copied = [b.type, b.size]; }, writeText: async () => {} } }); } }), { page } = c;
    const labels = await results(page); ok(labels.join() === 'Next race,Add players,Replay track,Change racer,Race rules,Share,Copy picture,Main menu', 'a computer: ' + labels.join());
    await wait(page, 800); await page.evaluate(() => [...document.querySelectorAll('.foot .btn')].find(b => b.textContent === 'Copy picture').click());
    ok(await page.waitForFunction(() => window.__copied && /Picture copied/.test(document.querySelector('.foot').textContent), null, { timeout: 15000 }).then(() => true, () => false) && await page.evaluate(() => window.__copied[0] === 'image/png' && window.__copied[1] > 50000), 'Copy picture puts the card on the clipboard: ' + JSON.stringify(await page.evaluate(() => window.__copied)));
    await clean(c, 'copy picture');
    const ph = await open({ phone: true, quiet: true }); const l2 = await results(ph.page); ok(!l2.includes('Copy picture') && l2.includes('Share'), 'a phone: ' + l2.join()); await clean(ph, 'share on a phone');
  }
  for (const form of ['tv', 'handheld']) {
    const c = await open({ quiet: true, shell: { form, platform: form === 'tv' ? 'android' : 'linux', os: form === 'tv' ? 'android' : 'linux', caps: ['store', 'links'], mode: 'bundled' } }), { page } = c;
    const labels = await results(page); ok(labels.join().startsWith('Next race,Add players,Replay track,Change racer,Race rules,Share,Main menu'), `${form}: ` + labels.join());
    await wait(page, 500); await page.evaluate(() => { const b = [...document.querySelectorAll('.foot .btn')].find(b => b.textContent === 'Share'); BK.app.menus.focus(b); b.click(); });
    const shown = await page.waitForFunction(() => { const r = document.querySelector('.qr-big svg')?.getBoundingClientRect(); return r && r.height > innerHeight * 0.5; }, null, { timeout: 10000 }).then(() => true, () => false);
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter'); await wait(page, 150);
    ok(shown && await page.evaluate(() => !document.querySelector('.qr-big') && BK.app.menus.screen.spec.name === 'results' && BK.app.menus.focusEl.textContent === 'Share'), `${form}: Share shows a large QR code, and one press closes it`);
    await page.evaluate(() => { BK.app.onlineState = 'down'; }); const none = await page.evaluate(() => { const M = BK.app.menus, s = M.screen.spec; M.reset('results', s.params); return [...document.querySelectorAll('.foot .btn')].map(b => b.textContent); });
    ok(!none.includes('Share'), `${form}: no server, no link, no button`);
    await clean(c, 'share on ' + form);
  }

  // a Steam Deck shows no capital letter under nine pixels, on any menu
  {
    const c = await open({ quiet: true, shell: { form: 'handheld', platform: 'linux', os: 'linux', caps: ['store', 'links', 'window', 'quit'] } }), { page } = c;
    await page.setViewportSize({ width: 1280, height: 800 });
    const small = await page.evaluate(async () => {
      await document.fonts.ready; const A = BK.app, M = A.menus, out = [], ctx = document.createElement('canvas').getContext('2d');
      A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' };
      for (const [name, params] of [['main'], ['privateRoom'], ['privateInputs'], ['join', { n: 4 }], ['racers', { player: 0 }], ['setup'], ['cups'], ['tracks'], ['options'], ['howto'], ['items'], ['records'], ['keyboard'], ['pad'], ['quit']]) {
        M.reset(name, params); await new Promise(r => setTimeout(r, 60));
        const walk = document.createTreeWalker(M.screen.el, NodeFilter.SHOW_TEXT);
        for (let n; (n = walk.nextNode());) {
          const e = n.parentElement; if (!/[A-Za-z0-9]/.test(n.textContent) || !e.checkVisibility()) continue;
          const cs = getComputedStyle(e), svg = e.closest('svg'), k = svg ? svg.getBoundingClientRect().width / svg.viewBox.baseVal.width : 1; ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          const tall = ctx.measureText('H').actualBoundingBoxAscent * k; if (tall < 8.95) out.push(`${name}: ${tall.toFixed(1)}px "${n.textContent.trim().slice(0, 20)}"`);
        }
      }
      return [...new Set(out)];
    });
    ok(!small.length, 'text on a Steam Deck: ' + (small.slice(0, 12).join('; ') || 'every capital is nine pixels or more'));
    await clean(c, 'text on a Steam Deck');
  }
}
