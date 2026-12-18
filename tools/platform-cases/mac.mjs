/* A desktop app behind other windows (src/platform/quiet.js): visible scenes resume when the player
   returns. A studio hidden by the racer picker stays idle. A race online goes on. */
export async function macCases({ open, wait, clean, ok, toMain, racing }) {
  const c = await open({ shell: { platform: 'desktop', os: 'macos', form: 'desktop', caps: ['store', 'links', 'window', 'quit'] } });
  const { page } = c;
  await page.waitForFunction(() => BK.app.quiet, null, { timeout: 30000 });
  const send = (ev, reason) => page.evaluate(([ev, reason]) => window.__deliver({ v: 1, ev, data: { reason } }), [ev, reason]);
  const away = async () => { await send('app.pause', 'blur'); await wait(page, 900); };
  /** How far the game's own clocks go, and how many pictures are drawn, in a second. */
  const moves = () => page.evaluate(async () => {
    const A = BK.app, g = A.gfx, real = g.render; let drawn = 0, frames = 0;
    g.render = function (...a) { drawn++; return real.apply(this, a); };
    const at = () => A.session ? A.session.race.time + (A.session.view.time || 0) : A.showroom ? A.showroom.t : 0, t0 = at(), end = performance.now() + 1000;
    while (performance.now() < end) { await new Promise(r => requestAnimationFrame(r)); frames++; }
    delete g.render; return { time: at() - t0, drawn, frames };
  });
  const still = m => m.time === 0 && m.drawn <= 5, live = m => m.time > 0 && m.drawn > m.frames * 0.8;
  const say = m => `${m.time.toFixed(2)} s, ${m.drawn} of ${m.frames} frames`;
  const blinks = () => page.evaluate(() => document.getAnimations().filter(a => a.effect?.getTiming().iterations === Infinity).map(a => a.playState).join());
  ok(await blinks() === 'running', 'behind another window: the title\'s prompt moves while the player looks: ' + await blinks());
  await away();
  let m = await moves();
  ok(still(m) && await blinks() === 'paused', `behind another window: the race behind the title stands still, and so does the prompt: ${say(m)}`);
  await send('app.resume', 'suspend'); m = await moves();
  ok(still(m), 'behind another window: a Mac that wakes up is not a player who is back: ' + say(m));
  await send('app.resume', 'blur'); m = await moves();
  ok(live(m) && await blinks() === 'running', 'back: everything moves at once: ' + say(m));
  await toMain(page);
  await page.evaluate(() => { const A = BK.app; A.flow = { mode: 'timetrial', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A.menus.reset('main'); A.menus.open('racers', { player: 0 }); });
  await page.waitForFunction(() => BK.app.showroom && !BK.app.wipe.active, null, { timeout: 30000 });
  await away(); m = await moves(); await send('app.resume', 'blur'); const covered = await moves();
  ok(still(m) && still(covered), `the picker keeps the covered studio idle, even after resume: ${say(m)}; ${say(covered)}`);
  const selected = () => page.locator('.racer-tile.sel').getAttribute('aria-label');
  const first = await selected();
  await page.keyboard.press('ArrowRight');
  ok(await selected() !== first, 'after resume the keyboard still changes the racer');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'setup' && !BK.app.wipe.active);
  await away(); m = await moves(); await send('app.resume', 'blur'); const turning = await moves();
  ok(still(m) && live(turning), `the visible studio rests behind another window and moves on return: ${say(m)}; ${say(turning)}`);
  // a race of the player's own: the flyover waits for them
  await page.evaluate(() => { const A = BK.app; A.motionNeedsTap = false; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 150, level: 'normal' }; A.startSingle('silicon-valley'); });
  await page.waitForFunction(() => BK.app.session && !BK.app.attract && BK.app.session.phase === 'intro' && !BK.app.wipe.active, null, { timeout: 90000 });
  await away(); m = await moves();
  ok(still(m) && await page.evaluate(() => BK.app.session.phase === 'intro'), 'the flyover waits behind another window: ' + say(m));
  await send('app.resume', 'blur');
  await page.evaluate(() => BK.session.skipIntro()); await racing(page);
  ok(await page.evaluate(() => BK.app.session.phase === 'racing'), 'back: the race starts');
  // a race just over still reports its result, and one with others never stops
  const rules = await page.evaluate(async () => {
    const { Quiet } = await import('/src/platform/quiet.js');
    const q = session => { const x = new Quiet({ session, attract: false, wipe: { active: false } }); x.since = performance.now() - 5000; return x.holds(); };
    return [q({ race: { state: 'racing' } }), q({ net: {}, race: { state: 'racing' } }), q({ race: { state: 'done' }, reported: false }), q({ race: { state: 'done' }, reported: true })].join();
  });
  ok(rules === 'true,false,false,true', 'a race with others, and a result not saved yet, are never held: ' + rules);
  await clean(c, 'behind another window');
}
