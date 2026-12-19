/* platform-check's cases for a game service's boards and challenges (src/ui/boards.js, src/platform/services.js):
   which finished runs reach the app, and where the two buttons stand. `t` is the check's own tools. */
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
}
