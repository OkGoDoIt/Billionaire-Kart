/* platform-check's cases for a game service's boards and challenges (src/ui/boards.js, src/platform/services.js):
   which finished runs reach the app, and where the two buttons stand. `t` is the check's own tools. */
import { listener, SITE } from './said.mjs';

export default async function gamecenterCases({ open, ok, posts, wait, toMain, clean, phones = [true, false] }) {
  const CAPS = ['store', 'links', 'services', 'services.achievements', 'services.leaderboards', 'services.challenges'];
  const status = value => ({ 'services.status': { ok: true, value: { kind: 'gamecenter', ...value } }, 'services.show': { ok: true, value: {} }, 'services.challenge': { ok: true, value: {} } });
  const IN = status({ signedIn: true, alias: 'Tester', challenges: true });

  // what reaches the board: every honest run, whoever is signed in
  const sent = page => page.evaluate(async () => {
    const S = BK.app.services, { TRIAL_FLOOR_MS } = await import('/src/content/achievements.js'), floor = TRIAL_FLOOR_MS.davos / 1000, out = {};
    const run = (key, time, { cc = 150, trackId = 'davos', mode = 'timetrial', estimated = false, auto = false, isPlayer = true } = {}) => {
      const n = window.__posts.length;
      S.raceDone({ config: { trackId, cc, mode }, ach: auto ? null : { ended: true, session: { race: { players: [] } } } }, [{ isPlayer, estimated, time, racer: { id: 'elon' } }]);
      out[key] = window.__posts.slice(n).filter(m => m.cmd === 'leaderboard.submit').map(m => m.args);
    };
    run('best', floor + 20); run('slower', floor + 31.5); run('floor', floor - 0.001); run('class', floor + 20, { cc: 100 }); run('quick', floor + 20, { mode: 'race' });
    run('estimated', floor + 20, { estimated: true }); run('auto', floor + 20, { auto: true }); run('rival', floor + 20, { isPlayer: false }); run('lab', 300, { trackId: '_lab' });
    return { out, best: Math.round((floor + 20) * 1000), slower: Math.round((floor + 31.5) * 1000) };
  });
  const result = page => page.evaluate(async cc => {
    const { RACER_BY_ID } = await import('/src/content/racers.js'), { TRACK_BY_ID } = await import('/src/content/tracks.js'), A = BK.app;
    for (const cls of [cc, 100]) {
      A.flow = { mode: 'timetrial', players: 1, devices: ['any'], racers: ['elon'], cc: cls };
      A.menus.reset('results', { results: [{ isPlayer: true, rank: 1, racer: RACER_BY_ID.elon, time: 101.616, bestLap: 33.2, playerIndex: 0, kart: { lapTimes: [34, 33.2, 34.4], isPlayer: true }, stats: {} }], track: TRACK_BY_ID['apple-park'], records: null, trialCc: cls, trialBest: 103.2 });
      if (cls === cc) { window.__had = [...document.querySelectorAll('.trial-boards .btn-label')].map(b => b.textContent); for (const b of document.querySelectorAll('.trial-boards .btn')) { b.click(); await new Promise(r => setTimeout(r, 60)); } }
    }
    const other = document.querySelectorAll('.trial-boards').length;
    A.menus.reset('main'); A.menus.open('records');
    const races = document.querySelectorAll('.rec-btn').length; [...document.querySelectorAll('.record-modes .chip')].at(-1).click();
    const rows = [...document.querySelectorAll('.records tbody tr')], buttons = rows.map(r => r.querySelector('.rec-btn')).filter(Boolean);
    rows.find(r => /Apple Park/.test(r.textContent))?.querySelector('.rec-btn')?.click();
    await new Promise(r => setTimeout(r, 60));
    return { had: window.__had, other, races, rows: rows.length, buttons: buttons.length, asked: window.__posts.filter(m => /^services\.(show|challenge)$/.test(m.cmd)).map(m => [m.cmd, m.args]) };
  }, 150);

  for (const phone of phones) {
    const c = await open({ phone, shell: { caps: CAPS, replies: IN } });
    await toMain(c.page);
    const s = await sent(c.page), board = { board: 'tt150_davos' };
    ok(JSON.stringify(s.out) === JSON.stringify({ best: [{ ...board, value: s.best }], slower: [{ ...board, value: s.slower }], floor: [], class: [], quick: [], estimated: [], auto: [], rival: [], lab: [] }),
      'boards: every finished 150cc trial is sent, slower ones too, and nothing impossible, estimated, or driven by the autopilot: ' + JSON.stringify(s.out));
    const r = await result(c.page);
    ok(r.had.join() === 'Leaderboard,Challenge friends' && r.other === 0, 'boards: both buttons after a 150cc trial, and none after one at 100cc: ' + r.had.join());
    ok(r.races === 0 && r.rows > 10 && r.buttons === r.rows, `Records: a board for each of ${r.rows} tracks under Time Trial, and none under Races`);
    const apple = 'tt150_apple-park';
    ok(JSON.stringify(r.asked) === JSON.stringify([['services.show', { view: 'leaderboard', board: apple }], ['services.challenge', { board: apple }], ['services.show', { view: 'leaderboard', board: apple }]]),
      'boards: each button asks the app for the right track: ' + JSON.stringify(r.asked));
    // A signed-in device can lose its connection while Records is open. Stay on the same row for retry.
    const trophy = c.page.locator('.rec-btn').first(), tap = () => phone ? trophy.tap() : trophy.click();
    const shows = async () => (await posts(c.page)).filter(m => m.cmd === 'services.show').length;
    const before = await shows();
    // The app's files stay available on the device, including images still loading in the background.
    await c.page.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }));
    await tap();
    ok(await shows() === before && await c.page.evaluate(() => !!BK.app.note?.el.offsetHeight), 'offline: no system overlay and a visible explanation');
    await c.page.evaluate(() => { delete navigator.onLine; });
    await c.page.evaluate(() => { window.__replies = { 'services.show': { ok: false, error: { code: 'unavailable', message: 'offline' } } }; });
    await tap(); await wait(c.page, 100);
    ok(await shows() === before + 1 && await c.page.evaluate(() => !!BK.app.note?.el.offsetHeight), 'a native refusal also leaves Records usable');
    await c.page.evaluate(() => { delete window.__replies; });
    await tap(); await wait(c.page, 100);
    ok(await shows() === before + 2 && await c.page.evaluate(() => !BK.app.note), 'reconnected: the same trophy opens without a stale warning');
    await clean(c, 'boards');
  }
  // what the tally hears of the service's own screens: which was asked for, from where, and whether it opened
  {
    const tally = listener(), c = await open({ phone: true, shell: { mode: 'bundled', site: SITE, caps: [...CAPS, 'services.dashboard'], replies: IN }, route: tally.route });
    await toMain(c.page);
    await c.page.evaluate(async () => {
      const A = BK.app, S = A.services, refuse = (code, message) => { window.__replies = { 'services.show': { ok: false, error: { code, message } } }; };
      await S.show(); A.menus.open('records');
      await S.show('leaderboard', 'tt150_davos'); await S.challenge('tt150_davos');
      refuse('unavailable', 'offline'); await S.show('leaderboard', 'tt150_davos');
      refuse('failed', 'Ada is not signed in'); await S.show('achievements');
      delete window.__replies;
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }); await S.show('leaderboard', 'tt150_davos'); delete navigator.onLine;
      await S.show('addFriends');
      window.__deliver({ v: 1, ev: 'services.changed', data: { signedIn: true, multiplayerRestricted: true } }); await new Promise(r => setTimeout(r, 50));
      await S.show('playTogether');
    });
    const told = (await tally.said(c.page, /^gamecenter_open/)).map(e => [e.p.view, e.p.from, e.p.ok, e.p.why].filter(v => v !== undefined).join(' ')).join(', ');
    ok(told === 'dashboard main true, leaderboard records true, challenge records true, leaderboard records false offline, achievements records false failed, leaderboard records false offline, addFriends records false unavailable, playTogether records false restricted',
      'Game Center: each screen asked for, and why one did not open, in fixed words: ' + told);
    await clean(c, 'Game Center tally');
  }
  // signed out: the time still goes to the app, which keeps it; there is nothing to open
  {
    const c = await open({ shell: { mode: 'bundled', caps: [...CAPS, 'services.forget'], replies: status({ signedIn: false }) } });
    await toMain(c.page);
    const s = await sent(c.page), r = await result(c.page);
    ok(s.out.best.length === 1 && !r.had.length && !r.buttons, 'signed out: a time is still handed over, and no button leads nowhere');
    // signed in later, with a board but no challenges (before iOS 26, or none in App Store Connect)
    await c.page.evaluate(() => window.__deliver({ v: 1, ev: 'services.changed', data: { signedIn: true, alias: 'Tester', challenges: false } }));
    await wait(c.page, 200);
    ok((await result(c.page)).had.join() === 'Leaderboard', 'signed in later, without challenges: the board alone');
    await c.page.evaluate(() => window.__deliver({ v: 1, ev: 'services.changed', data: { signedIn: true, challenges: true, challengeBoards: ['tt150_davos'] } }));
    await wait(c.page, 100);
    const available = await c.page.evaluate(() => ['tt150_davos', 'tt150_apple-park'].map(id => BK.app.services.canChallenge(id)));
    ok(available[0] && !available[1], 'only tracks with a configured challenge offer one');
    const links = await c.page.evaluate(async () => {
      const { parseGameLink } = await import('/src/platform/links.js');
      return ['a=bk.activity.trial&c=', 'go=trial&track=apple-park&cc=150', 'a=bk.activity.friends&c=000-443']
        .map(query => parseGameLink(location.origin + '/play?' + query));
    });
    ok(links[0]?.go === 'trial' && links[0].cc === 150 && links[1]?.track === 'apple-park' && links[2]?.room === 'BCDF',
      'the fallback link opens a 150cc trial, a challenge names the track, and a party still opens its room');
    const erase = await c.page.evaluate(async () => {
      const { deleteOnlineData } = await import('/src/core/erase.js');
      const totals = [], count = () => window.__posts.filter(m => m.cmd === 'services.forget').length;
      for (const status of [503, 204]) {
        window.fetch = async () => new Response(null, { status });
        try { await deleteOnlineData(BK.app); } catch (error) { if (status !== 503) throw error; }
        totals.push(count());
      }
      return totals;
    });
    ok(erase[0] === 0 && erase[1] === 1, 'a failed deletion leaves queued times alone and a successful deletion forgets them');
    await clean(c, 'boards signed out');
  }
  // Restrictions apply before sign-in, to a cold invitation and to changes while the app is open.
  {
    const flags = { multiplayerRestricted: true, communicationRestricted: true };
    const c = await open({ phone: true, shell: { mode: 'bundled', caps: CAPS, more: flags, replies: status({ signedIn: false, ...flags }) } });
    await toMain(c.page);
    const restricted = await c.page.evaluate(async () => {
      const A = BK.app, { roomNameOf } = await import('/src/platform/rooms.js');
      A.save.roomName = 'Saved nickname';
      await A.goOnline({ room: 'BCDF' });
      return !A.online && document.querySelector('.main-nav .c4')?.hidden && !roomNameOf(A.save);
    });
    ok(restricted, 'Screen Time prevents a direct invite from opening multiplayer, even when signed out');
    const limits = (multi, names) => c.page.evaluate(([multiplayerRestricted, communicationRestricted]) =>
      window.__deliver({ v: 1, ev: 'services.changed', data: { multiplayerRestricted, communicationRestricted } }), [multi, names]);
    await limits(false, true);
    await c.page.waitForFunction(() => !document.querySelector('.main-nav .c4')?.hidden);
    const privateRoom = await c.page.evaluate(async () => {
      const A = BK.app, { Online } = await import('/src/ui/online.js');
      const o = A.online = new Online(A), sent = [];
      o.conn = { you: 'me', send: m => sent.push(m), close() {} };
      o.names.set('other', { name: 'Their nickname', handle: null });
      o.join('BCDF');
      return !sent[0].name && o.nameOf('other', { public: false }) !== 'Their nickname';
    });
    ok(privateRoom, 'communication limits keep both saved and incoming nicknames out of a friends room');
    await limits(true, true);
    await c.page.waitForFunction(() => !BK.app.online.conn && document.querySelector('.main-nav .c4')?.hidden);
    await limits(false, false);
    await c.page.waitForFunction(() => !document.querySelector('.main-nav .c4')?.hidden);
    ok(await c.page.evaluate(async () => (await import('/src/platform/rooms.js')).roomNameOf(BK.app.save) === 'Saved nickname'),
      'a change in restrictions closes an active connection without deleting the saved name');
    await c.page.evaluate(() => {
      const A = BK.app;
      A.flow = { mode: 'vs', privatePlay: true, racers: ['sam'], devices: ['touch'], players: 1 };
      A.menus.open('privateRoom');
      A.menus.open('privatePlayer', { id: 0 });
      A.menus.open('privateName', { seat: 0 });
    });
    ok(await c.page.getByLabel('Your name').inputValue() === 'Saved nickname', 'offline roster opens with the saved nickname');
    await limits(false, true);
    await c.page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'privatePlayer');
    ok(await c.page.evaluate(() => !BK.app.menus.screen.el.textContent.includes('Saved nickname') &&
      !BK.app.menus.screen.el.textContent.includes('Change name')), 'a new restriction closes the offline editor and masks the previous player card');
    await c.page.evaluate(() => BK.app.menus.back());
    await limits(false, false);
    await c.page.waitForFunction(() => document.querySelector('.pr-roster')?.textContent.includes('Saved nickname'));
    await limits(false, true);
    await c.page.waitForFunction(() => !document.querySelector('.pr-roster')?.textContent.includes('Saved nickname'));
    ok(await c.page.evaluate(() => BK.app.menus.screen?.spec.name === 'privateRoom' && BK.app.save.roomName === 'Saved nickname'),
      'local players keep their seats and saved names while the roster hides private text');
    await limits(true, true);
    ok(await c.page.evaluate(() => {
      const A = BK.app;
      return A.menus.screen.spec.name === 'privateRoom' && A.flow.racers[0] === 'sam' &&
        !A.online?.conn && !A.online?.waitingForGroup && !A.openingOnline &&
        !document.querySelector('.pr-roster').textContent.includes('Saved nickname');
    }), 'disabling multiplayer cancels the invitation without losing the local driver');
    await clean(c, 'Screen Time');
  }
  // With no nickname of our own the offer and our public handle stay identical.
  // A later restriction must still replace the other player's name on the open menu.
  {
    let polls = 0;
    const route = async ctx => {
      await ctx.route('**/healthz', r => r.fulfill({ json: { ok: true, protocol: 1 } }));
      await ctx.route('**/api/nearby', r => {
        polls++;
        return r.fulfill({ json: { rooms: [{ id: 'offer', label: 'Maya', mode: 'single' }] } });
      });
    };
    const c = await open({ phone: true, shell: { mode: 'bundled', caps: CAPS, replies: IN }, route });
    await toMain(c.page);
    const row = c.page.locator('.pr-discovery .near-race');
    await row.filter({ hasText: 'Maya' }).waitFor();
    const before = polls;
    const changes = await c.page.evaluate(async () => {
      const apply = async (multiplayerRestricted, communicationRestricted) => {
        window.__deliver({ v: 1, ev: 'services.changed', data: { multiplayerRestricted, communicationRestricted } });
        await new Promise(resolve => setTimeout(resolve, 0));
        return document.querySelector('.pr-discovery .near-race')?.textContent || '';
      };
      return [await apply(false, true), await apply(false, false), await apply(true, true)];
    });
    ok(changes[0].includes('Nearby') && !changes[0].includes('Maya') && changes[1].includes('Maya') &&
      !changes[2] && polls === before, 'Screen Time updates an existing nearby row without another discovery request');
    await c.page.evaluate(() => window.__deliver({ v: 1, ev: 'services.changed', data: { multiplayerRestricted: false, communicationRestricted: false } }));
    await row.filter({ hasText: 'Maya' }).waitFor();
    ok(polls === before + 1 && await row.count() === 1, 'lifting multiplayer restrictions resumes discovery once');
    await clean(c, 'Screen Time nearby');
  }
  // a browser has none of it
  {
    const c = await open({});
    await toMain(c.page);
    const r = await c.page.evaluate(() => { BK.app.menus.open('records'); [...document.querySelectorAll('.record-modes .chip')].at(-1).click(); return document.querySelectorAll('.rec-btn').length; });
    ok(r === 0, 'a browser: Records has no board buttons');
    await clean(c, 'boards in a browser');
  }

  // The button that opens Game Center has a place of its own on every screen: clear of the logo, the language button, and
  // the menu, also when a cup to go on with and races nearby fill an upright one. [width, height, insets: t r b l]
  const SIZES = [[320, 568, [20, 0, 0, 0]], [375, 667, [20, 0, 0, 0]], [402, 874, [62, 0, 34, 0]], [440, 956, [62, 0, 34, 0]], [568, 320, [0, 0, 0, 0]], [667, 375, [0, 0, 0, 0]], [874, 402, [0, 62, 21, 62]],
    [956, 440, [0, 62, 21, 62]], [744, 1133, [24, 0, 20, 0]], [1133, 744, [24, 0, 20, 0]], [1032, 1376, [24, 0, 20, 0]], [375, 1024, [24, 0, 20, 0]], [678, 768, [24, 0, 20, 0]], [640, 400, [0, 0, 0, 0]], [640, 900, [0, 0, 0, 0]], [1280, 800, [0, 0, 0, 0]], [2560, 1415, [0, 0, 0, 0]]];
  const DASH = [...CAPS, 'services.dashboard'];
  for (const lang of ['en', 'ar']) {
    const c = await open({ query: '?lang=' + lang, quiet: lang !== 'en', shell: { mode: 'bundled', caps: DASH, replies: IN } }), { page } = c, close = [];
    await page.addStyleTag({ content: '*, *::before { animation: none !important; transition: none !important; }' });
    for (const screen of ['title', 'main', 'full']) {
      if (screen === 'main') await page.evaluate(() => BK.app.menus.reset('main'));
      if (screen === 'full') await page.evaluate(async () => {
        const { askButton } = await import('/src/ui/discover.js'), nav = document.querySelector('.main-nav'), cup = nav.querySelector('.c1').cloneNode(true), near = nav.querySelector('.pr-discovery');
        cup.className = 'btn big cup-on'; nav.classList.add('has-cup'); nav.prepend(cup);
        near.hidden = false; near.classList.add('near-races'); near.replaceChildren(...['cup', 'race'].map((mode, i) => askButton({ id: String(i), mode, label: 'Admiral 42' }, () => {}, 'Baron 7')));
      });
      for (const [width, height, inset] of SIZES) {
        await page.setViewportSize({ width, height });
        const gaps = await page.evaluate(async inset => {
          ['t', 'r', 'b', 'l'].forEach((k, i) => document.documentElement.style.setProperty('--safe-' + k, inset[i] + 'px'));
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          // the letters of the logo's first line, not the box, which is as wide as the menu
          const box = e => { let of = e; if (e.matches('.logo-top')) { of = document.createRange(); of.selectNodeContents(e); } return of.getBoundingClientRect(); };
          const a = box(document.querySelector('.game-center')), out = { edge: Math.min(a.left - inset[3], a.top - inset[0], innerWidth - inset[1] - a.right), size: a.width };
          for (const [name, what] of [['logo', '.logo-top, .logo-main span'], ['language', '.language-shortcut, .language-badge'], ['menu', '.main-nav .btn, .near-race, .press']]) for (const e of document.querySelectorAll('.menu-screen :is(' + what + ')')) {
            const b = box(e);
            if (b.width) out[name] = Math.min(out[name] ?? Infinity, Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom));
          }
          return out;
        }, inset);
        if (!(gaps.size >= 44 && gaps.edge >= 11.5 && gaps.logo >= 12 && gaps.language >= 8 && gaps.menu >= 0)) close.push(`${screen} ${width}x${height} ${JSON.stringify(gaps)}`);
      }
    }
    ok(!close.length, `Game Center button (${lang}): clear of the logo, the language button, and the menu on ${SIZES.length} screens, upright and sideways${close.length ? ': ' + close.join(' | ') : ''}`);
    for (const [width, height] of [[390, 844], [844, 390]]) {
      await page.setViewportSize({ width, height });
      const reached = await page.evaluate(() => {   // every button that a D-pad comes to from the first one
        const m = BK.app.menus, seen = new Set([m.screen.first]);
        for (const from of seen) for (const dir of ['up', 'down', 'left', 'right']) { m.lastMove = null; m.focus(from, false); m._move(dir); seen.add(m.focusEl); }
        return [...seen].some(e => e.matches('.game-center')) && [...seen].some(e => e.matches('.language-shortcut'));
      });
      ok(reached, `Game Center button (${lang}): a D-pad reaches it and the language button at ${width}x${height}`);
    }
    const shown = () => page.locator('.game-center').isVisible(), asked = async () => (await posts(page)).filter(m => m.cmd === 'services.show').map(m => m.args.view).join();
    await page.locator('.game-center').click();
    await page.evaluate(() => { const m = BK.app.menus; m.focus(document.querySelector('.game-center')); m.handle('confirm', 'pad0'); });
    ok(await asked() === 'dashboard,dashboard' && await page.evaluate(() => BK.app.menus.screen.spec.name) === 'main', `Game Center button (${lang}): a tap and a controller both open the dashboard: ` + await asked());
    await page.evaluate(() => document.querySelector('.menu-layer').classList.add('tv'));
    ok(!await shown(), `Game Center button (${lang}): not on a TV, where nobody can reach the dashboard`);
    await page.evaluate(() => { document.querySelector('.menu-layer').classList.remove('tv'); BK.app.menus.reset('title'); });
    await page.locator('.game-center').click();
    ok(await asked() === 'dashboard,dashboard,dashboard' && await page.evaluate(() => BK.app.menus.screen.spec.name) === 'title', `Game Center button (${lang}): on the title it opens the dashboard and does not start the game`);
    await page.evaluate(() => window.__deliver({ v: 1, ev: 'services.changed', data: { signedIn: false } })); await wait(page, 100);
    ok(!await shown(), `Game Center button (${lang}): gone when the player signs out`);
    await clean(c, 'Game Center button');
  }
  {
    const c = await open({ phone: true, shell: { mode: 'bundled', caps: DASH, replies: IN } }), { page } = c;
    await toMain(page);
    const ring = () => page.evaluate(() => getComputedStyle(document.querySelector('.game-center')).outlineStyle);
    await page.locator('.game-center').tap(); await wait(page, 100);
    const tapped = await ring();
    await page.evaluate(() => { const m = BK.app.menus; m.handle('down', 'pad0'); m.handle('up', 'pad0'); m.focus(document.querySelector('.game-center')); });
    ok(tapped === 'none' && await ring() === 'solid', `Game Center button: no ring stays after a tap, and a controller shows one: ${tapped}, ${await ring()}`);
    await page.evaluate(() => { const m = BK.app.menus; m.reset('title'); m.focus(document.querySelector('.game-center')); window.__deliver({ v: 1, ev: 'services.changed', data: { signedIn: false } }); });
    await wait(page, 100);
    await page.evaluate(() => BK.app.menus.handle('confirm', 'pad0'));
    await page.waitForFunction(() => BK.app.menus.screen?.spec.name === 'main', null, { timeout: 5000 }).catch(() => {});
    ok(await page.evaluate(() => BK.app.menus.screen.spec.name) === 'main', 'Game Center button: confirm still starts the game after a sign-out with the button chosen');
    await clean(c, 'Game Center button by touch');
  }
  {
    const c = await open({ shell: { mode: 'bundled', caps: CAPS, replies: IN } });
    await toMain(c.page);
    ok(!await c.page.locator('.game-center').count(), 'an app that draws its own Game Center badge gets no second one');
    await clean(c, 'older app');
  }
}
