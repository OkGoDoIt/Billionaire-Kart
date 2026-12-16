/* Playing together, from the page's side (docs/native/amendments-rooms.md): what an app hears of the room, its own invite
   buttons, the name it suggests, the links that start something (?go=, /r/CODE, party codes), and what its menus can offer.
   Run by tools/platform-check.mjs (--only rooms), which hands over its tools. */
export async function roomsCases({ open, ok, posts, wait, toMain, clean, stored, save, KEY, racing }) {
  /* the game's own online screens over a connection that only notes what is sent */
  const online = page => page.evaluate(async () => {
    const A = BK.app; if (!A.online) A.online = new (await import('/src/ui/online.js')).Online(A);
    const O = A.online; await O.css; window.__sent = window.__sent || [];
    O.me = { id: 'm1', handle: { title: 148, number: 7135 }, rating: {} }; O.conn = { you: 'm1', ready: true, opts: {}, now: () => performance.now(), send: m => window.__sent.push(m), close() {} }; O.state = 'ready'; O.leaving = false;
  });
  const route = (page, over = {}, members = [['m1', 'elon', null]]) => page.evaluate(([over, members]) => BK.app.online.route({ code: 'BCDF', public: false, host: 'm1', phase: 'lobby', capacity: 6, holdMs: 90000, rules: { mode: 'single', cc: 150, cpus: true, level: 'normal', pick: 'vote' },
    members: members.map(([id, racer, name], i) => ({ id, handle: { title: 148, number: 7135 + i }, racer, connected: true, name })), ...over }), [over, members]);
  const last = async (page, cmd) => (await posts(page)).filter(m => m.cmd === cmd).at(-1)?.args;
  const sent = page => page.evaluate(() => window.__sent.splice(0));
  const at = page => page.evaluate(() => ({ screen: BK.app.menus.screen?.spec.name, flow: BK.app.flow && { mode: BK.app.flow.mode, track: BK.app.flow.track, cc: BK.app.flow.cc } }));
  const deliver = (page, ev, data) => page.evaluate(([ev, data]) => { if (data.url) data.url = data.url.replace('SITE', location.origin); window.__deliver({ v: 1, ev, data }); }, [ev, data]);
  const link = (page, url) => deliver(page, 'link.open', { url, source: 'test' });

  // what the app is told, its invite buttons, and the name it suggests
  {
    const c = await open({ phone: true, shell: { caps: ['store', 'live', 'links', 'rooms', 'invite', 'suggestedName', 'shortcuts'], more: { suggestedName: 'Sam\nthe  Great and more', invites: [{ kind: 'gamecenter', label: 'Invite friends' }] }, replies: { 'invite.open': { ok: true, value: { result: 'sent' } } } } });
    const { page } = c;
    await wait(page, 500);
    const list = (await posts(page)).map(m => m.cmd);
    ok(list.indexOf('room.state') > list.indexOf('app.ready') && list.filter(x => x === 'room.state').length === 1 && (await last(page, 'room.state')).room === null, 'rooms: one room.state { room: null } after app.ready');
    ok(JSON.stringify(await last(page, 'shortcuts.state')) === JSON.stringify({ room: null, cup: null, track: null }), 'shortcuts: nothing to go on with at first');
    await toMain(page); await online(page);
    await page.evaluate(() => BK.app.online.create());
    ok((await sent(page))[0]?.name === 'Sam the Great an', 'the suggested name, on one line and at most 16 letters, goes along with create');
    await route(page, {}, [['m1', 'elon', 'Sam the Great an']]); await wait(page, 200);
    const s = (await last(page, 'room.state')).room;
    ok(JSON.stringify({ ...s, url: 0 }) === JSON.stringify({ code: 'BCDF', url: 0, public: false, host: true, members: 1, capacity: 6, phase: 'lobby', title: 'Sam the Great an’s room', joined: null, holdMs: 90000 }) && /BCDF$/.test(s.url), 'room.state in a room of one: ' + JSON.stringify(s));
    ok((await last(page, 'shortcuts.state')).room?.code === 'BCDF', 'shortcuts: back to the room');
    await page.locator('.ol-name-btn').tap(); await wait(page, 150);
    const field = await page.evaluate(() => document.querySelector('input.ol-name-in').value);
    await page.keyboard.press('Enter'); await wait(page, 100);
    ok(field === 'Sam the Great an' && !(await stored(page, KEY))?.online, 'the suggestion stands in the name field, and is not saved as the player’s own');
    await deliver(page, 'identity.changed', { suggestedName: 'Sammy' }); await wait(page, 200);
    ok((await sent(page)).some(m => m.t === 'name' && m.name === 'Sammy') && await page.evaluate(() => document.querySelector('.ol-name').textContent) === 'Sammy', 'identity.changed: the room hears the new name, and the row shows it');
    await route(page, {}, [['m1', 'elon', 'Sammy'], ['m2', null, 'Andy']]); await wait(page, 100);
    ok((r => r.joined === 'Andy' && r.members === 2)((await last(page, 'room.state')).room), 'someone came in: joined is their name');
    const n = (await posts(page)).filter(m => m.cmd === 'room.state').length;
    await route(page, {}, [['m1', 'elon', 'Sammy'], ['m2', null, 'Andy']]);
    ok((await posts(page)).filter(m => m.cmd === 'room.state').length === n, 'the same room again says nothing');
    const buttons = () => page.evaluate(() => [...document.querySelectorAll('.ol-code-side .btn')].map(b => b.textContent));
    ok((await buttons()).join() === 'Share link,Invite friends', 'the app’s invite button stands beside Share link: ' + (await buttons()).join());
    await page.locator('.ol-code-side .btn', { hasText: 'Invite friends' }).tap(); await wait(page, 100);
    ok((a => a?.kind === 'gamecenter' && a.anchor.w > 0)(await last(page, 'invite.open')), 'it asks the app to open it, with where the button is');
    await deliver(page, 'invites.changed', { invites: [{ kind: 'shareplay', label: 'SharePlay' }, { kind: 1 }] }); await wait(page, 100);
    ok((await buttons()).join() === 'Share link,SharePlay', 'invites.changed redraws them');
    // a name of their own, then none: the suggestion has no say any more
    await page.locator('.ol-name-btn').tap(); await page.locator('input.ol-name-in').fill(''); await page.keyboard.press('Enter'); await wait(page, 600);
    await sent(page); await deliver(page, 'identity.changed', { suggestedName: 'Samuel' }); await wait(page, 150);
    ok(!(await sent(page)).length && await page.evaluate(() => document.querySelector('.ol-name').textContent) !== 'Samuel', 'a name that was cleared stays cleared');
    await page.evaluate(() => BK.app.online.leaveRoom()); await wait(page, 100);
    ok((await last(page, 'room.state')).room === null && (await last(page, 'shortcuts.state')).room === null, 'leaving the room says so at once');
    await clean(c, 'room.state, invite, and the name');
  }

  // ?go= in an app, warm and cold
  {
    const c = await open({ shell: {} });
    const { page } = c;
    for (const [url, want] of [['SITE/play?go=gp', 'players:gp'], ['bkart://open/?go=quick', 'players:vs'], ['SITE/?go=trial&track=davos&cc=50', 'racers:timetrial:davos:50'], ['SITE/?go=trial&track=nowhere', 'racers:timetrial::'], ['SITE/?go=howto', 'howto'], ['SITE/?go=cup', 'main'], ['SITE/?go=nonsense', 'main']]) {
      await page.evaluate(() => BK.app.menus.reset('main')); await link(page, url); await wait(page, 500);
      const s = await at(page), f = s.flow, got = s.screen === 'players' ? `players:${f.mode}` : s.screen === 'racers' ? `racers:${f.mode}:${f.track || ''}:${f.cc || ''}` : s.screen;
      ok(got === want, `${url}: ${got}`);
    }
    await page.evaluate(() => { BK.app.goOnline = o => (window.__online = o); BK.app.openPad = c => (window.__pad = c, true); BK.app.continueCup = () => (window.__cup = true); });
    for (const [url, want] of [['SITE/play?go=friends', { go: 'create' }], ['SITE/play?go=find', { go: 'find' }], ['SITE/play?go=join', { go: 'join' }], ['SITE/r/bcdf?i=abcdefgh', { room: 'BCDF' }], ['SITE/?room=BCDF', { room: 'BCDF' }], ['SITE/?c=000-443', { room: 'BCDF' }], ['SITE/?c=2CF-GHJ', { go: 'create', party: '2CF-GHJ' }]]) {
      await page.evaluate(() => { window.__online = null; BK.app.menus.reset('main'); }); await link(page, url); await wait(page, 300);
      const got = await page.evaluate(() => window.__online);
      ok(JSON.stringify(got) === JSON.stringify(want), `${url}: ${JSON.stringify(got)}`);
    }
    await link(page, 'SITE/pad/#bcdf'); await link(page, 'SITE/?go=cup'); await wait(page, 300);
    ok(await page.evaluate(() => window.__pad === 'BCDF' && window.__cup === true), 'a pad’s code and the cup go to the game’s own openPad and continueCup');
    // in a race: the pause menu first, and the link only once the player has left it
    const race = () => page.evaluate(() => { const A = BK.app; A.motionNeedsTap = false; A.flow = { mode: 'vs', players: 1, devices: ['any'], racers: ['elon'], cc: 100, level: 'normal' }; A.menus.reset('main'); A.startSingle('davos'); });
    const skip = () => page.evaluate(() => { const s = BK.app.session; s.skipIntro?.(); });
    const start = async () => { await race(); await page.waitForFunction(() => BK.app.session && !BK.app.attract && !BK.app.wipe.active, null, { timeout: 60000 }); await skip(); await racing(page); };
    await start(); await link(page, 'SITE/?go=howto'); await wait(page, 700);
    ok((await at(page)).screen === 'pause' && await page.evaluate(() => BK.app.session.paused), 'in a race: the pause menu opens, and nothing is lost');
    await page.evaluate(() => BK.app.resume()); await wait(page, 900);
    await page.evaluate(() => { BK.app.pause(); BK.app.quitToMenu(); }); await wait(page, 2500);
    ok((await at(page)).screen === 'main', 'going on with the race was the answer: the link is forgotten');
    await start(); await link(page, 'SITE/?go=howto'); await wait(page, 700); await page.evaluate(() => BK.app.quitToMenu()); await wait(page, 2500);
    ok((await at(page)).screen === 'howto', 'leaving the race goes on to what was asked for');
    await clean(c, 'go links');
    const cold = await open({ shell: { launchUrl: '/play?go=trial&track=davos' }, first: ['title', 'racers'] }); await wait(cold.page, 600);
    ok((await at(cold.page)).screen === 'racers' && (await at(cold.page)).flow.track === 'davos', 'the link that opened the app: straight to the Time Trial');
    await clean(cold, 'cold go link');
  }
  // the same in a browser's address
  for (const [query, want] of [['?go=trial&track=davos&cc=200', 'racers:davos:200'], ['?go=howto', 'howto::'], ['?c=000-443', 'title::?room=BCDF']]) {
    const c = await open({ query, first: ['title', 'racers', 'howto'] }); await wait(c.page, 300);
    const s = await at(c.page), got = `${s.screen}:${s.flow?.track || ''}:${s.screen === 'title' ? await c.page.evaluate(() => location.search) : s.flow?.cc || ''}`;
    ok(got === want, `${query} in a browser: ${got}`);
    await clean(c, query);
  }
  // party codes both ways
  {
    const { partyOfRoom, readParty } = await import('../../src/core/party-code.js');
    ok(partyOfRoom('BBBB') === '000-000' && partyOfRoom('BCDF') === '000-443' && partyOfRoom('ZZZZ') === '159-999' && partyOfRoom('AAAA') === null && partyOfRoom('BCD') === null, 'party codes: a room as a number');
    ok(['BBBB', 'BCDF', 'ZZZZ', 'XKWP'].every(r => readParty(partyOfRoom(r)).room === r) && readParty('160-000').party === '160-000' && readParty('2cf-ghj').party === '2CF-GHJ' && !readParty('2CF-GH') && !readParty('ABE-DEF') && !readParty('abcdefgh12') && !readParty(null), 'party codes: back again, and a party that is not a room');
  }
}
