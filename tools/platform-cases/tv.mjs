/* Play on TV through the bridge of the iPhone, iPad, and Android apps. The simulated display reports attachment and transfer separately,
   as a real AirPlay receiver or HDMI screen can appear before the player switches to it. */
import { tvTallyCases } from './tv-tally.mjs';

export async function tvCases({ open, ok, wait, posts, clean, pads }) {
  await tvTallyCases({ open, ok, clean, pads });
  const screen = { w: 1920, h: 1080, hz: 60 };
  const caps = ['store', 'live', 'links', 'externalDisplay'];
  const send = (page, ev, data = {}) => page.evaluate(async msg => {
    __deliver(msg);
    await new Promise(resolve => setTimeout(resolve, 0)); // fakeShell delivers on the next task
  }, { v: 1, ev, data });
  const display = (page, using = 'device', external = screen, failed = false) => send(page, 'display.changed', { external, using, failed });
  const action = (page, action) => send(page, 'display.input', { action });
  const drive = (page, state) => send(page, 'display.input', {
    steer: 0, gas: false, brake: false, pastStop: false, fire: false, lifted: false, ...state,
  });
  const controls = (page, mode, item = '') => page.waitForFunction(([mode, item]) => {
    const c = __posts.findLast(m => m.cmd === 'display.controls')?.args;
    return c?.mode === mode && c.item === item;
  }, [mode, item]);
  const moves = async page => (await posts(page)).filter(m => m.cmd === 'display.use').map(m => m.args.target).join();
  const at = (page, name) => page.waitForFunction(name => BK.app.menus.screen?.spec.name === name && !BK.app.wipe.active, name);
  const start = async (page, split = false, mode = 'vs') => {
    await page.evaluate(([split, mode]) => {
      const a = BK.app;
      a.motionNeedsTap = false;
      const devices = split ? ['pad0', 'touch'] : ['any'];
      a.flow = { mode, players: devices.length, devices, racers: ['elon', 'sam'].slice(0, devices.length), cc: 100, level: 'normal', cpus: false };
      a.startSingle('silicon-valley');
    }, [split, mode]);
    await page.waitForFunction(() => !BK.app.attract && !BK.app.staging && BK.app.session && !BK.app.menus.visible, null, { timeout: 120000 });
    await page.evaluate(() => BK.app.session.skipIntro());
    await page.waitForFunction(() => BK.app.session.phase === 'racing', null, { timeout: 120000 });
  };
  const idle = page => page.evaluate(() => BK.app.input.poll(1 / 60).slice(0, BK.app.input.assign.length)
    .every(d => !d.steer && !d.throttle && !d.brake && !d.item && !d.trick && !d.drift));
  const phone = page => page.getByRole('button', { name: /Use i(?:Phone|Pad) as controller/i });
  const gamepad = page => page.getByRole('button', { name: /Use gamepad/i });

  // A website link lands in the guide with a useful way back and no native-only actions.
  for (const mac of [true, false]) {
    const c = await open({ query: '?go=tv', first: ['tv'], phone: !mac, initArg: mac, init: mac => {
      if (mac) Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
      else Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/27.0 Mobile Safari/604.1' });
    } });
    const { page } = c;
    const label = mac ? 'TV in a Mac browser' : 'TV in an iPhone browser';
    const guide = page.locator('.screen-tv');
    const instructions = await guide.innerText();
    ok(await page.evaluate(() => !location.search && BK.app.menus.stack.at(-1)?.name === 'main') &&
      /Screen Mirroring/i.test(instructions) && (mac ? /Mac/i : /iPhone/i).test(instructions) &&
      !await phone(page).isVisible() && !await gamepad(page).isVisible(), label + ': the support link explains mirroring without offering a native transfer');
    await guide.getByRole('button', { name: 'HDMI' }).click();
    await guide.getByRole('button', { name: /Need help/ }).click();
    ok(/Stop/i.test(await guide.innerText()), label + ': help includes how to stop sharing');
    await guide.getByRole('button', { name: 'Back to setup' }).click();
    await guide.getByRole('button', { name: 'Controllers' }).click();
    await at(page, 'together');
    await guide.locator('[data-tab=pair]').click();
    ok(!await guide.getByRole('button', { name: 'Pair a phone' }).isVisible() && /internet/i.test(await guide.innerText()),
      label + ': offline pairing explains what is needed');
    await guide.locator('[data-tab=pads]').click();
    ok(await guide.getByRole('button', { name: 'Add players' }).isVisible() && !await guide.getByRole('button', { name: 'Pair a phone' }).isVisible(),
      label + ': local split screen remains available when phone pairing is offline');
    await guide.getByRole('button', { name: 'Add players' }).click();
    await at(page, 'privateRoom');
    ok(await page.evaluate(() => BK.app.flow.mode === 'vs'), label + ': gamepad setup opens the Quick Race roster');
    await clean(c, label);
  }

  // A Time Trial in progress when the OS connects the TV. No transfer button or second game.
  {
    const c = await open({ phone: true, shell: { caps: [...caps, 'display.controller', 'display.automatic'] },
      init: pads, initArg: 0, query: '?go=trial', first: ['racers'] });
    const { page } = c;
    await start(page, false, 'timetrial');
    await page.evaluate(() => { window.trial = BK.app.session; BK.app.pause(); });
    await at(page, 'pause');
    await page.getByRole('button', { name: 'Options', exact: true }).tap();
    await at(page, 'options');
    await page.getByRole('button', { name: 'Play on TV' }).tap();
    await at(page, 'tv');
    await display(page);
    await display(page, 'external');
    await at(page, 'pause');
    await controls(page, 'menu');
    ok(!await moves(page) && await page.evaluate(() => trial === BK.app.session && trial.paused),
      'TV: automatic handoff closes setup, preserving the paused Time Trial');

    const pad = await c.ctx.newPage();
    pad.on('pageerror', err => c.errors.push(err.message));
    await pad.addInitScript(() => {
      window.input = [];
      window.webkit = { messageHandlers: { tvPad: { postMessage: m => input.push(m) } } };
    });
    await pad.goto(new URL('/pad/', page.url()).href);
    await pad.waitForFunction(() => window.input[0]?.action === 'ready');
    const show = async () => pad.evaluate(data => window.tvPad(data),
      (await posts(page)).findLast(m => m.cmd === 'display.controls').args);
    const last = () => pad.evaluate(() => input.at(-1));
    await show();
    // Fold, rotate and resize the same controller, including the two Duo sizes.
    const sizes = [[466, 678], [678, 466], [669, 951], [951, 669], [320, 568], [568, 320], [1024, 768], [844, 390]];
    async function panelFits() {
      for (const [width, height] of sizes) {
        await pad.setViewportSize({ width, height });
        const fits = await pad.evaluate(() => {
          const panel = document.querySelector('.pad-tv').getBoundingClientRect();
          const free = [...document.querySelectorAll('.tc-up,.pad-swipe,.pad-card,.pad-item,.pad-ok,.tc-foot')].every(e => {
            const b = e.getBoundingClientRect();
            return b.bottom <= panel.top || b.top >= panel.bottom || b.right <= panel.left || b.left >= panel.right;
          });
          return free && [...document.querySelectorAll('.pad-tv button')].every(button => {
            const { x, y, width, height } = button.getBoundingClientRect();
            return width >= 44 && height >= 44 && button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
          });
        });
        ok(fits, `TV: accessible controls at ${width} × ${height}`);
      }
    }
    await panelFits();
    await pad.locator('.pad-ok').tap();
    await send(page, 'display.input', await last());
    await controls(page, 'race', 'boost');
    await show();
    await panelFits();
    await pad.locator('.tc-use').tap();
    ok(await pad.evaluate(() => {
      const { upImg, tapImg } = BKPad.controls.$;
      const src = document.querySelector('.pad-item img').src;
      return src.endsWith('/boost.webp') && upImg.src === src && tapImg.src === src &&
        upImg.offsetWidth && tapImg.offsetWidth && input.filter(m => m.fire).length === 1;
    }), 'TV: both gestures show the held item and one tap sends one use');
    await pad.evaluate(() => {
      const { pedalZone, steerZone } = BKPad.controls.$;
      const press = (el, type, pointerId, clientX) =>
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, clientY: 200, pointerId }));
      press(pedalZone, 'pointerdown', 1, 710);
      press(steerZone, 'pointerdown', 2, 150);
      press(steerZone, 'pointermove', 2, 270);
    });
    await send(page, 'display.input', await last());
    await page.waitForFunction(() => BK.app.input.states[0].steer > 0.6 && BK.app.input.states[0].throttle);
    ok(await pad.locator('.pad.road .pad-card').isVisible() && await pad.locator('.pad-item.has').isVisible() &&
      await page.evaluate(() => trial === BK.app.session && !trial.touch.root.offsetWidth),
      'TV: OK resumes, and the paired controller drives the same kart with the item on the phone');
    await pad.locator('.pad-disconnect').tap();
    ok((await last()).action === 'mirror', 'TV: the controller asks to mirror without disconnecting');
    await send(page, 'app.pause', { reason: 'overlay' });
    await display(page);
    await at(page, 'pause');
    ok(await idle(page) && !await moves(page), 'TV: mirroring returns to Pause and clears both thumbs');
    await clean(c, 'TV automatic Time Trial');
  }

  // The handset shows the racer that was picked on the TV, and nobody before that.
  {
    const c = await open({ phone: true, shell: { caps: [...caps, 'display.controller', 'display.automatic', 'haptics'] }, init: pads, initArg: 0, query: '?go=options', first: ['options'] });
    const { page } = c;
    const shows = (id, what) => page.waitForFunction(id => __posts.findLast(m => m.cmd === 'display.controls')?.args.racer === id, id, { timeout: 5000 })
      .then(() => ok(true, 'TV: ' + what), async () => ok(false, `TV: ${what} (${await page.evaluate(() => __posts.findLast(m => m.cmd === 'display.controls')?.args.racer)})`));
    await page.evaluate(() => { BK.app.save.data.last.racer[0] = 'zuck'; BK.app.menus.reset('main'); });
    await display(page); await display(page, 'external');
    await controls(page, 'menu');
    await shows('', 'no racer on the handset in the main menu, whoever raced last');
    await page.evaluate(() => BK.app.menus.beginEvent('vs')); await at(page, 'racers');
    await action(page, 'right'); await wait(page, 200);
    await shows('', 'nor while the picker is open');
    const looked = await page.evaluate(() => document.querySelector('.racer-tile.sel').getAttribute('aria-label'));
    await action(page, 'confirm'); await at(page, 'setup');
    const { id, name } = await page.evaluate(async () => { const { RACER_BY_ID } = await import('/src/content/racers.js'); return RACER_BY_ID[BK.app.flow.racers[0]]; });
    ok(id !== 'zuck' && name === looked, `TV: OK picks the racer in view (${id})`);
    await shows(id, 'then that racer is on the handset');
    await page.evaluate(() => BK.app.menus.back()); await at(page, 'racers');
    await shows('', 'and nobody again back at the picker');
    await page.evaluate(() => { // the second player's turn on a shared screen changes nothing for the first
      const A = BK.app; A.flow = { mode: 'vs', players: 2, devices: ['touch', 'pad0'], racers: ['sam', 'elon'] };
      A.menus.reset('main'); A.menus.open('racers', { player: 0 }); A.menus.open('racers', { player: 1 });
    });
    await shows('sam', 'the first player’s racer stays while the second picks');
    await page.evaluate(() => BK.app.menus.reset('main'));
    await shows('', 'and it goes with the game, back in the main menu');

    const pad = await c.ctx.newPage(); pad.on('pageerror', err => c.errors.push(err.message));
    await pad.addInitScript(() => { window.input = []; window.webkit = { messageHandlers: { tvPad: { postMessage: m => input.push(m) } } }; });
    await pad.goto(new URL('/pad/', page.url()).href); await pad.waitForFunction(() => window.input[0]?.action === 'ready');
    const data = await page.evaluate(() => __posts.findLast(m => m.cmd === 'display.controls').args);
    await pad.evaluate(d => window.tvPad(d), data);
    ok(await pad.locator('.pad-card.nobody').isVisible() && !await pad.locator('.pad-face').count() && await pad.locator('.pad-ok').isVisible(), 'TV: without a racer the handset has the player number and the menu buttons');
    await pad.evaluate(d => window.tvPad(d), { ...data, racer: id });
    ok((await pad.locator('.pad-face').getAttribute('src')).endsWith(`/${id}.webp`), 'TV: and the face once there is one');

    // the phone as a trackpad, and what its player feels of the menus on the TV
    const box = await pad.locator('.pad-swipe').boundingBox();
    await pad.evaluate(() => { input.length = 0; });
    await pad.mouse.move(box.x + 60, box.y + 60); await pad.mouse.down(); await pad.mouse.move(box.x + 95, box.y + 62, { steps: 3 }); await pad.mouse.up();
    await pad.locator('.pad-ok').tap();
    ok(await pad.evaluate(() => JSON.stringify(input.filter(m => m.action))) === '[{"action":"right"},{"action":"confirm"}]', 'TV: a flick over the handset is one step, and a tap is OK');
    const felt = async act => {
      const n = (await posts(page)).length; await act();
      return (await posts(page)).slice(n).filter(m => m.cmd === 'haptic.play').map(m => m.args.fx + (m.args.fx === 'land' ? m.args.k : '')).join(' ');
    };
    const several = async (name, n) => { for (let i = 0; i < n; i++) await action(page, name); };
    await page.evaluate(() => BK.app.menus.reset('options')); await at(page, 'options'); await wait(page, 500);
    ok(await felt(() => several('down', 2)) === 'uiMove uiMove', 'TV: each step through the menu is felt');
    const up = await felt(() => several('up', 9));
    ok(/^(uiMove )+land0$/.test(up), `TV: the top is a thud, once however far the swipe goes on (${up})`);
    await page.evaluate(() => { const M = BK.app.menus; const row = [...M.screen.el.querySelectorAll('[data-adjust]')].find(e => e.offsetParent); row.parentElement.style.display = 'block'; M.focus(row); });   // (a list, where left and right change a value: in a grid they move)
    const value = () => page.evaluate(() => BK.app.menus.focusEl.querySelector('b').textContent), before = await value();
    const turned = await felt(() => several('right', 4));
    ok(await value() !== before && turned === 'uiMove', `TV: one long swipe over a setting changes it once (${before} to ${await value()}, ${turned})`);
    await wait(page, 400); await action(page, 'left');
    ok(await value() === before, 'TV: and the next one changes it back');
    await clean(c, 'TV racer on the handset');
  }

  // A new app can use the handset even with no gamepad. Back and failure leave it playable here.
  {
    const c = await open({ phone: true, shell: { caps: [...caps, 'display.controller'] }, init: pads, initArg: 0, query: '?go=howto', first: ['howto'] });
    const { page } = c;
    await page.locator('.together-help').tap();
    await at(page, 'together');
    await page.locator('[data-tab=pads]').tap();
    await page.evaluate(() => __plug(true));
    await page.waitForFunction(() => document.querySelector('.tv-preview')?.innerText.includes('1 gamepad'));
    ok(await page.evaluate(() => Number(document.querySelector('.tv-preview .lit')?.dataset.btn) === BK.app.input.padBinds.accelerate[0]), 'Gamepad help highlights the actual join button');
    await page.evaluate(() => __plug(false));
    await page.waitForFunction(() => !document.querySelector('.tv-preview')?.innerText.includes('1 gamepad'));
    ok(await page.locator('[data-tab=pads]').getAttribute('aria-pressed') === 'true', 'Gamepad help updates on connection and removal without changing the selected topic');
    await send(page, 'app.back');
    await at(page, 'howto');
    await page.getByRole('button', { name: 'Play on TV' }).tap();
    await at(page, 'tv');
    ok(!await phone(page).isVisible() && !await gamepad(page).isVisible(), 'TV: How to play offers setup before a display is attached');
    await display(page);
    await phone(page).tap();
    ok(await moves(page) === 'external' && await page.getByRole('button', { name: 'Cancel' }).isVisible(), 'TV: the guide waits for the app to confirm the move');
    await send(page, 'app.back');
    await at(page, 'howto');
    ok(await moves(page) === 'external,device', 'TV: Back cancels the pending move and returns to How to play');
    await send(page, 'app.back');
    await at(page, 'main');
    const shortcut = page.getByRole('button', { name: 'Play on TV' });
    ok(await shortcut.isVisible(), 'TV: a connected display brings a shortcut to Main');
    await display(page, 'device', null);
    ok(!await shortcut.isVisible(), 'TV: the shortcut disappears when the display goes away');
    await display(page);
    await shortcut.tap();
    await phone(page).tap();
    await display(page, 'device', screen, true);
    await phone(page).waitFor();
    ok(await phone(page).isEnabled() && !!await page.locator('.screen-tv [role=status]').innerText(), 'TV: a failed transfer explains the problem and lets the player try again');
    await phone(page).tap();
    await display(page, 'external');
    await at(page, 'main');
    await controls(page, 'menu');
    ok(await moves(page) === 'external,device,external,external' && !await shortcut.isVisible() &&
      await page.evaluate(() => !!BK.app.menus.focusEl?.offsetWidth && !BK.app.menus.layer.classList.contains('tapping')),
      'TV: retry transfers once, restores Main, and gives the handset a visible selection');

    await page.evaluate(() => {
      __plug(true);
      Object.assign(BK.app.save.settings, { gasLeft: true, touchHandling: 'instant' });
    });
    await start(page, true);
    await controls(page, 'race');
    ok(await page.evaluate(() => {
      const a = BK.app, s = a.session, report = __posts.findLast(m => m.cmd === 'display.controls').args;
      return report.racer === 'sam' && report.gasLeft && report.handling === 'instant' && a.input.touch.active &&
        getComputedStyle(s.touch.root).display === 'none' && !document.querySelector('.hud-touch') &&
        !s.race.players[0].assist.steer && s.race.players[1].assist.steer === 1;
    }), 'TV: the second driver retains touch settings and assist on the handset, with no touch overlay on the TV');
    await drive(page, { steer: 0.9, gas: true });
    await page.waitForFunction(() => BK.app.input.states[1].throttle && BK.app.input.states[1].steer > 0.7);
    ok(await page.evaluate(() => !BK.app.input.states[0].steer && !BK.app.input.states[0].throttle), 'TV: steering and gas reach only the assigned kart');
    await page.evaluate(() => { const r = BK.app.session.race; r.items.give(r.players[1], 'dividend'); });
    await controls(page, 'race', 'coin');
    await drive(page, { steer: -0.9, gas: true, brake: true, fire: true });
    await controls(page, 'race');
    ok(await page.evaluate(() => {
      const a = BK.app, d = a.input.states[1], [one, two] = a.session.race.players;
      return d.brake && !d.throttle && d.steer < -0.7 && !one.stats.items && two.stats.items === 1 && two.coins >= 2;
    }), 'TV: brake overrides gas while steering and using one item, and the handset clears the item');
    await drive(page, { lifted: true });
    await wait(page, 180);
    ok(await idle(page), 'TV: lifting both thumbs releases the kart');
    await drive(page, { steer: 1, gas: true });
    await action(page, 'pause');
    await at(page, 'pause');
    await controls(page, 'menu');
    await drive(page, { steer: -1, brake: true, fire: true });
    await page.evaluate(() => { window.__resume = BK.app.menus.focusEl; });
    await action(page, 'down');
    ok(await page.evaluate(() => BK.app.menus.focusEl !== __resume && BK.app.session.paused), 'TV: handset arrows move through the pause menu');
    await action(page, 'up');
    await action(page, 'confirm');
    await controls(page, 'race');
    ok(await idle(page) && await page.evaluate(() => !BK.app.session.paused), 'TV: confirm resumes without replaying held or paused inputs');
    await action(page, 'pause');
    await at(page, 'pause');
    await page.getByRole('button', { name: 'How to play' }).tap();
    await page.locator('.together-help').tap();
    await at(page, 'together');
    ok(!await page.getByRole('button', { name: 'Add players' }).isVisible() && await page.evaluate(() => BK.app.session.paused),
      'Play together during a pause preserves the current race');
    await send(page, 'app.back');
    await at(page, 'howto');
    await send(page, 'app.back');
    await at(page, 'pause');
    await page.getByRole('button', { name: 'Resume' }).tap();
    await controls(page, 'race');
    await drive(page, { steer: 0.9, gas: true });
    await display(page, 'device', null);
    await drive(page, { steer: 1, gas: true, fire: true });
    await wait(page, 180);
    ok(await idle(page) && await page.evaluate(() => {
      const s = BK.app.session;
      return s.race.players[1].stats.items === 1 && s.touch.t.active && getComputedStyle(s.touch.root).display !== 'none' &&
        s.hudOf.get(s.race.players[1]).root.classList.contains('hud-touch');
    }), 'TV: disconnect restores the same race and local controls and ignores delayed handset input');
    await clean(c, 'TV handset');
  }

  // A guest who scans an iPhone invite would race on their own phone. Start the room only as a TV.
  {
    const c = await open({ phone: true, shell: { caps: [...caps, 'display.controller'] }, init: pads, initArg: 0, query: '?go=tv', first: ['tv'] });
    const { page } = c;
    await display(page);
    await page.getByRole('button', { name: /With friends/ }).tap();
    ok(await moves(page) === 'external' && await page.evaluate(() => BK.app.menus.screen.spec.name === 'tv' && !BK.app.online?.room),
      'TV with friends: wait for the external display before creating the invitation');
    await page.evaluate(() => __plug(true));
    await display(page, 'external');
    await at(page, 'privateRoom');
    await controls(page, 'menu');
    ok(await page.evaluate(async () => {
      const { roomKind } = await import('/src/ui/private.js');
      return roomKind() === 'TV' && BK.app.flow.devices[0] === 'touch' && BK.app.flow.mode === 'vs';
    }), 'TV with friends: the TV hosts the room, and the phone still drives even if a pad just connected');
    await clean(c, 'TV with friends');
  }

  // New app with an explicit gamepad choice, and an older one with only the original externalDisplay capability.
  for (const modern of [true, false]) {
    const label = modern ? 'TV with gamepad' : 'TV in a legacy app';
    const c = await open({ phone: true, viewport: { width: 1024, height: 768 }, init: pads, initArg: 0,
      shell: { form: 'tablet', caps: modern ? [...caps, 'display.controller'] : caps }, query: '?go=options', first: ['options'] });
    const { page } = c;
    await page.getByRole('button', { name: /Play on TV/ }).tap();
    await at(page, 'tv');
    await display(page);
    ok(await phone(page).isVisible() === modern && !await gamepad(page).isVisible(), label + ': handset control requires app support');
    await page.evaluate(() => __plug(true));
    await gamepad(page).waitFor();
    await page.evaluate(() => __plug(false));
    await gamepad(page).waitFor({ state: 'hidden' });
    await page.evaluate(() => __plug(true));
    await gamepad(page).tap();
    await page.evaluate(() => __plug(false));
    await page.waitForFunction(() => __posts.findLast(m => m.cmd === 'display.use')?.args.target === 'device', null, { timeout: 4000 });
    ok(await moves(page) === 'external,device' && !await gamepad(page).isVisible() && await phone(page).isVisible() === modern,
      label + ': losing the selected gamepad while switching cancels the transfer');
    await page.evaluate(() => __plug(true));
    await gamepad(page).tap();
    await display(page, 'external');
    await at(page, 'options');
    ok(await moves(page) === 'external,device,external' && (await posts(page)).every(m => m.cmd !== 'display.use' || !('id' in m)),
      label + ': plugging a controller back in enables a single transfer and returns to Options');
    await start(page);
    if (modern) await controls(page, 'idle');
    await drive(page, { steer: 1, gas: true, fire: true });
    const off = await page.evaluate(() => {
      const { input, session } = BK.app;
      session.touch.autoGo = true;
      input.tilt.enabled = true; input.tilt.value = 0.8;
      input.motion.enabled = true; input.motion.seq++;
      session.touch.sync(1 / 60);
      const { steer, throttle, trick, item } = input.poll(1 / 60)[0];
      const hint = document.querySelector('.hud .hint-card');
      const clear = !input.touch.active && !steer && !throttle && !trick && !item && !session.race.players[0].assist.steer &&
        getComputedStyle(session.touch.root).display === 'none' && !document.querySelector('.hud-touch') &&
        (hint.hidden || !/thumb|Hold right|Tap left/.test(hint.textContent));
      input.tilt.enabled = input.motion.enabled = session.touch.autoGo = false;
      __padList[0].axes[0] = -1;
      return clear && input.poll(1 / 60)[0].steer === -1;
    });
    ok(off && (modern || !(await posts(page)).some(m => m.cmd === 'display.controls')),
      label + ': the gamepad alone drives, without handset input, automatic gas, motion, or touch hints');
    if (modern) {
      await page.evaluate(() => { BK.app.input.lastDevice = 'touch'; __plug(false); });
      await at(page, 'pause');
      ok(await page.evaluate(() => BK.app.session.paused && BK.app.padsLost.includes(0)),
        label + ': losing the last controller before its first button press pauses the race');
      await page.evaluate(() => __plug(true));
      await page.waitForFunction(() => !BK.app.padsLost.length);
      await action(page, 'confirm');
      await controls(page, 'idle');
    }
    await display(page);
    ok(await page.evaluate(() => BK.app.input.touch.active && BK.app.session.race.players[0].assist.steer === 1 &&
      getComputedStyle(BK.app.session.touch.root).display !== 'none' && !!document.querySelector('.hud-touch')),
      label + ': returning to the iPad restores the overlay and touch assist');
    await clean(c, label);
  }

  /* Android. The app moves the game for a cable or Miracast; over Google Cast, whose screen it only offers, the game stays
     on the phone until the player chooses. The words for casting are Android's own, in the app and in a browser. */
  {
    const label = 'TV in an Android browser';
    const c = await open({ query: '?go=tv', first: ['tv'], phone: true, init: () => {
      Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36' });
      Object.defineProperty(navigator, 'platform', { value: 'Linux armv8l' });
    } });
    const guide = c.page.locator('.screen-tv'), text = await guide.innerText();
    ok(/Cast/.test(text) && /Smart View/.test(text) && !/AirPlay|Control Center|iPhone/.test(text) && !/becomes the controller/.test(text),
      label + ': the steps name Android\u2019s controls, and promise only a mirror');
    await guide.locator('[data-tab=hdmi]').tap();
    ok(/Mirror/.test(await guide.innerText()), label + ': the cable steps say what to choose');
    await guide.getByRole('button', { name: /Need help/ }).tap();
    ok(/Google Home/.test(await guide.innerText()) && /To disconnect/.test(await guide.innerText()), label + ': help covers a missing TV and how to stop');
    await clean(c, label);
  }
  for (const form of ['phone', 'tablet']) {
    const label = 'TV on an Android ' + form;
    const c = await open({ phone: true, viewport: form === 'tablet' ? { width: 1024, height: 700 } : undefined, init: pads, initArg: 0,
      shell: { platform: 'android', os: 'android', form, caps: [...caps, 'display.controller', 'display.automatic'] }, query: '?go=options', first: ['options'] });
    const { page } = c;
    await page.getByRole('button', { name: /Play on TV/ }).tap();
    await at(page, 'tv');
    ok(/becomes the controller/.test(await page.locator('.screen-tv').innerText()), label + ': the app says what a connected TV does');
    await display(page);
    const here = page.getByRole('button', { name: new RegExp('Use ' + form + ' as controller', 'i') });
    await here.waitFor();
    ok(!await moves(page) && await page.evaluate(() => BK.app.input.touch && !document.querySelector('.menu-layer.tv')), label + ': a screen that is only offered moves nothing');
    await start(page);
    await display(page);
    ok(await page.evaluate(() => BK.app.session.touch.t.active && !BK.app.session.paused), label + ': mirrored, the race goes on with the touch controls');
    await page.evaluate(() => { BK.app.pause(); });
    await at(page, 'pause');
    await page.evaluate(() => BK.app.menus.open('tv'));
    await at(page, 'tv');
    await here.tap();
    ok(await moves(page) === 'external', label + ': the player asks for it');
    await display(page, 'external', { w: 960, h: 540, hz: 60 });
    await controls(page, 'menu');
    await page.waitForFunction(() => { const c = BK.gfx.canvas; return c.width <= Math.max(960, innerWidth) + 1; });
    ok(true, label + ': no more pixels than the TV has');
    await page.evaluate(() => { while (BK.app.menus.screen?.spec.name !== 'pause' && BK.app.menus.stack.length) BK.app.menus.back(); BK.app.menus.open('tv'); });
    await at(page, 'tv');
    const connected = await page.locator('.screen-tv').innerText();
    ok(/Play here/i.test(connected) && !/AirPlay/.test(connected), label + ': Play here says nothing of AirPlay');
    await page.getByRole('button', { name: /Need help/ }).tap();
    ok(/Smart View/.test(await page.locator('.screen-tv').innerText()), label + ': help says how to disconnect');
    await display(page, 'device', null);
    await clean(c, label);
  }
  {
    const c = await open({ shell: { platform: 'android', os: 'android', form: 'tv', caps: ['store', 'live', 'links'] }, query: '?go=options', first: ['options'] });
    ok(!await c.page.getByRole('button', { name: /Play on TV/ }).count(), 'Android TV: it is the TV, and offers no other');
    await clean(c, 'Android TV');
  }
}
