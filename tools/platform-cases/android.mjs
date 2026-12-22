/* What only Android's app says to the page (docs/native/amendments-android.md): power and heat, the frame rate a race
   cannot reach, a phone that is unfolded, and the Back gesture on its way. Run by tools/platform-check.mjs (--only android). */
export async function androidCases({ open, ok, posts, wait, toMain, clean, racing, KEY }) {
  const deliver = (page, ev, data) => page.evaluate(([ev, data]) => new Promise(resolve => {
    window.__deliver({ v: 1, ev, data }); setTimeout(resolve, 0);   // the stand-in delivers on the next turn
  }), [ev, data]);
  const thrifty = page => page.evaluate(() => !!BK.gfx.thrifty);
  const caps = ['store', 'live', 'links', 'power', 'gameMode', 'frameRate', 'backPreview', 'system.soundOutput', 'system.bluetooth', 'shortcuts.pin'];
  const route = ctx => ctx.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort());
  {
    const call = await open({ phone: true, route, shell: { platform: 'android', os: 'android', caps: ['store', 'audioMix'], early: [
      { ev: 'audio.otherPlaying', data: { on: true } },
      { ev: 'app.pause', data: { reason: 'inactive' } },
      { ev: 'app.pause', data: { reason: 'background' } },
    ] } });
    const p = call.page;
    await deliver(p, 'app.pause', { reason: 'inactive' });
    await deliver(p, 'app.resume', { reason: 'background' });
    await p.touchscreen.tap(160, 120);
    ok(await p.evaluate(() => BK.app.audio.others && !BK.app.audio.ctx && BK.app.audio.asleep),
      'music starting during launch is remembered, and a tap during a call cannot start game sound');
    await deliver(p, 'app.resume', { reason: 'inactive' });
    await p.waitForFunction(() => BK.app.audio.ctx?.state === 'running');
    await deliver(p, 'app.pause', { reason: 'inactive' });
    await p.waitForFunction(() => BK.app.audio.ctx.state === 'suspended');
    await p.evaluate(() => BK.app.input.onAnyInput());
    await wait(p, 100);
    ok(await p.evaluate(() => BK.app.audio.asleep && BK.app.audio.ctx.state === 'suspended'),
      'input cannot bypass an Android audio interruption after startup');
    await deliver(p, 'audio.otherPlaying', { on: false });
    await deliver(p, 'app.resume', { reason: 'inactive' });
    await p.waitForFunction(() => !BK.app.audio.others && BK.app.audio.ctx.state === 'running');
    await clean(call, 'Android sound and interruptions');
  }
  const c = await open({ phone: true, route, shell: { platform: 'android', os: 'android', caps, replies: { 'system.open': { ok: true, value: {} }, 'shortcut.pin': { ok: true, value: { result: 'asked' } }, 'device.now': { ok: true, value: { mode: 'battery', thermal: 'nominal', lowPower: false, form: 'phone' } } } } });
  const { page } = c;
  await page.waitForFunction(() => BK.gfx.thrifty, null, { timeout: 15000 });
  ok(await thrifty(page), 'Battery mode, chosen before the game was up, draws less from the start');
  await deliver(page, 'app.gameMode', { mode: 'standard' }); ok(!await thrifty(page), 'back to Standard: everything is drawn again');
  await page.evaluate(() => BK.gfx.applyQuality('medium'));
  await deliver(page, 'app.gameMode', { mode: 'performance' });
  ok(await page.evaluate(() => !BK.gfx.thrifty && !BK.gfx.bloom.enabled), 'Performance keeps resolution and skips bloom');
  await page.evaluate(() => BK.gfx.applyQuality('high'));
  ok(await page.evaluate(() => !BK.gfx.bloom.enabled), 'Performance survives a quality rebuild');
  await deliver(page, 'device.power', { thermal: 'serious', lowPower: false }); ok(await thrifty(page), 'too hot draws less');
  await page.evaluate(() => BK.app.save.set('quality', 'high')); await wait(page, 1200);
  ok(!await thrifty(page) && await page.evaluate(() => BK.gfx.bloom.enabled), 'a Graphics setting of the player’s own stays as it is');
  await page.evaluate(() => BK.app.save.set('quality', 'auto'));
  await deliver(page, 'device.power', { thermal: 'nominal', lowPower: false });
  await deliver(page, 'app.gameMode', { mode: 'standard' });

  await toMain(page);
  const look = () => page.evaluate(() => { const e = BK.app.menus.screen.el; return { x: e.style.translate, s: e.style.scale }; });
  await deliver(page, 'app.backPreview', { state: 'move', p: 0.5, edge: 'left' });
  ok((await look()).x.startsWith('2.5%') && (await look()).s === '0.97', 'the menu follows the Back gesture: ' + JSON.stringify(await look()));
  await deliver(page, 'app.backPreview', { state: 'cancel' }); await wait(page, 300);
  ok((await look()).x === '' && (await look()).s === '', 'and goes back to its place');
  await page.evaluate(() => BK.app.menus.open('options', {})); await wait(page, 200);
  const word = () => page.evaluate(async () => (await import('/src/platform/device.js')).handheldWord());
  const before = await word();
  await deliver(page, 'screen.form', { form: 'tablet' }); await wait(page, 200);
  ok(before === 'phone' && await word() === 'tablet', 'unfolded: a tablet from here on, in the words too');
  await deliver(page, 'screen.form', { form: 'tv' }); ok(await word() === 'tablet', 'and never anything but those two');
  await page.evaluate(() => BK.app.menus.back());

  // Real taps: controller setup must be reachable even with no controller and no server.
  await page.getByRole('button', { name: /^Quick Race/ }).tap();
  await page.getByRole('button', { name: 'Add players' }).tap();
  await page.getByRole('button', { name: 'Connect a controller' }).tap();
  await page.evaluate(() => BK.app.menus.open('options'));
  await page.getByRole('button', { name: /^Sound output/ }).tap();
  await page.evaluate(() => BK.app.menus.open('tracks'));
  await page.locator('.card.track').filter({ hasText: 'International Waters' }).hover();
  ok(await page.locator('.screen-tracks .foot button').evaluateAll(list => list.every(b => b.scrollWidth <= b.clientWidth + 1)), 'a long track name fits beside Add to Home Screen');
  await page.getByRole('button', { name: 'Add to Home Screen' }).click();
  await page.locator('.card.track').filter({ hasText: 'Crypto Cove' }).tap();
  await page.getByRole('button', { name: 'Add to Home Screen' }).waitFor();
  const actions = (await posts(page)).filter(m => m.cmd === 'system.open' || m.cmd === 'shortcut.pin');
  ok(actions.length === 3 && actions[0].args.what === 'bluetooth' && actions[1].args.what === 'soundOutput' &&
    actions[2].args.track === 'crypto-cove' && actions[2].args.name === 'Crypto Cove', 'Android opens the right system screens and pins the tapped track without starting a race');

  // a fast screen that the game cannot keep up with: one wish for an even 60
  await page.evaluate(() => { const A = BK.app; A.motionNeedsTap = false; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' }; A.menus.reset('main'); A.startSingle('davos'); });
  await racing(page);
  await page.evaluate(() => Object.defineProperty(BK.gfx, 'pace', { get: () => ({ frame: 12.5, beat: 8.4 }) }));
  await page.waitForFunction(() => window.__posts.some(m => m.cmd === 'screen.frameRate'), null, { timeout: 40000 }).catch(() => {});
  const asked = (await posts(page)).filter(m => m.cmd === 'screen.frameRate');
  ok(asked.length === 1 && asked[0].args.hz === 60, 'a race that keeps missing the screen’s rate asks for 60, once');
  await deliver(page, 'app.gameMode', { mode: 'performance' });
  await deliver(page, 'app.gameMode', { mode: 'performance' });
  ok((await posts(page)).filter(m => m.cmd === 'screen.frameRate').map(m => m.args.hz).join() === '60,0',
    'switching to Performance retries the fast display once');
  await clean(c, 'an Android app');

  // Native shortcuts bypass the DOM. A language change must refresh their
  // labels on relaunch without changing the saved cup, track, or best time.
  const shortcuts = await open({
    phone: true, shell: { platform: 'android', os: 'android', mode: 'bundled', caps: ['shortcuts', 'shortcuts.pin'],
      replies: { 'shortcut.pin': { ok: true, value: { result: 'asked' } } } },
    local: {
      [KEY]: JSON.stringify({ last: { trialTrack: 'davos', trialCc: 100 }, best: { 'davos:tt:100': { race: 78.5 } } }),
      [KEY + ':cup']: JSON.stringify({ at: Date.now(), cup: 'seed', index: 1, cc: 100, racers: ['elon', 'sam'], grid: [],
        totals: { elon: 10, sam: 8 }, places: { elon: [1], sam: [2] } }),
    },
    route: async ctx => {
      await route(ctx);
      // This check also runs in a clean checkout before packs are compiled.
      await ctx.route('**/i18n/packs/es.json', r => r.fulfill({ json: { 'Seed Round Cup': 'Copa Capital Semilla', 'Davos Circuit': 'Circuito de Davos' } }));
    },
  });
  const p = shortcuts.page;
  await toMain(p);
  await p.locator('.language-shortcut').tap();
  await p.locator('.language-list button[lang=es]').tap();
  await p.waitForFunction(() => document.documentElement.lang === 'es' && window.__posts.some(m => m.cmd === 'shortcuts.state'));
  const state = (await posts(p)).find(m => m.cmd === 'shortcuts.state').args;
  ok(state.cup?.title === 'Copa Capital Semilla' && state.cup.race === 2 && state.cup.races === 4 &&
    state.track?.name === 'Circuito de Davos' && state.track.id === 'davos' && state.track.best === 78.5,
    'after changing language, the icon menu gets translated labels and the same progress: ' + JSON.stringify(state));
  await toMain(p);
  await p.evaluate(() => BK.app.menus.open('tracks', { pin: true }));
  await p.locator('.card.track').filter({ hasText: 'Circuito de Davos' }).tap();
  const pin = (await posts(p)).find(m => m.cmd === 'shortcut.pin')?.args;
  ok(pin?.track === 'davos' && pin.name === state.track.name, 'the Android pin uses the same localized label and track ID');
  await clean(shortcuts, 'localized app shortcuts');
}
