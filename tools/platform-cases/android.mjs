/* What only Android's app says to the page (docs/native/amendments-android.md): power and heat, the frame rate a race
   cannot reach, a phone that is unfolded, and the Back gesture on its way. Run by tools/platform-check.mjs (--only android). */
export async function androidCases({ open, ok, posts, wait, toMain, clean, racing }) {
  const deliver = (page, ev, data) => page.evaluate(([ev, data]) => window.__deliver({ v: 1, ev, data }), [ev, data]);
  const thrifty = page => page.evaluate(() => !!BK.gfx.thrifty);
  const caps = ['store', 'live', 'links', 'power', 'gameMode', 'frameRate', 'backPreview'];
  const c = await open({ phone: true, shell: { platform: 'android', os: 'android', caps, replies: { 'device.now': { ok: true, value: { mode: 'battery', thermal: 'nominal', lowPower: false, form: 'phone' } } } } });
  const { page } = c;
  await wait(page, 600);
  ok(await thrifty(page), 'Battery mode, chosen before the game was up, draws less from the start');
  await deliver(page, 'app.gameMode', { mode: 'standard' }); ok(!await thrifty(page), 'back to Standard: everything is drawn again');
  await deliver(page, 'device.power', { thermal: 'serious', lowPower: false }); ok(await thrifty(page), 'too hot draws less');
  await page.evaluate(() => BK.app.save.set('quality', 'high')); await wait(page, 1200);
  ok(!await thrifty(page), 'a Graphics setting of the player’s own stays as it is');
  await page.evaluate(() => BK.app.save.set('quality', 'auto'));
  await deliver(page, 'device.power', { thermal: 'nominal', lowPower: false });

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

  // a fast screen that the game cannot keep up with: one wish for an even 60
  await page.evaluate(() => { const A = BK.app; A.motionNeedsTap = false; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' }; A.menus.reset('main'); A.startSingle('davos'); });
  await racing(page);
  await page.evaluate(() => Object.defineProperty(BK.gfx, 'pace', { get: () => ({ frame: 12.5, beat: 8.4 }) }));
  await page.waitForFunction(() => window.__posts.some(m => m.cmd === 'screen.frameRate'), null, { timeout: 40000 }).catch(() => {});
  const asked = (await posts(page)).filter(m => m.cmd === 'screen.frameRate');
  ok(asked.length === 1 && asked[0].args.hz === 60, 'a race that keeps missing the screen’s rate asks for 60, once');
  await clean(c, 'an Android app');
}
