/* A handheld without a system keyboard and a native app with two wireless controllers. */
export async function controllers({ open, ok, wait, toMain, clean, posts }) {
  const c = await open({ phone: true, shell: { platform: 'android', os: 'android', caps: ['store', 'padRumble'] } });
  const { page } = c;
  await toMain(page);
  await page.evaluate(() => {
    window.__pads = [0, 1].map(index => ({ index, id: 'Pad ' + index, connected: true, mapping: 'standard',
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }));
    Object.defineProperty(navigator, 'getGamepads', { value: () => __pads, configurable: true });
    const A = BK.app;
    A.flow = { mode: 'gp', players: 2, racers: ['elon', 'jeff'], devices: ['pad1', 'pad0'], cc: 100, level: 'normal' };
    A.menus.open('cups');
  });
  const report = states => page.evaluate(list => __deliver({ v: 1, ev: 'pads.changed', data: {
    pads: list.map((lowBattery, slot) => ({ slot, name: 'Pad ' + slot, lowBattery })),
  } }), states);
  const note = page.locator('.pad-battery');
  await report([true, false]);
  await note.waitFor({ timeout: 8000 });
  ok((await note.textContent()).includes('Player 2'), 'battery warning uses the joined seat, not the connection order');
  await report([false, 'true']);
  await note.waitFor({ state: 'detached', timeout: 8000 });
  await report([true, true]); await note.waitFor({ timeout: 8000 });
  ok(await note.count() === 1 && (await posts(page)).every(p => p.cmd !== 'pad.light'), 'one warning for both batteries, no light request on unsupported devices');
  await report([]);
  await note.waitFor({ state: 'detached', timeout: 8000 });

  await page.evaluate(async () => {
    const A = BK.app, O = A.online = new (await import('/src/ui/online.js')).Online(A);
    await O.css;
    O.me = { id: 'm1', handle: { title: 148, number: 7135 }, rating: {} };
    window.__names = [];
    O.conn = { you: 'm1', ready: true, opts: {}, now: () => performance.now(), send: m => { if (m.t === 'name') __names.push(m.name); }, close() {} };
    O.state = 'ready'; O.leaving = false;
    O.route({ code: 'BCDF', public: false, host: 'm1', phase: 'lobby', capacity: 6, holdMs: 90000,
      rules: { mode: 'single', cc: 150, cpus: true, level: 'normal', pick: 'vote' },
      members: [{ id: 'm1', handle: O.me.handle, racer: 'elon', connected: true, name: null }] });
    __names.length = 0;
  });
  await wait(page, 500);
  const start = async () => {
    await page.evaluate(async () => {
      const M = BK.app.menus;
      M.focus(document.querySelector('.ol-name-btn'));
      (await import('/src/platform/device.js')).notePad();
      M.handle('confirm', 'pad0');
    });
    await page.locator('dialog.name-pad').waitFor({ timeout: 5000 });
  };
  const act = (...actions) => page.evaluate(list => { for (const a of list) BK.app.menus.handle(a, 'pad0'); }, actions);
  await start();
  await act('confirm', 'right', 'confirm', 'back');
  ok(await page.evaluate(() => !__names.length && !BK.app.save.roomName && document.activeElement.matches('.ol-name-btn')),
    'Back cancels a name without sending it or leaving the room');
  await start();
  await act('confirm', 'right', 'confirm', 'down', 'down', 'left', 'confirm');
  ok(await page.evaluate(() => __names.length === 1 && __names[0] === 'As' && BK.app.save.roomName === 'As'), 'a name can be entered and saved entirely with a controller');
  await start();
  for (const [width, height] of [[390, 844], [820, 1080], [1280, 720], [844, 390]]) {
    await page.setViewportSize({width, height}); await wait(page, 150);
    ok(await page.evaluate(() => {
      const el = document.querySelector('dialog.name-pad'), r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
    }), 'controller keyboard fits at ' + width + ' × ' + height);
  }
  const button = name => page.locator('dialog.name-pad').getByRole('button', { name, exact: true });
  await button('Delete').tap();
  await button('Space').tap();
  await button('B').click();
  await button('Done').tap();
  ok(await page.evaluate(() => __names.length === 2 && __names[1] === 'A B'), 'touch and mouse finish the edit and send one name');
  await start(); await act('confirm');
  await page.evaluate(() => BK.app.menus.reset('main'));
  ok(await page.evaluate(() => !document.querySelector('dialog.name-pad') && __names.length === 2), 'leaving mid-edit drops the draft');
  await clean(c, 'controller warnings and names');
}
