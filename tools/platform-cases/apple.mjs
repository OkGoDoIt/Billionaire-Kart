/* Apple shells on a local page. The menu also drives Continue Cup on the downloaded Mac app. */
export async function appleCases({ open, ok, posts, toMain, clean, racing }) {
  const caps = ['store', 'power', 'haptics', 'haptics.prepare', 'services', 'services.friends', 'invite', 'menubar'];
  const replies = {
    'device.now': { ok: true, value: { lowPower: true, thermal: 'nominal' } },
    'services.status': { ok: true, value: { kind: 'gamecenter', signedIn: true } },
    'services.show': { ok: true, value: {} },
  };
  const route = ctx => ctx.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort());
  // At the test's 1x pixel ratio, the normal race draws the whole canvas, adjusted for the frame rate.
  // Count the pixels drawn while racing even if the renderer also changes its dynamic resolution.
  async function racePower(page, name) {
    const sent = [];
    page.on('request', r => { if (/lowPower|thermal/i.test(r.postData() || '')) sent.push(r.url()); });
    await page.evaluate(() => { window.__race = BK.session; });
    const change = async (lowPower, thermal, reduced) => {
      await page.evaluate(data => window.__deliver({ v: 1, ev: 'device.power', data }), { lowPower, thermal });
      await page.waitForFunction(want => {
        const g = BK.gfx;
        const fraction = g.renderWidth * g.renderHeight / (g.canvas.width * g.canvas.height * g.scale ** 2);
        return !g.resizePending && !!g.thrifty === want && !!g.bloom.enabled === (!want && !!g.q.bloom && !!g.built.bloom)
          && (want ? fraction > 0.55 && fraction < 0.65 : fraction > 0.98);
      }, reduced);
    };
    await change(true, 'nominal', true);
    await change(true, 'serious', true);
    await change(false, 'serious', true);
    await change(false, 'fair', false);
    await change(false, 'critical', true);
    await change(true, 'critical', true);
    await change(true, 'fair', true);
    await change(false, 'nominal', false);
    ok(await page.evaluate(() => BK.session === window.__race && BK.session?.phase === 'racing' && BK.app.save.settings.quality === 'auto'),
      name + ' saves about 40% of pixels and turns off bloom while saving power or hot, then recovers in the same race');
    ok(!sent.length && !(await posts(page)).some(p => p.cmd === 'device.info'), name + ' needs no diagnostics and sends no power readings');
  }
  const c = await open({ phone: true, route, viewport: { width: 1024, height: 768 }, shell: { caps, replies, form: 'tablet', os: 'ipados' } });
  const { page } = c;
  const deliver = (ev, data) => page.evaluate(([ev, data]) => window.__deliver({ v: 1, ev, data }), [ev, data]);
  const choose = id => deliver('menubar.choose', { id });
  const available = async id => {
    await page.waitForFunction(key => window.__posts.filter(m => m.cmd === 'menubar.state').at(-1)?.args.items[key], id);
    return (await posts(page)).filter(m => m.cmd === 'menubar.state').at(-1).args.items;
  };

  await toMain(page);
  await page.waitForFunction(() => BK.gfx.thrifty);
  await deliver('device.power', { thermal: 'fair', lowPower: false });
  await page.waitForFunction(() => !BK.gfx.thrifty);
  await deliver('device.power', { thermal: 'serious', lowPower: false });
  await page.waitForFunction(() => BK.gfx.thrifty);
  await page.evaluate(() => BK.app.save.set('quality', 'high'));
  await page.waitForFunction(() => !BK.gfx.thrifty);
  ok(!(await posts(page)).some(m => m.cmd === 'device.info'), 'Automatic follows Low Power Mode and heat without diagnostics, and a manual quality wins');
  await page.evaluate(() => BK.app.save.set('quality', 'auto'));
  await deliver('device.power', { thermal: 'nominal', lowPower: false });

  const before = await available('addFriends');
  ok(!('playTogether' in before) && !('cup' in before), 'no activity or saved cup yet, only Add Friends');
  await choose('playTogether');
  await choose('addFriends');
  await deliver('invites.changed', { invites: [{ kind: 'gamecenter', label: 'Invite friends' }] });
  await available('playTogether');
  await choose('playTogether');
  await page.waitForFunction(() => window.__posts.filter(m => m.cmd === 'services.show').length >= 2);
  ok((await posts(page)).filter(m => m.cmd === 'services.show').map(m => m.args.view).join() === 'addFriends,playTogether', 'the two Game Center items reach their own sheets only when available');

  await deliver('services.changed', { kind: 'gamecenter', signedIn: false });
  await page.evaluate(async () => {
    const { keepCup } = await import('/src/game/resume.js'), { CUP_BY_ID } = await import('/src/content/cups.js'), { RACERS } = await import('/src/content/racers.js');
    const field = RACERS.slice(0, 8).map(r => r.id), totals = {}, places = {};
    field.forEach((id, i) => { totals[id] = 8 - i; places[id] = [i + 1]; });
    keepCup({ gp: { cup: CUP_BY_ID.seed, index: 1, grid: field.slice(1), totals, places, cc: 150, level: 'easy' },
      flow: { racers: [field[0]], devices: ['any'] }, playerName: () => '' }, false);
    BK.app.motionNeedsTap = false;
  });
  const after = await available('cup');
  ok(!('playTogether' in after) && !('addFriends' in after), 'signing out withdraws both Game Center items');
  await choose('cup');
  await racing(page);
  const first = await posts(page), ready = first.findIndex(m => m.cmd === 'haptic.prepare');
  ok(await page.evaluate(() => BK.app.gp?.index === 1 && BK.session.config.trackId === BK.app.gp.tracks[1]), 'Continue Cup starts the saved race');
  ok(ready >= 0 && ready < first.findIndex(m => m.cmd === 'haptic.play' && m.args.fx === 'count'), 'the phone gets ready before the first countdown tick');
  await racePower(page, 'iPad');
  await page.evaluate(() => { BK.app.save.set('rumble', false); window.__previous = BK.session; BK.app.restartRace(); });
  await page.waitForFunction(() => BK.session && BK.session !== window.__previous && !BK.app.staging);
  await racing(page);
  ok((await posts(page)).filter(m => m.cmd === 'haptic.prepare').length === 1, 'a restart with Vibration off does not prepare haptics again');
  await clean(c, 'Apple game menus, graphics, and haptics');

  for (const [name, platform, form] of [['iPhone', 'ios', 'phone'], ['Mac', 'macos', 'desktop']]) {
    const game = await open({ phone: form === 'phone', route, shell: { caps: ['store', 'power'], replies, platform, os: platform, form } });
    await toMain(game.page);
    await game.page.waitForFunction(() => BK.gfx.thrifty);
    if (platform === 'macos') {
      await game.page.evaluate(() => {
        window.__replies = { 'device.now': { ok: true, value: { lowPower: false, thermal: 'nominal' } } };
        window.__deliver({ v: 1, ev: 'app.resume', data: { reason: 'suspend' } });
      });
      await game.page.waitForFunction(() => !BK.gfx.thrifty);
      ok(await game.page.evaluate(() => !document.hidden), 'Mac refreshes power when waking without a page visibility change');
    }
    await game.page.evaluate(() => {
      const a = BK.app;
      a.motionNeedsTap = false;
      a.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' };
      a.startSingle('davos');
    });
    await racing(game.page);
    await racePower(game.page, name);
    await clean(game, name + ' graphics');
  }
}
