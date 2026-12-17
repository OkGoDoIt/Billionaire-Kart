/* Apple shells on a local page. The menu also drives Continue Cup on the downloaded Mac app. */
export async function appleCases({ open, ok, posts, toMain, clean, racing }) {
  const caps = ['store', 'power', 'haptics', 'haptics.prepare', 'services', 'services.friends', 'invite', 'menubar'];
  const replies = {
    'device.now': { ok: true, value: { lowPower: true, thermal: 'nominal' } },
    'services.status': { ok: true, value: { kind: 'gamecenter', signedIn: true } },
    'services.show': { ok: true, value: {} },
  };
  const route = ctx => ctx.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort());
  const c = await open({ phone: true, route, shell: { caps, replies, form: 'tablet', os: 'ipados' } });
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
  await page.evaluate(() => { BK.app.save.set('rumble', false); window.__previous = BK.session; BK.app.restartRace(); });
  await page.waitForFunction(() => BK.session && BK.session !== window.__previous && !BK.app.staging);
  await racing(page);
  ok((await posts(page)).filter(m => m.cmd === 'haptic.prepare').length === 1, 'a restart with Vibration off does not prepare haptics again');
  await clean(c, 'Apple game menus, graphics, and haptics');
}
