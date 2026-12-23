/* What playing on a TV and the two guides tell the tally (src/game/tv-tally.js, src/ui/play-on-tv.js), with the real menus
   and a stand-in app: one that gives its reasons, and one from before it could. The times and the rarer turns are in
   tools/tally-check.mjs. */
import { listener, SITE } from './said.mjs';

export async function tvTallyCases({ open, ok, clean, pads }) {
  const TV = { w: 3840, h: 2160, hz: 60 }, on = { external: TV, using: 'external' }, here = { external: TV, using: 'device' }, none = { external: null, using: 'device' };
  const steps = [[8200, 'found'], [7900, 'auto'], [7100, 'opening'], [12, 'timeout']];
  const NEW = ['store', 'links', 'externalDisplay', 'display.controller', 'display.automatic', 'system.bluetooth'], OLD = ['store', 'links', 'externalDisplay', 'display.controller'];
  const deliver = (page, ev, data) => page.evaluate(async m => { __deliver(m); await new Promise(r => setTimeout(r, 0)); }, { v: 1, ev, data });
  const display = (page, d) => deliver(page, 'display.changed', d);
  const at = (page, name) => page.waitForFunction(name => BK.app.menus.screen?.spec.name === name, name);
  const press = (page, name) => page.locator('.menu-screen').getByRole('button', { name }).first().tap();
  const app = async ({ caps = NEW, query = '?go=tv', first = ['tv'], more = {}, route, ...how } = {}) => {
    const tally = listener();
    const c = await open({ phone: true, query, first, init: pads, initArg: 0, shell: { mode: 'bundled', site: SITE, caps, ...more }, route: async ctx => { await tally.route(ctx); await route?.(ctx); }, ...how });
    return { ...c, tally, said: name => tally.said(c.page, name) };
  };
  const short = list => list.map(e => [e.n, ...['why', 'by', 'to', 'guide', 'from', 'did'].map(k => e.p[k]).filter(v => v !== undefined), ...(e.p.again ? ['again'] : [])].join(' ')).join(', ');
  const start = async page => {
    await page.evaluate(() => { const a = BK.app; a.motionNeedsTap = false; a.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal', cpus: false }; a.startSingle('silicon-valley'); });
    await page.waitForFunction(() => !BK.app.attract && !BK.app.staging && BK.app.session && !BK.app.menus.visible, null, { timeout: 120000 });
    await page.evaluate(() => BK.app.session.skipIntro());
    await page.waitForFunction(() => BK.app.session.phase === 'racing', null, { timeout: 120000 });
  };

  // the app that gives its reasons: a move that fails, one that works, a race, the TV gone in the middle, and again
  {
    const c = await app(), { page, said } = c;
    await display(page, { ...here, link: 'airplay' });
    await display(page, { ...here, link: 'airplay', failed: true, why: 'no_scene', by: 'auto', ms: 5012, steps });
    ok(!await page.locator('.tv-status').first().innerText(), 'TV tally: a failed move that nobody asked for shows nothing');
    await display(page, { ...on, link: 'airplay', by: 'auto', ms: 812 });
    await at(page, 'main');
    const first = await said(/^(tv_|guide_)/), [found, fail, moved, guide] = first.map(e => e.p);
    ok(short(first) === 'tv_found, tv_fail no_scene auto, tv_on auto, guide_close tv main moved', 'TV tally: found, failed, moved, and the guide closed by that: ' + short(first));
    ok(found.screen === 'tv' && found.w === 3840 && found.link === 'airplay' && !found.racing && fail.ms === 5012 && fail.steps.length === 4 && fail.trail.length > 1 && fail.nth === 1 && moved.ms === 812 && moved.controls === 'handset' && moved.nth === 2 &&
      guide.tabs.join() === 'airplay,ready' && guide.tv && guide.seconds >= 0, 'TV tally: with the app’s own figures: ' + JSON.stringify([found, fail, moved, guide]));
    await page.waitForTimeout(700);
    ok(c.tally.got.some(b => b.e.some(e => e.n === 'tv_fail')), 'TV tally: a failed move does not wait for the next batch');
    await deliver(page, 'display.input', { action: 'down' });
    await start(page);
    await page.waitForFunction(() => BK.app.session.tally.checkpoint > 0);
    await display(page, { ...none, why: 'lost', steps });
    ok(!(await said(/^tv_off/)).length, 'TV tally: a loss waits until it is clear that the phone was not locked');
    await page.waitForTimeout(5200);
    const [off] = await said(/^tv_off/), races = await said(/^race_(start|progress)/);
    ok(off.p.why === 'lost' && off.p.racing && off.p.races === 1 && off.p.finished === 0 && off.p.first_input > 0 && off.p.seconds >= off.p.first_input - 1 && off.p.link === 'airplay' && off.p.steps.length === 4 && races.length >= 2 && races.every(e => e.p.tv === true), 'TV tally: lost in the middle of a race that was on the TV: ' + JSON.stringify(off.p));
    for (let i = 0; i < 3; i++) { await display(page, { ...on, link: 'airplay', by: 'auto', ms: 700 }); await display(page, { ...none, why: 'lost', steps }); }
    const drops = await said(/^tv_drops/), found2 = await said(/^tv_found/);
    ok(drops.length === 1 && drops[0].p.times === 3 && drops[0].p.steps.length === 4 && drops[0].p.trail.length && found2.length === 2, 'TV tally: the third loss is a problem, once: ' + JSON.stringify(drops.map(e => e.p.times)) + ' of ' + found2.length + ' connections');
    await page.waitForTimeout(700);
    ok(c.tally.got.at(-1).v.tv === true, 'TV tally: the visit says it was on a TV');
    // Play here on the phone, then nobody presses anything
    await display(page, { ...on, link: 'airplay', by: 'player', ms: 640 });
    await page.evaluate(() => BK.app.pause()); await at(page, 'pause');
    await page.evaluate(() => { const real = Date.now; window.__skew = ms => { const from = real; Date.now = () => from() + ms; }; });
    await page.waitForTimeout(1200); ok(!(await said(/^tv_idle/)).length, 'TV tally: a menu that has just come up is not idle');
    await page.evaluate(() => __skew(46000)); await page.waitForTimeout(2500);
    const idle = await said(/^tv_idle/);
    ok(idle.length === 1 && idle[0].p.screen === 'pause' && idle[0].p.controls === 'handset', 'TV tally: 45 seconds of a paused race with nothing pressed, once: ' + JSON.stringify(idle.map(e => e.p)));
    await display(page, { ...here, link: 'airplay', why: 'play_here' });
    const back = (await said(/^tv_off/)).at(-1);
    ok(back.p.why === 'play_here' && back.p.first_input === null && !back.p.steps, 'TV tally: Play here: ' + JSON.stringify(back.p));
    await clean(c, 'TV tally');
  }

  // the page is loaded again while the game is on the TV
  {
    const c = await app({ query: '?go=options', first: ['options'], init: () => {   // the app says where the game is once a page says hello
      const d = sessionStorage.getItem('tv'), post = window.BKShell?.post;
      if (d && post) BKShell.post = text => { post(text); if (JSON.parse(text).cmd === 'app.hello') __deliver({ v: 1, ev: 'display.changed', data: JSON.parse(d) }); };
    } }), { page, said } = c;
    await display(page, here); await display(page, { ...on, by: 'auto', ms: 800 });
    await page.evaluate(d => sessionStorage.setItem('tv', JSON.stringify(d)), on);
    await page.waitForTimeout(1500);
    await page.reload();
    await page.waitForFunction(() => window.BK?.app?.menus?.screen, null, { timeout: 120000 });
    await display(page, { ...here, why: 'game' });
    const all = await said(/^tv_/), visits = new Set(all.map(e => e.visit));
    ok(short(all) === 'tv_found, tv_on auto, tv_off page_ended, tv_found, tv_on again, tv_off game' && visits.size === 2 && all[2].p.seconds >= 1, 'TV tally: a reload on the TV ends one time there and begins the next, each once: ' + short(all));
    await clean(c, 'TV tally over a reload');
  }

  // the app from before the reasons, and every way out of the "TV connected" panel
  {
    const c = await app({ caps: OLD }), { page, said } = c, reopen = async () => { await page.evaluate(() => { BK.app.menus.reset('main'); BK.app.menus.open('tv'); }); await at(page, 'tv'); };
    const fresh = async name => { const all = await said(name), list = all.slice(seen); seen = all.length; return list; }; let seen = 0;
    const kinds = /^(tv_|guide_)/;
    await display(page, here); await press(page, /Use iPhone as controller/);
    await display(page, { ...here, failed: true });
    let got = await fresh(kinds);
    ok(short(got) === 'tv_found, tv_choice handset, tv_fail unknown player' && got[2].p.ms >= 0 && !('link' in got[2].p) && !('steps' in got[2].p) && got[2].p.trail.length > 1, 'TV tally, older app: a failure without a reason says that it has none: ' + short(got));
    await press(page, /Use iPhone as controller/); await page.locator('.tv-status').getByText(/move the game/).waitFor({ timeout: 9000 });
    await display(page, { ...here, failed: true });
    got = await fresh(kinds);
    ok(short(got) === 'tv_choice handset, tv_fail unknown player' && got[1].p.ms >= 5900 && got[1].p.nth === 2, 'TV tally, older app: no answer in six seconds is one failure, however late the app says so: ' + short(got));
    await press(page, /Use iPhone as controller/); await press(page, 'Cancel'); await at(page, 'main');
    ok(short(got = await fresh(kinds)) === 'tv_choice handset, guide_close tv main none', 'TV tally: Cancel is no failure: ' + short(got));
    await reopen(); await press(page, /Use iPhone as controller/); await page.waitForTimeout(300); await display(page, on); await at(page, 'main');
    got = await fresh(kinds);
    ok(short(got) === 'tv_choice handset, tv_on player, guide_close tv main moved' && got[1].p.ms >= 250 && got[1].p.nth === 3, 'TV tally, older app: a move that was asked for is measured here: ' + JSON.stringify(got[1]?.p));
    await reopen(); await press(page, /Keep playing on TV/); await at(page, 'main');
    await reopen(); await press(page, /Need help/); await press(page, /Back to setup/); await press(page, /Play here/); await display(page, here); await at(page, 'main');
    got = await fresh(kinds);
    ok(short(got) === 'tv_choice keep, guide_close tv main none, tv_choice help, tv_choice here, guide_close tv main none, tv_off' && got[4].p.tabs.join() === 'ready,help,ready' && got[4].p.tv, 'TV tally, older app: Keep playing, help, and Play here, which came back for no reason given: ' + short(got));
    await reopen(); await press(page, /Keep mirroring/); await at(page, 'main');
    await reopen(); await press(page, 'Controllers'); await at(page, 'together');
    ok(short(got = await fresh(kinds)) === 'tv_choice keep, guide_close tv main none, tv_choice controllers, guide_close tv main controllers', 'TV tally: Keep mirroring, and on to the controllers: ' + short(got));
    await reopen(); await press(page, /With friends/); await display(page, on); await at(page, 'privateRoom');
    got = await fresh(kinds);
    ok(short(got) === 'guide_close together tv none, tv_choice friends, tv_on player, guide_close tv main moved', 'TV tally: With friends moves first: ' + short(got));
    await display(page, none);
    ok(short(got = await fresh(kinds)) === 'tv_off' && !('why' in got[0].p), 'TV tally, older app: a TV that is gone has no reason either: ' + short(got));
    await clean(c, 'TV tally, older app');
  }

  // a gamepad that goes while the game is on its way
  {
    const c = await app({ caps: OLD }), { page, said } = c;
    await display(page, here); await page.evaluate(() => __plug(true)); await press(page, /Use gamepad/); await page.evaluate(() => __plug(false));
    await page.locator('.tv-status').getByText(/move the game/).waitFor();
    await page.evaluate(() => __plug(true)); await press(page, /Use gamepad/); await display(page, on); await at(page, 'main');
    await page.evaluate(() => { const p = __padList[0]; p.buttons[0].pressed = true; p.buttons[0].value = 1; }); await page.waitForTimeout(400);
    await display(page, here);
    const all = await said(/^tv_/);
    ok(short(all) === 'tv_found, tv_choice pad, tv_fail unknown player, tv_choice pad, tv_on player, tv_off' && all[4].p.controls === 'pad' && all[5].p.first_input !== null && !JSON.stringify(all[5].p).includes('button'), 'TV tally: with a gamepad, whose first press counts and is not named: ' + short(all) + ' ' + all[5]?.p.first_input);
    await clean(c, 'TV tally with a gamepad');
  }

  // each way out of Play together, from How to play
  {
    const c = await app({ query: '?go=howto', first: ['howto'] }), { page, said } = c;
    await page.waitForFunction(() => BK.app.canPair(), null, { timeout: 10000 });
    const go = async (...presses) => { await page.evaluate(() => { BK.app.online?.exit?.(); BK.app.menus.reset('main'); BK.app.menus.open('howto'); BK.app.menus.open('together'); }); await at(page, 'together'); for (const p of presses) await press(page, p); }, back = () => deliver(page, 'app.back', {});
    await go(); await back(); await go('Gamepads', 'Phone', 'Friends'); await back(); await go('Gamepads', /Connect a controller/); await back(); await go('Phone', /Phone controllers|Pair a phone/); await go('Add players'); await go('Join a race');
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name !== 'together');
    const all = await said(/^(tv_|guide_)/), told = all.map(e => [e.p.guide, e.p.from, e.p.tabs?.join('+'), e.p.did].join(' ')).join(', ');
    ok(told === 'together howto friends none, together howto friends+pads+pair+friends none, together howto friends+pads controllers, together howto friends+pair pair, together howto friends add_players, together howto friends join' && all.every(e => e.p.tv === false),
      'TV tally: each way out of Play together: ' + told);
    await clean(c, 'Play together tally');
  }

  // statistics turned off in the App Store's edition: nothing is recorded, kept, or sent
  {
    const c = await app({ route: ctx => ctx.route('**/src/core/edition.js', r => r.fulfill({ contentType: 'text/javascript', body: "export default 'store';" })) }), { page } = c;
    await page.evaluate(() => BK.app.shareStatistics(false));
    await page.waitForTimeout(700); const before = c.tally.got.length;
    await display(page, { ...here, link: 'cable', failed: true, why: 'no_move', by: 'auto', ms: 3, steps }); await press(page, /Use iPhone as controller/); await display(page, { ...on, link: 'cable', by: 'player', ms: 700 }); await at(page, 'main');
    await deliver(page, 'display.input', { action: 'down' }); await page.waitForTimeout(1500); await display(page, { ...none, why: 'lost', steps });
    await page.waitForTimeout(1500);
    const kept = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('billionaire-kart-tally')).join());
    ok(c.tally.got.length === before && kept === 'billionaire-kart-tally-on', 'TV tally: with statistics off, nothing at all: ' + kept);
    await clean(c, 'TV tally, statistics off');
  }

  // a browser, with a server beside it: no word of a TV, only how the guide was used
  {
    const got = [], c = await open({ phone: true, query: '?go=tv', first: ['tv'], init: () => Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/27.0 Mobile Safari/604.1' }),
      route: async ctx => {
        await ctx.route('**/src/core/server.js', async r => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace('5[23]\\d\\d', '\\d+') }); });
        await ctx.route('**/api/**', r => { if (r.request().url().endsWith('/api/tally')) got.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 204 }); });
      } });
    const { page } = c;
    await press(page, 'HDMI'); await press(page, 'Done'); await at(page, 'main');
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide'))); await page.waitForTimeout(500);
    const all = got.flatMap(b => b.e), guide = all.find(e => e.n === 'guide_close');
    ok(all.some(e => e.n === 'boot') && !all.some(e => /^tv_/.test(e.n)) && !got.some(b => 'tv' in b.v) && guide?.p.tabs.join() === 'airplay,hdmi' && guide.p.tv === false && guide.p.did === 'none', 'TV tally: a browser has no TV to tell of: ' + [...new Set(all.map(e => e.n))].join());
    await clean(c, 'TV tally in a browser');
  }
}
