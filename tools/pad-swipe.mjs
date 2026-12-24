/* The phone as a trackpad for the menus of another screen (src/pad/swipe.js), with real touches on the page a phone opens:
   how many steps each kind of swipe makes, what a tap does and does not do, and what each of them is felt as.
   Run by tools/pad-check.mjs. */
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function swiping(browser, base, ok) {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: 'block' });
  try {
    await ctx.addInitScript(() => { window.felt = []; Object.defineProperty(navigator, 'vibrate', { configurable: true, value: ms => { felt.push([].concat(ms).join()); return true; } }); });
    const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
    page.on('pageerror', e => ok(false, 'swiping: ' + e.message));
    await page.goto(base + 'pad/'); await page.waitForFunction(() => window.BKPad && document.fonts.status === 'loaded');
    const show = game => page.evaluate(async game => {
      const roster = (await import('/src/content/racers.js')).RACERS.map(r => [r.id, r.name, '#' + r.color.toString(16).padStart(6, '0')]);
      const press = BKPad.press;
      if (!window.pressed) { window.pressed = []; BKPad.press = name => { pressed.push(name); return press.call(BKPad, name); }; }
      BKPad.link.text = () => {}; BKPad.join = () => {};
      BKPad._set({ link: 'on', why: null, screen: true, roster, rolls: [], code: 'KMRT', pairing: false });
      BKPad._game({ p: 1, racer: 'holmes', phase: 'menu', next: true, chosen: true, taken: {}, lead: true, nav: true, ...game });
    }, game);
    // the times are the gesture's own, so that a busy computer does not make a slow swipe out of a fast one
    let clock = 0;
    const wait = ms => { clock += ms; return sleep(ms); };
    const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: clock / 1000, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    /** A thumb through these points, ms apart. rest: how long it stays before it lifts. */
    const drag = async (points, { ms = 8, rest = 0, lift = true } = {}) => {
      const [first, ...more] = points; clock = Date.now(); await send('touchStart', [first]);
      for (const p of more) { await wait(ms); await send('touchMove', [p]); }
      await wait(rest);
      if (lift) await send('touchEnd', []);
    };
    const line = (x, y, dx, dy, n) => Array.from({ length: n + 1 }, (_, i) => [x + dx * i / n, y + dy * i / n]);
    /** What a gesture came to, once everything has run out. */
    const after = async (gesture, run = 700) => {
      await page.evaluate(() => { pressed.length = felt.length = 0; BKPad.edge = null; });
      await gesture(); await sleep(run);
      return page.evaluate(() => ({ made: pressed.join(' '), felt: felt.join(' ') }));
    };
    const is = (got, made, what) => ok(got.made === made, `swipe: ${what}${got.made === made ? '' : ` (${got.made || 'nothing'})`}`);
    await show({});

    is(await after(() => drag(line(300, 200, 34, 0, 3))), 'right', 'a small flick is one step');
    is(await after(() => drag(line(300, 250, 6, -80, 3), { ms: 5 })), 'up', 'and so is a quick, longer one, whatever its speed');
    is(await after(() => drag(line(600, 120, -85, 12, 14), { ms: 16 })), 'left', 'or a slow one of the same length, on any part of the phone');
    const long = await after(() => drag(line(200, 200, 180, 8, 30), { ms: 14, rest: 160 }));
    is(long, 'right right right right', 'a longer swipe takes the choice along, notch by notch');
    ok(long.felt === '8 8 8 8', `swipe: each step is felt (${long.felt})`);
    const glide = await after(() => drag(line(160, 220, 260, 0, 9), { ms: 6 }), 1300);
    const steps = glide.made.split(' ').length;
    ok(steps >= 7 && steps <= 9 && /^(right ?)+$/.test(glide.made), `swipe: a long, fast one glides on, and not far (${steps} steps)`);
    is(await after(async () => { await drag(line(160, 220, 260, 0, 9), { ms: 6 }); await drag([[400, 200]], { rest: 60 }); await page.evaluate(() => { pressed.length = 0; }); }), '', 'a touch stops the glide, and chooses nothing');
    is(await after(() => drag(line(300, 200, 90, 0, 5), { rest: 900 })), 'right', 'a thumb that rests on the glass moves nothing');
    is(await after(() => drag([...line(300, 200, 104, 0, 8), ...line(404, 200, -50, 0, 6)], { rest: 160 })), 'right right left', 'turning round goes back from where it turned');
    is(await after(() => drag([...line(300, 150, 60, 0, 6), ...line(360, 150, 0, 60, 6)], { rest: 160 })), 'right down', 'one swipe can go round a corner');

    const tap = await after(() => drag([[420, 250]], { rest: 60 }));
    is(tap, 'confirm', 'a tap anywhere is OK'); ok(tap.felt === '18', `swipe: and is felt as one (${tap.felt})`);
    is(await after(() => drag([[420, 250]], { rest: 600 })), '', 'a thumb laid down and lifted again is not');
    const at = await page.locator('.pad-ok').boundingBox(), oks = [at.x + at.width / 2, at.y + at.height / 2];
    is(await after(() => drag([oks], { rest: 600 })), 'confirm', 'on OK itself a slow press counts');
    is(await after(() => drag(line(...oks, -60, 0, 4))), 'left', 'a swipe that starts on OK is a swipe');
    is(await after(() => page.locator('.pad-ok').focus().then(() => page.keyboard.press('Enter'))), 'confirm', 'and a key on OK is one OK');
    const backAt = await page.locator('.pad-back button').boundingBox();
    is(await after(() => drag([[backAt.x + backAt.width + 12, backAt.y + 20]], { rest: 40 })), '', 'a tap that just misses Back chooses nothing');
    const back = await after(() => page.locator('.pad-back button').tap());
    is(back, 'back', 'Back is Back'); ok(back.felt === '12', `swipe: felt lighter than OK (${back.felt})`);
    const reader = await after(() => page.getByRole('button', { name: 'Down', exact: true }).evaluate(b => b.click()));
    is(reader, 'down', 'a screen reader has the four directions as buttons');

    // the end of a list: the screen says so, and pressing on is felt as nothing but that
    const wall = await after(async () => {
      await drag(line(300, 200, 40, 0, 4)); await page.evaluate(() => BKPad._heard({ t: 'fx', m: { h: ['uiEdge', 0] } }));
      await sleep(200); await drag(line(300, 200, 40, 0, 4)); await sleep(100); await drag(line(300, 200, -40, 0, 4));
    });
    ok(wall.made === 'right right left' && wall.felt === '8 36 8', `swipe: the end of a list is a thud, and going on that way no tick (${wall.felt})`);

    // both thumbs, and a race under them afterwards
    await page.evaluate(() => { pressed.length = 0; });
    clock = Date.now();
    await send('touchStart', [[200, 250]]); await wait(20); await send('touchStart', [[200, 250], [650, 200]]); await wait(50); await send('touchEnd', [[200, 250]]); await wait(50); await send('touchEnd', []);
    ok(await page.evaluate(() => pressed.join() === 'confirm'), `swipe: two thumbs that tap together choose once (${await page.evaluate(() => pressed.join(' '))})`);
    // the gas thumb in a race: where it is, without a look (8: on the gas, 18: the item is away, 28: on the brake)
    await show({ phase: 'race', nav: false, item: 'boost', img: 'boost', say: 'Funding Round', ready: true }); await page.waitForSelector('.pad.road .tc-foot');
    const x = 650, home = 250, to = y => [x, y], up = [to(235), to(215), to(195), to(185)];
    const thumb = async (points, what, expected) => { const got = await after(() => drag([to(home), ...points], { ms: 12, rest: 40 }), 120); ok(got.felt === expected, `pedal: ${what} (${got.felt})`); };
    await thumb([...up, to(215), to(232), to(246), to(252)], 'a flick uses the item, and back on the gas is felt', '8 18 8');
    await thumb([...up, to(215), to(245), to(262), to(285)], 'too far, onto the brake, is felt as that', '8 18 8 28');
    await thumb([...up, to(290)], 'also in one go', '8 18 28');
    await thumb([to(262), to(285), to(262), to(250)], 'and so is the way back from the brake', '8 28 8');
    await thumb([to(244), to(256), to(243), to(251)], 'a thumb that only drives is left in peace', '8');
    await page.evaluate(() => BKPad._game({ ...BKPad.state.game, item: null, img: null, say: null }));
    await thumb([...up, to(215), to(246)], 'with no item a flick is no click, and the gas is still found', '8 8');
    await show({});

    // the names of a race, and the rumble that comes along with them for phones that know no names
    const hits = await after(() => page.evaluate(() => { BKPad._heard({ t: 'fx', m: { h: ['hit', 1], r: [1, 1, 520] } }); BKPad._heard({ t: 'fx', m: { h: ['bump', 0.2] } }); }));
    ok(hits.felt === '320', `felt: a hit is felt once, and a bump does not cut it short (${hits.felt})`);
    const older = await after(() => page.evaluate(() => BKPad._heard({ t: 'fx', m: { r: [1, 0.8, 380] } })));
    ok(older.felt === '320', `felt: a screen from before the names still rumbles (${older.felt})`);
    const paused = await after(async () => { await page.evaluate(() => BKPad._heard({ t: 'fx', m: { h: ['hit', 1] } })); await page.evaluate(() => { BKPad._heard({ t: 'fx', m: { r: [0, 0, 0] } }); BKPad.feel('uiMove'); BKPad.haptics.app = { save: { settings: { rumble: false } } }; BKPad.feel('hit'); BKPad.haptics.app = null; }); });
    ok(paused.felt === '320 0 8', `felt: a pause ends a rumble, and Vibration off means off (${paused.felt})`);
    const names = await after(() => page.evaluate(() => { for (const h of [['nothing'], ['constructor', 1], ['warning', 'x'], [null]]) BKPad._heard({ t: 'fx', m: { h } }); }));
    ok(names.felt === '20,60,20', `felt: a name this copy does not know is passed over (${names.felt})`);
  } finally { await ctx.close(); }
}
