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
  const route = (page, over = {}, members = [['m1', 'elon', null]]) => page.evaluate(([over, members]) => BK.app.online.route({ code: 'BCDF', public: false, host: 'm1', phase: 'lobby', capacity: 6, holdMs: 90000, rules: { mode: 'single', cc: 150, cpus: true, level: 'normal', pick: 'vote', nearby: true },
    members: members.map(([id, racer, name], i) => ({ id, handle: { title: 148, number: 7135 + i }, racer, connected: true, name })), ...over }), [over, members]);
  const last = async (page, cmd) => (await posts(page)).filter(m => m.cmd === cmd).at(-1)?.args;
  const sent = page => page.evaluate(() => window.__sent.splice(0));
  const at = page => page.evaluate(() => ({ screen: BK.app.menus.screen?.spec.name, flow: BK.app.flow && { mode: BK.app.flow.mode, track: BK.app.flow.track, cc: BK.app.flow.cc } }));
  const deliver = (page, ev, data) => page.evaluate(([ev, data]) => { if (data.url) data.url = data.url.replace('SITE', location.origin); window.__deliver({ v: 1, ev, data }); }, [ev, data]);
  const link = (page, url) => deliver(page, 'link.open', { url, source: 'test' });

  // what the app is told, its invite buttons, and the name it suggests
  {
    const c = await open({ phone: true, shell: { caps: ['store', 'live', 'links', 'rooms', 'invite', 'suggestedName', 'shortcuts', 'share'], more: { suggestedName: 'Sam\nthe  Great and more', invites: [{ kind: 'gamecenter', label: 'Invite friends' }] }, replies: { 'share.open': { ok: true, value: { result: 'shared' } }, 'invite.open': { ok: true, value: { result: 'sent' } } } } });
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
    ok(JSON.stringify({ ...s, url: 0 }) === JSON.stringify({ code: 'BCDF', url: 0, public: false, host: true, members: 1, capacity: 6, phase: 'lobby', title: 'Room BCDF', joined: null, holdMs: 90000 }) && /BCDF$/.test(s.url), 'room.state in a room of one: ' + JSON.stringify(s));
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
    ok((await buttons()).join().includes('Share link,Invite friends'), 'the app’s invite button stands beside Share link: ' + (await buttons()).join());
    await page.locator('.ol-code-side .btn', { hasText: 'Share link' }).tap();
    await page.waitForFunction(() => __posts.some(m => m.cmd === 'share.open'));
    const invite = await last(page, 'share.open');
    ok(invite.url === s.url && !invite.text && !invite.image, 'the invitation shares just the room link');
    await page.locator('.ol-code-side .btn', { hasText: 'Invite friends' }).tap(); await wait(page, 100);
    ok((a => a?.kind === 'gamecenter' && a.anchor.w > 0)(await last(page, 'invite.open')), 'it asks the app to open it, with where the button is');
    await deliver(page, 'invites.changed', { invites: [{ kind: 'shareplay', label: 'SharePlay' }, { kind: 1 }] }); await wait(page, 100);
    ok((await buttons()).join().includes('Share link,SharePlay') && !(await buttons()).includes('Invite friends'), 'invites.changed redraws them');
    // a name of their own, then none: the suggestion has no say any more
    await page.locator('.ol-name-btn').tap(); await page.locator('input.ol-name-in').fill(''); await page.keyboard.press('Enter'); await wait(page, 600);
    await sent(page); await deliver(page, 'identity.changed', { suggestedName: 'Samuel' }); await wait(page, 150);
    ok(!(await sent(page)).length && await page.evaluate(() => document.querySelector('.ol-name').textContent) !== 'Samuel', 'a name that was cleared stays cleared');
    await page.evaluate(() => BK.app.online.leaveRoom()); await wait(page, 100);
    ok((await last(page, 'room.state')).room === null && (await last(page, 'shortcuts.state')).room === null, 'leaving the room says so at once');
    await clean(c, 'room.state, invite, and the name');
  }

  // a game service that signs in before the player goes online, and whose own screen says nothing of what was done there
  {
    const early = [{ ev: 'identity.changed', data: { suggestedName: 'Early' } }, { ev: 'invites.changed', data: { invites: [{ kind: 'gamecenter', label: 'Invite friends' }] } }];
    const c = await open({ shell: { caps: ['store', 'rooms', 'invite', 'suggestedName'], early, replies: { 'invite.open': { ok: true, value: { result: 'menu' } } } } }), { page } = c;
    await toMain(page); await online(page);
    await page.evaluate(() => BK.app.online.create());
    ok((await sent(page))[0]?.name === 'Early', 'a name that came before online play was loaded is there all the same');
    await route(page); await wait(page, 200);
    const b = page.locator('.ol-code-side .btn', { hasText: 'Invite friends' });
    ok(await b.count() === 1, 'and so is the invite button'); await b.click(); await wait(page, 200);
    ok(await b.textContent() === 'Invite friends' && await page.evaluate(async () => (await import('/src/platform/rooms.js')).openInvite('gamecenter', document.body)) === 'menu', 'invite.open answers menu: nothing is said of it, and it does not count as cancelled');
    await clean(c, 'early name and invites');
  }

  // The game's service alias is never a room suggestion, even if a shell also offers it as one.
  for (const kind of ['gamecenter', 'steam', 'android']) {
    const c = await open({ shell: { ...(kind === 'android' ? { platform: 'android', os: 'android', caps: ['store', 'suggestedName'] } : { caps: ['store', 'services', 'suggestedName'] }),
      more: { suggestedName: 'Rocket Pilot' },
      replies: { 'services.status': { ok: true, value: { kind, signedIn: true, alias: 'Rocket Pilot Extra' } } } } });
    const { page } = c;
    await toMain(page); await online(page);
    await page.evaluate(() => { BK.app.online.create(); BK.app.online.join('BCDF'); });
    ok((await sent(page)).every(m => !m.name), 'the signed-in alias stays off both create and join');
    await route(page); await deliver(page, 'identity.changed', { suggestedName: 'Rocket Pilot' });
    await page.locator('.ol-name-btn').click(); const box = page.locator('input.ol-name-in');
    ok(await box.inputValue() === '', 'the service alias is absent from the room name field');
    await box.fill('Rocket Pilot'); await page.keyboard.press('Enter');
    ok((await sent(page)).some(m => m.t === 'name' && m.name === 'Rocket Pilot'), 'a player can explicitly type the name they want');
    await clean(c, kind + ' alias');
  }

  // A local OS first name is a choice, never a starting value or a message to the room.
  for (const [platform, os] of [['desktop', 'linux'], ['android', 'android']]) {
    const c = await open({ shell: { platform, os, caps: ['store', 'firstName'],
      replies: { 'identity.firstName': { ok: true, value: { name: 'Zoë' } } } } });
    const { page } = c;
    await toMain(page); await online(page);
    await page.evaluate(() => { BK.app.online.create(); BK.app.online.join('BCDF'); });
    await route(page);
    ok(!(await sent(page)).some(m => m.name) && !await last(page, 'identity.firstName'), 'the computer name is never requested when creating or joining');
    const edit = page.locator('.ol-name-btn'), box = page.locator('input.ol-name-in');
    await edit.click();
    await page.waitForFunction(() => document.querySelector('input.ol-name-in')?.list?.options[0]?.value === 'Zoë');
    await box.press('Escape');
    ok(!(await sent(page)).some(m => m.name) && !await page.evaluate(() => BK.app.save.nameTouched), 'opening and leaving the list keeps the name private');
    await edit.click();
    await page.waitForFunction(() => document.querySelector('input.ol-name-in')?.list?.options.length);
    ok(await box.inputValue() === '', 'the first name starts outside the field');
    await box.fill(await box.evaluate(f => f.list.options[0].value)); await box.press('Enter');
    ok((await sent(page)).some(m => m.t === 'name' && m.name === 'Zoë'), 'the chosen name goes to the room');
    await edit.click(); await box.fill(''); await box.press('Enter'); await edit.click();
    ok(!await box.evaluate(f => f.list) && await box.inputValue() === '', 'after clearing it the name stays cleared');
    await clean(c, platform + ' first name');
  }

  // ?go= in an app, warm and cold
  {
    const c = await open({ shell: {} });
    const { page } = c;
    for (const [url, want] of [['SITE/play?go=gp', 'players:gp'], ['bkart://open/?go=quick', 'players:vs'], ['SITE/?go=trial&track=davos&cc=50', 'racers:timetrial:davos:50'], ['SITE/?go=trial&track=nowhere', 'racers:timetrial::'], ['SITE/?go=howto', 'howto'],
      ['SITE/play?go=options', 'options'], ['SITE/play?go=records', 'records'], ['SITE/play?go=items', 'items'], ['SITE/play?go=pair', 'pair'], ['SITE/?go=cup', 'main'], ['SITE/?go=nonsense', 'main']]) {
      await page.evaluate(() => BK.app.menus.reset('main')); await link(page, url);
      // The first link may be queued behind the title's shaders and the deferred links module.
      if (want === 'main') await wait(page, 500);
      else await page.waitForFunction(name => BK.app.menus.screen?.spec.name === name, want.split(':')[0], { timeout: 20000 });
      const s = await at(page), f = s.flow, got = s.screen === 'players' ? `players:${f.mode}` : s.screen === 'racers' ? `racers:${f.mode}:${f.track || ''}:${f.cc || ''}` : s.screen;
      ok(got === want, `${url}: ${got}`);
    }
    await page.evaluate(() => { BK.app.goOnline = o => (window.__online = o); BK.app.openPad = c => (window.__pad = c, true); BK.app.continueCup = () => (window.__cup = true); });
    for (const [url, want] of [['SITE/play?go=friends', { go: 'create' }], ['SITE/play?go=find', { go: 'find' }], ['SITE/play?go=join', { go: 'join' }], ['SITE/r/bcdf?i=abcdefgh', { room: 'BCDF' }], ['SITE/?room=BCDF', { room: 'BCDF' }], ['SITE/?c=000-443', { room: 'BCDF' }], ['SITE/?c=2CF-GHJ', { go: 'create', party: '2CF-GHJ' }], ['SITE/play?a=bk.activity.friends&c=000-443', { room: 'BCDF', how: 'gamecenter' }], ['SITE/play?a=bk.activity.friends&c=2CF-GHJ', { go: 'create', party: '2CF-GHJ', how: 'gamecenter' }]]) {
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
    const cold = await open({ shell: { launchUrl: '/play?go=trial&track=davos' }, first: ['racers'] });
    ok((await at(cold.page)).screen === 'racers' && (await at(cold.page)).flow.track === 'davos', 'the link that opened the app: straight to the Time Trial');
    await clean(cold, 'cold go link');
    const room = await open({ shell: { launchUrl: '/r/BCDF' }, first: ['title', 'online'] }); await room.page.waitForFunction(() => BK.app.online?.pendingJoin === 'BCDF', null, { timeout: 20000 }).catch(() => {});
    ok(await room.page.evaluate(() => BK.app.menus.screen?.spec.name === 'online' && BK.app.online?.pendingJoin === 'BCDF'), 'an app opened by a room link goes straight in, with no tap at the title');
    await clean(room, 'cold room link');
  }
  // the same in a browser's address
  for (const [query, want] of [['?go=trial&track=davos&cc=200', 'racers:davos:200'], ['?go=howto', 'howto::'], ['?c=000-443', 'title::?room=BCDF']]) {
    const c = await open({ query, first: ['title', 'racers', 'howto'] });
    // The title menu exists before the staged race finishes loading and main.js consumes the address.
    await c.page.waitForFunction(() => !document.getElementById('boot'));
    const s = await at(c.page), got = `${s.screen}:${s.flow?.track || ''}:${s.screen === 'title' ? await c.page.evaluate(() => location.search) : s.flow?.cc || ''}`;
    ok(got === want, `${query} in a browser: ${got}`);
    await clean(c, query);
  }
  // pasting, a room that cannot be joined, and rooms nearby
  {
    const c = await open({}), { page } = c;
    await page.waitForFunction(() => !document.getElementById('boot'));
    await toMain(page); await online(page);
    const paste = text => page.evaluate(text => { const d = new DataTransfer(); d.setData('text/plain', text); (document.activeElement || document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, text);
    const err = code => page.evaluate(code => BK.app.online._err(code), code);
    const heading = () => page.evaluate(() => [BK.app.menus.screen.spec.name, document.querySelector('.ol-state h2')?.textContent, [...document.querySelectorAll('.ol-state .btn')].map(b => b.textContent).join()].join('|'));
    const { roomInText } = await page.evaluate(async () => { const m = await import('/src/platform/paste.js'); window.__roomInText = m.roomInText; return {}; }), read = t => page.evaluate(t => window.__roomInText(t), t);
    const said = [['Roger: come race!! https://billionaire-kart.okgodoit.com/r/BCDF?i=abcdefgh, hurry', 'BCDF'], ['(https://billionaire-kart.okgodoit.com/?room=qkkn).', 'QKKN'], ['bkart://open/?room=BCDF', 'BCDF'], [' bcdf\n', 'BCDF'], ['Join my Billionaire Kart room: QKKN', 'QKKN'], ['the code is QKKN or BCDF', ''], ['my dog', ''], ['tsk, psst', ''], ['https://example.com/BCDF/', ''], ['', '']];
    const got = []; for (const [t] of said) got.push(await read(t));
    ok(got.join() === said.map(x => x[1]).join(), 'a room in a pasted message: ' + got.join());
    await paste('Race me: https://billionaire-kart.okgodoit.com/r/BCDF?i=abcdefgh'); await wait(page, 500);
    ok((await sent(page)).some(m => m.t === 'join' && m.code === 'BCDF'), 'pasted on the main menu: it joins');
    for (const [code, want] of [['no_room', 'That room has closed|Open your own room,Back'], ['full', 'That room is full|Watch instead,Open your own room,Back'], ['version', 'That room is on a different version of the game|Try again,Open your own room,Back']]) {
      await page.evaluate(() => BK.app.online.join('BCDF')); await err(code); await wait(page, 200);
      ok(await heading() === 'onlineNoRoom|' + want, `${code}, after a link, a paste, or a room nearby: ${await heading()}`);
      if (code === 'full') {
        await page.locator('.ol-state .btn', { hasText: 'Watch instead' }).click();
        ok((await sent(page)).some(m => m.t === 'watch' && m.code === 'BCDF'), 'a full room can still be watched by code');
      }
    }
    await sent(page); await page.locator('.ol-state .btn', { hasText: 'Open your own room' }).click(); await wait(page, 100);
    ok((await sent(page)).some(m => m.t === 'create'), 'and a room of one’s own opens from there');
    await page.evaluate(() => { const O = BK.app.online; O.joining = null; O.show('onlineJoin'); }); await wait(page, 200);
    await paste('QKKN'); await wait(page, 100);
    const boxes = () => page.evaluate(() => [...document.querySelectorAll('.ol-box')].map(b => b.textContent).join('') + '|' + document.querySelector('.ol-err').textContent);
    ok(await boxes() === 'QKKN|' && (await sent(page)).some(m => m.t === 'join' && m.code === 'QKKN'), 'pasted on the Join screen: it fills the boxes and joins');
    await err('no_room'); ok(await boxes() === 'QKKN|No room has that code.', 'a wrong code there says so beside the boxes');
    await page.evaluate(() => BK.app.menus.open('onlineJoin', { controller: true }));
    await paste('QKKN');
    ok(await boxes() === '|' && !(await sent(page)).some(m => m.t === 'join'), 'a room pasted on the controller keypad cannot pair a phone');
    // rooms nearby
    await page.evaluate(() => BK.app.online.show('online')); await wait(page, 200);
    ok((await sent(page)).filter(m => m.t === 'near').at(-1)?.look === true, 'nearby: the Online screen looks');
    const near = rooms => page.evaluate(rooms => BK.app.online.near.heard(rooms), rooms);
    const rows = () => page.evaluate(() => [...document.querySelectorAll('.ol-near:not([hidden]) .ol-near-row')].map(r => r.querySelector('b').textContent + ': ' + r.querySelector('small').textContent).join('|'));
    ok(await rows() === '', 'nearby: nothing shows while there is nobody');
    await near([{ code: 'BCDF', name: 'Sam', racer: 'elon', members: 1, phase: 'lobby' }, { code: 'QKKN', name: null, handle: { title: 148, number: 7135 }, racer: null, members: 3, phase: 'race' }]);
    ok(/^Race with Sam: Elon · 1 player\|Race with .+ #7135: 3 players · Racing now$/.test(await rows()), 'nearby: ' + await rows());
    await page.locator('.ol-near-row').first().click(); const early = await sent(page);
    await wait(page, 700); await page.locator('.ol-near-row').first().click();
    ok(!early.some(m => m.t === 'join') && (await sent(page)).some(m => m.t === 'join' && m.code === 'BCDF'), 'nearby: one tap joins, but not the tap that a new row got in the way of');
    await near([]); ok(await rows() === '', 'nearby: and they go');
    // the host: shown once for each room and connection, and the switch is remembered
    await sent(page); await page.evaluate(() => { BK.app.online.joining = null; }); await route(page); await route(page); await wait(page, 100);
    ok(JSON.stringify((await sent(page)).filter(m => m.t === 'near' && 'show' in m)) === '[{"t":"near","show":true}]', 'nearby: the host’s room shows, said once');
    await page.evaluate(() => BK.app.menus.open('onlineRules')); await page.locator('.chip', { hasText: 'Invited only' }).click(); await wait(page, 100);
    ok((await sent(page)).some(m => m.t === 'rules' && m.rules.nearby === false) && (await stored(page, KEY)).settings.nearby === false, 'nearby: Invited only takes it off, and is remembered');
    await page.evaluate(() => BK.app.online.leaveRoom());
    await clean(c, 'paste, no room, and nearby');
    const mobile = await open({ shell: { caps: ['store', 'deviceInfo'], replies: { 'device.info': { ok: true, value: { network: 'cellular' } } } } });
    await toMain(mobile.page); await online(mobile.page); await mobile.page.evaluate(() => BK.app.online.show('online')); await route(mobile.page); await wait(mobile.page, 300);
    ok(JSON.stringify((await sent(mobile.page)).filter(m => m.t === 'near')) === '[{"t":"near","show":false}]', 'nearby: on mobile data nothing is looked for, and the room does not show');
    await clean(mobile, 'nearby on mobile data');
  }

  // who plays online is kept with the save, in the app
  {
    const PLAYER = KEY + ':player', caps = ['store', 'links'], bundled = { mode: 'bundled', caps };
    const kept = async page => (await page.evaluate(k => window.__native[k]?.v, PLAYER)) ?? null, token = page => page.evaluate(async () => (await import('/src/core/server.js')).playerToken());
    let c = await open({ shell: { ...bundled }, local: { 'bk-player': 'old-token' } }); await wait(c.page, 400);
    ok(await token(c.page) === 'old-token' && await kept(c.page) === '{"token":"old-token"}', 'the player: one known only to the web view goes into the app’s store');
    await c.page.evaluate(async () => (await import('/src/core/server.js')).forgetPlayer()); await wait(c.page, 200);
    ok(await kept(c.page) === '{"token":""}', 'the player: deleted is kept as deleted');
    await clean(c, 'the player kept');
    c = await open({ shell: { ...bundled, save: { [PLAYER]: { v: '{"token":"from-backup"}', at: 5 } } } }); await wait(c.page, 300);
    ok(await token(c.page) === 'from-backup', 'the player: a new phone, or the game installed again, has them from the app’s store');
    await clean(c, 'the player back');
    c = await open({ shell: { ...bundled, player: 'cookie', save: { [PLAYER]: { v: '{"token":""}', at: 5 } } }, local: { 'bk-player': 'stale' } }); await wait(c.page, 300);
    ok(await token(c.page) === '', 'the player: an older note does not bring back one who was deleted');
    await clean(c, 'the player gone');
    c = await open({}); await wait(c.page, 300);
    ok(!(await c.page.evaluate(() => Object.keys(localStorage))).some(k => /player/.test(k)), 'the player: a browser keeps none of it');
    await clean(c, 'the player in a browser');
  }
  // party codes both ways
  {
    const { partyOfRoom, readParty } = await import('../../src/core/party-code.js');
    ok(partyOfRoom('BBBB') === '000-000' && partyOfRoom('BCDF') === '000-443' && partyOfRoom('ZZZZ') === '159-999' && partyOfRoom('AAAA') === null && partyOfRoom('BCD') === null, 'party codes: a room as a number');
    ok(['BBBB', 'BCDF', 'ZZZZ', 'XKWP'].every(r => readParty(partyOfRoom(r)).room === r) && readParty('160-000').party === '160-000' && readParty('2cf-ghj').party === '2CF-GHJ' && !readParty('2CF-GH') && !readParty('ABE-DEF') && !readParty('abcdefgh12') && !readParty(null), 'party codes: back again, and a party that is not a room');
  }
}
