/* Playing together, from the page's side (docs/native/amendments-rooms.md): what an app hears of the room, its own invite
   buttons, the name it suggests, the links that start something (?go=, /r/CODE, party codes), and what its menus can offer.
   Run by tools/platform-check.mjs (--only rooms), which hands over its tools. */
import { readFileSync } from 'node:fs';

export async function roomsCases({ open, ok, posts, wait, toMain, clean, stored, save, KEY, racing }, nearbyOnly = false) {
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

  // A private invite is visible only while someone is showing it. Reading the
  // list must not create a player or transmit a stored player token.
  {
    const shell = { mode: 'bundled', player: 'known-player', caps: ['store', 'links'] };
    const flag = { id: 'fresh', label: 'Roger', mode: 'cup' };
    const reads = [];
    const api = async ctx => {
      await ctx.route('**/healthz', r => r.fulfill({ json: { ok: true, protocol: 1 } }));
      await ctx.route('**/api/nearby', r => {
        reads.push(r.request().headers());
        return r.fulfill({ json: { rooms: [flag, { code: 'BCDF', name: 'Private name' }] } });
      });
    };
    const guest = await open({ shell, route: api });
    const g = guest.page;
    await toMain(g);
    const ask = g.locator('.near-race');
    await ask.waitFor();
    ok(reads.length && reads.every(h => !h.cookie && !h['x-bk-player']) && await g.evaluate(() => !BK.app.online) &&
      /Grand Prix.*Roger’s room.*Ask to join/.test(await ask.textContent()) &&
      !/Private name|BCDF/.test(await g.locator('.pr-discovery').textContent()), 'the main menu finds a private race anonymously');
    await online(g);
    await wait(g, 700); await ask.click();
    await g.waitForFunction(() => __sent.some(m => m.t === 'near' && m.look && m.unified));
    await g.evaluate(f => BK.app.online.near.heard([f]), flag);
    const request = await sent(g);
    ok(request.some(m => m.t === 'near' && m.ask === 'fresh') && !request.some(m => ['preview', 'join'].includes(m.t)), 'choosing a room only asks permission');
    const reply = (id, status) => g.evaluate(([id, status]) => BK.app.online.near.knock({ id, status, label: 'Maya', code: status === 'accepted' ? 'BCDF' : undefined }), [id, status]);
    await reply('request1', 'pending');
    await reply('stale', 'accepted');
    ok(!(await sent(g)).length && /Maya/.test(await g.locator('.near-pending').textContent()), 'an old reply leaves the active request pending');
    await g.keyboard.type('BCDF');
    await g.evaluate(() => BK.app.menus.screen.take('BCDF', { how:'paste' }));
    ok(!(await sent(g)).length && !await g.locator('.ol-key,.ol-boxes,.ol-scan-btn').first().isVisible() &&
      /Roger’s room/.test(await g.locator('.near-pending').textContent()), 'waiting for approval shows the destination and prevents entering a different code');
    await g.getByRole('button', {name:'Cancel'}).click();
    await reply('request1', 'accepted');
    const cancelled = await sent(g);
    ok(cancelled.some(m => m.cancel === 'request1') && !cancelled.some(m => m.t === 'preview') &&
      await g.locator('.ol-key').first().isVisible(), 'cancelling restores code entry and ignores late approval');
    await deliver(g, 'device.changed', { network:'cellular' });
    await g.waitForFunction(() => __sent.some(m => m.t === 'near' && m.look === false));
    await g.evaluate(f => BK.app.online.near.heard([f]), flag);
    ok(!await ask.isVisible(), 'switching to cellular clears nearby listings and ignores delayed replies');
    await deliver(g, 'device.changed', { network:'wifi' });
    await g.waitForFunction(() => __sent.some(m => m.t === 'near' && m.look));
    await g.evaluate(f => BK.app.online.near.heard([f, { ...f, id:'other', label:'Jules' }]), flag);
    await g.evaluate(() => BK.app.online.near.ask('other'));
    await g.getByRole('button', {name:'Cancel'}).click();
    await g.evaluate(() => BK.app.online.near.ask('fresh'));
    ok((await sent(g)).filter(m => m.ask).length === 1, 'a second request waits for cancellation on the same connection');
    await reply('abandoned', 'pending');
    await reply('abandoned', 'accepted');
    const retry = await sent(g);
    ok(retry[0]?.cancel === 'abandoned' && retry[1]?.ask === 'fresh' && !retry.some(m => m.t === 'preview'),
      'cancel before acknowledgement cannot redirect the next request to the previous room');
    await reply('request2', 'pending');
    await reply('request2', 'accepted');
    const accepted = await sent(g);
    ok(accepted.some(m => m.t === 'preview' && m.code === 'BCDF') && !accepted.some(m => m.t === 'join'), 'acceptance checks for available karts before joining');
    await g.evaluate(() => BK.app.online._joinInvitation({ code:'BCDF', phase:'lobby', unified:true, members:[] }));
    ok((await sent(g)).some(m => m.t === 'join' && m.code === 'BCDF' && m.screen === 'own'), 'an accepted guest automatically races on their own device');
    const group = { unified: true, host: 'm2' };
    await route(g, { ...group, members: [
      { id:'m2', screen:'m2', kind:'TV', label:'Blue TV', racer:'elon', name:'Robin', connected:true },
      { id:'m1', screen:'m1', kind:'phone', label:'Red phone', racer:'sam', name:'Alex', connected:true },
    ] });
    const toggle = g.locator('.near-switch'), prompt = g.locator('.near-requests');
    const knock = (id, label) => g.evaluate(([id, label]) => BK.app.online.near.knock({ id, label }), [id, label]);
    ok(await toggle.getAttribute('aria-checked') === 'false' && !(await sent(g)).some(m => m.t === 'near' && m.show), 'joining a friend does not advertise on another network');
    await knock('one', 'Maya'); await knock('two', 'Jules');
    await toggle.click();
    await g.waitForFunction(() => __sent.some(m => m.t === 'near' && m.show));
    await toggle.click();
    ok((await sent(g)).some(m => m.t === 'near' && m.show === false) && /Maya/.test(await prompt.textContent()), 'opting out stops this device advertising without discarding other invitations');
    await reply('one', 'declined');
    ok(/Jules/.test(await prompt.textContent()), 'the first reply anywhere in the room advances everyone to the next request');
    await g.getByRole('button', { name: /Engine class/i }).click();
    await g.locator('.screen-setup .near-requests').waitFor();
    await g.evaluate(() => BK.app.menus.focus(document.querySelector('.near-requests .go'), false));
    await g.keyboard.press('Enter');
    ok((await sent(g)).some(m => m.t === 'near' && m.reply === 'two' && m.accept), 'a guest can accept on the rules screen with the keyboard');
    await g.locator('.players-button').click();
    ok(await toggle.getAttribute('aria-checked') === 'false' && !(await sent(g)).some(m => m.t === 'near' && m.show), 'opening Players for settings keeps guest discovery off');
    const seats = { ...group, members: [
      { id:'m2', screen:'m2', racer:'elon', name:'Robin', connected:true },
      { id:'m1', screen:'m1', racer:'sam', name:'Alex', connected:true },
      { id:'m3', device:'m1', screen:'m1', local:'p2', racer:'zuck', name:'Lynn', connected:true }
    ] };
    await route(g, seats);
    await sent(g);
    await g.evaluate(() => {
      const O = BK.app.online;
      O.conn.ready = false;
      O.renameSeat('p1', 'Ali'); O.renameSeat('p2', '');
      O.conn.ready = true;
      O.resumingSeats = true;
    });
    await route(g, seats);
    const edits = await sent(g);
    ok(edits.some(m => m.t === 'name' && m.name === 'Ali') && edits.some(m => m.t === 'local' && m.key === 'p2' && m.name === ''),
      'edits and clears made while reconnecting reach their own seats');
    seats.members[1].name = 'Ali'; seats.members[2].name = null;
    await route(g, seats);
    await g.evaluate(() => { BK.app.online.resumingSeats = true; });
    await route(g, seats);
    ok(!(await sent(g)).some(m => m.t === 'local' || m.t === 'name'), 'acknowledged edits are not repeated');
    await route(g, { ...group, watching:true }, [['m2', 'elon']]);
    await knock('three', 'Green Kart');
    await g.getByRole('button', { name: 'Accept' }).click();
    ok((await sent(g)).some(m => m.t === 'near' && m.reply === 'three' && m.accept), 'a spectator can accept a request without advertising or taking a kart');
    await knock('four', 'Orange Kart');
    await g.evaluate(() => BK.app.online.near.disconnected());
    ok(await prompt.isHidden(), 'disconnect clears any unanswered requests');
    await clean(guest, 'private nearby request');

    const host = async local => {
      const c = await open({ shell, local, route: api }), p = c.page;
      await toMain(p); await online(p);
      await p.locator('.main-nav .c1').click();
      await p.locator('.card.cup').first().click();
      ok(!(await sent(p)).some(m => m.t === 'create' || m.t === 'near' && m.show) && await p.evaluate(() => !BK.app.online.room && !document.querySelector('.ol-qr')), 'choosing a cup and racer never offers a room');
      await p.locator('.players-button').click();
      await p.waitForFunction(() => __sent.some(m => m.t === 'create' && m.unified && m.rules.mode === 'cup'));
      await route(p, { unified: true, rules: { mode: 'cup', cup: 'seed', cc: 150, cpus: true, level: 'normal', pick: 'vote' } });
      await p.locator('.near-switch').waitFor();
      return c;
    };
    const c = await host({}), p = c.page;
    await p.waitForFunction(() => __sent.some(m => m.t === 'near' && m.show));
    ok(await p.locator('.near-switch').getAttribute('aria-checked') === 'true', 'show nearby starts on when Add players opens');
    await p.evaluate(() => BK.app.online.near.knock({ id: 'request1', label: 'Maya' }));
    await p.getByRole('button', { name: 'Accept' }).click();
    ok((await sent(p)).some(m => m.t === 'near' && m.reply === 'request1' && m.accept), 'accepting a nearby guest answers only their request');
    await p.locator('.pr-foot .go').click();
    ok((await sent(p)).some(m => m.t === 'near' && m.show === false), 'returning to racers withdraws the invitation');
    await p.locator('.players-button').click();
    await p.waitForFunction(() => __sent.some(m => m.t === 'near' && m.show));
    await p.locator('.near-switch').click();
    const saved = await stored(p, KEY);
    ok((await sent(p)).some(m => m.t === 'near' && m.show === false) && saved.settings.nearby === false, 'turning off nearby persists on the device');
    await p.locator('.near-switch').click();
    await p.waitForFunction(() => __sent.some(m => m.t === 'near' && m.show));
    await route(p, { unified:true, watching:true, host:'m2' }, [['m2','sam']]);
    await sent(p);
    await route(p, { unified:true, host:'m2' }, [['m2','sam'], ['m1','elon']]);
    ok(await p.locator('.near-switch').getAttribute('aria-checked') === 'false' && !(await sent(p)).some(m => m.t === 'near' && m.show),
      'returning from Watch does not automatically reopen a former invitation');
    // A launch link can arrive just after the server restores a seat in an unfinished race.
    const starts = await p.evaluate(() => {
      const O = BK.app.online, old = O.room, next = { ...old, code: 'JKLM' }, seen = [];
      O.startRace = () => seen.push(O.room.code);
      const racing = room => ({ ...room, phase: 'race', race: { n: 1, slots: [{ member: 'm1', slot: 0 }] } });
      O.route(racing(old));
      O.route(next);
      O.route(racing(next));
      O.route(racing(next));
      return seen;
    });
    ok(starts.join() === 'BCDF,JKLM', 'a new invitation starts race one even after resuming race one elsewhere, exactly once per room');
    await clean(c, 'private nearby host');
    const again = await host({ [KEY]: save(saved) });
    ok(await again.page.locator('.near-switch').getAttribute('aria-checked') === 'false' && !(await sent(again.page)).some(m => m.t === 'near' && m.show), 'a new launch honors the saved preference');
    await clean(again, 'private nearby disabled');
  }
  if (nearbyOnly) return;

  // Walk the two shuffled decks in a solo lobby. A rival ends the joke immediately.
  {
    const c = await open({ phone: true, viewport: { width: 390, height: 844 }, route: ctx => ctx.clock.install() });
    const { page } = c;
    await page.waitForFunction(() => !document.getElementById('boot'));
    await toMain(page); await online(page); await route(page, { public: true });
    const card = page.locator('.ol-lobby .ol-tip');
    await card.waitFor();
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
    const { tips, jokes } = await page.evaluate(async () => {
      const { RACE_TIPS, SOLO_JOKES } = await import('/src/content/lobby.js');
      return { tips: RACE_TIPS.length, jokes: SOLO_JOKES.length };
    });
    const read = () => card.evaluate(el => ({ text: el.innerText, art: !!el.querySelector('img, svg') }));
    const advice = new Set(), humor = new Set();
    let tip;
    for (let i = 0; i < Math.max(tips, jokes); i++) {
      if (i) await page.clock.fastForward(8000);
      tip = await read();
      if (i < tips && tip.art && tip.text) advice.add(tip.text);
      await page.clock.fastForward(8000);
      const joke = await read();
      if (i < jokes && !joke.art && joke.text) humor.add(joke.text);
    }
    ok(advice.size === tips && humor.size === jokes, 'illustrated driving tips alternate with text-only jokes without repeats');
    await route(page, { public: true, until: await page.evaluate(() => performance.now() + 20000) }, [['m1', 'elon'], ['m2', 'sam']]);
    const restored = await read();
    ok(restored.text === tip.text && restored.art, 'a rival immediately restores the illustrated tip');
    await clean(c, 'public lobby rotation');
  }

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
    ok(JSON.stringify({ ...s, url: 0 }) === JSON.stringify({ code: 'BCDF', url: 0, public: false, host: true, members: 1, capacity: 6, phase: 'lobby', title: 'Room BCDF', joined: null, holdMs: 0 }) && /\/r\/BCDF\?hl=en$/.test(s.url), 'room.state in a room of one that nobody was invited to: ' + JSON.stringify(s));
    ok((await last(page, 'shortcuts.state')).room === null, 'shortcuts: no way back to a room that has nobody in it');
    await page.locator('.ol-name-btn').tap(); await wait(page, 150);
    const field = await page.evaluate(() => document.querySelector('input.ol-name-in').value);
    await page.keyboard.press('Enter'); await wait(page, 100);
    ok(field === 'Sam the Great an' && !(await stored(page, KEY))?.online, 'the suggestion stands in the name field, and is not saved as the player’s own');
    await deliver(page, 'identity.changed', { suggestedName: 'Sammy' }); await wait(page, 200);
    ok((await sent(page)).some(m => m.t === 'name' && m.name === 'Sammy') && await page.evaluate(() => document.querySelector('.ol-name').textContent) === 'Sammy', 'identity.changed: the room hears the new name, and the row shows it');
    await route(page, {}, [['m1', 'elon', 'Sammy'], ['m2', null, 'Andy']]); await wait(page, 100);
    ok((r => r.joined === 'Andy' && r.members === 2 && r.holdMs === 90000)((await last(page, 'room.state')).room), 'someone came in: joined is their name, and there is a seat to come back to');
    ok((await last(page, 'shortcuts.state')).room?.code === 'BCDF', 'shortcuts: back to the room');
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
    // Two displays can hold a room open. A display that starts driving is a new arrival.
    await page.evaluate(async () => {
      const { tellRoom } = await import('/src/platform/rooms.js');
      const online = { you: 'm1', nameOf: id => id === 'm1' ? 'Sam' : 'Andy' };
      const screen = { id: 'm1', displayOnly: true }, second = { id: 'm2', displayOnly: true };
      const say = members => tellRoom(online, { code: 'BCDF', unified: true, members }, location.origin + '/r/BCDF');
      say([screen]);
      say([screen, second]);
      second.displayOnly = false;
      say([screen, second]);
    });
    const [empty, first] = (await posts(page)).filter(m => m.cmd === 'room.state').slice(-2).map(m => m.args.room);
    ok(empty?.displayOnly && empty.members === 0 && !empty.joined && first?.displayOnly && first.members === 1 && first.joined === 'Andy',
      'room.state counts only drivers, including the first driver on an empty display');
    const previews = await page.evaluate(async () => {
      const { loadLanguage } = await import('/src/i18n/index.js');
      const { coded, codeIn } = await import('/src/core/links.js');
      const { tellRoom } = await import('/src/platform/rooms.js');
      const { parseGameLink } = await import('/src/platform/links.js');
      await loadLanguage('zh-Hant', { request: async () => Response.json({ 'Room {code}': '房間 {code}' }) });
      const url = 'https://billionaire-kart.okgodoit.com/r/BCDF';
      tellRoom({ you: 'm1', nameOf: () => 'Andy' }, { code: 'BCDF', members: [{ id: 'm1' }, { id: 'm2' }] }, url);
      const links = [coded(url + '?screen=Blue%20Mac'), coded(url + '?hl=zh-Hant&screen=Blue%20Mac', 'abcdefghij')];
      await loadLanguage('es', { request: async () => Response.json({ 'Room {code}': 'Sala {code}' }) });
      return links.map(link => ({ query: new URL(link).searchParams.getAll('hl'), target: parseGameLink(link), code: codeIn(link) }));
    });
    ok((await last(page, 'room.state')).room.url.endsWith('/r/BCDF?hl=zh-Hant') && previews.every(p =>
      p.query.join() === 'zh-Hant' && JSON.stringify(p.target) === JSON.stringify({ room: 'BCDF', screen: 'Blue Mac' })) &&
      !previews[0].code && previews[1].code === 'abcdefghij', 'room previews with or without attribution keep the screen and leave the receiving language alone');
    await clean(c, 'room.state, invite, and the name');
  }

  // The Players screen opens a room to show its code. Until somebody comes or is invited, an app says nothing of it outside
  // the game: no Live Activity, notice, or way back (a TestFlight tester met one for a room they never made).
  {
    const c = await open({ phone: true, route: async ctx => {
      await ctx.route('**/healthz', r => r.fulfill({ json: { ok: true, protocol: 1 } }));
      await ctx.route('**/api/nearby', r => r.fulfill({ json: { rooms: [] } }));
      await ctx.route('**/r/BCDF.jpg*', r => r.fulfill({ contentType: 'image/jpeg', body: '' }));
    }, shell: { mode: 'bundled', player: 'known-player', caps: ['store', 'links', 'rooms', 'invite', 'shortcuts', 'share'], more: { invites: [{ kind: 'gamecenter', label: 'Invite friends' }] },
      replies: { 'share.open': { ok: true, value: { result: 'cancelled' } }, 'invite.open': { ok: true, value: { result: 'cancelled' } } } } }), { page } = c;
    await toMain(page); await online(page);
    const unified = { unified: true, watchers: 0, rules: { mode: 'single', cc: 100, cpus: true, level: 'normal', pick: 'vote' } };
    const me = { id: 'm1', device: 'm1', screen: 'm1', kind: 'phone', racer: 'elon', connected: true };
    const crew = (page, others = [], over = {}) => page.evaluate(([room, members]) => BK.app.online.route({ code: 'BCDF', public: false, host: 'm1', phase: 'lobby', capacity: 8, holdMs: 90000, ...room, members: members.map((m, i) => ({ handle: { title: 148, number: 7135 + i }, ...m })) }), [{ ...unified, ...over }, [me, ...others]]);
    const outside = async () => { await wait(page, 120); const r = (await last(page, 'room.state')).room, back = (await last(page, 'shortcuts.state')).room; return r && `${r.code} ${r.holdMs} ${back ? 'back' : 'no way back'}`; };
    const tap = async name => { await page.locator('.pr-invite .btn', { hasText: name }).tap(); await wait(page, 150); };
    const QUIET = 'BCDF 0 no way back', WAITING = 'BCDF 90000 back';
    await page.evaluate(() => { BK.app.menus.beginEvent('vs'); BK.app.menus.open('privateRoom'); });
    await page.waitForFunction(() => __sent.some(m => m.t === 'create' && m.unified));
    await crew(page); await page.locator('.pr-invite .ol-qr').waitFor();
    ok(await outside() === QUIET, 'the Players screen opens a room, and the app keeps it to itself: ' + await outside());
    await crew(page, [{ id: 'l2', device: 'm1', screen: 'm1', local: 'p2', racer: 'sam', connected: true }]);
    ok(await outside() === QUIET, 'a second player at the same device is nobody to wait for');
    await crew(page);
    await tap('Share link');
    ok(await outside() === QUIET && (await posts(page)).filter(m => m.cmd === 'room.state').some(m => m.args.room?.holdMs === 90000), 'the share sheet can lead out of the game, so the app hears of the invitation before it opens, and that it was called off');
    await tap('Invite friends');
    ok(await outside() === QUIET, 'an invitation in Game Center that was called off');
    await page.evaluate(() => { window.__replies = { 'share.open': { ok: true, value: { result: 'shared' } } }; });
    await tap('Share link');
    ok(await outside() === WAITING, 'a link that was sent: there is somebody to wait for');
    await crew(page, [{ id: 'm2', device: 'm2', screen: 'm2', kind: 'phone', racer: 'sam', name: 'Andy', connected: true }]);
    await crew(page, [{ id: 'm2', device: 'm2', screen: 'm2', kind: 'phone', racer: 'sam', name: 'Andy', connected: false, reclaimable: true }]);
    ok(await outside() === WAITING, 'a friend who is only away is still there');
    await crew(page);
    ok(await outside() === QUIET, 'the last friend has left, so the room is quiet again');
    await crew(page, [], { watchers: 1 });
    ok(await outside() === WAITING, 'somebody who watches is there too');
    await crew(page);
    await page.locator('.pr-invite .ol-qr').tap(); await wait(page, 100);
    ok(await outside() === WAITING, 'showing the code big is an invitation');
    // the page starts again in the same room, for a new version of the game: the invitation still counts
    const again = () => page.evaluate(async () => {
      const { tellRoom, roomMatters } = await import('/src/platform/rooms.js?again=' + Math.random());
      tellRoom({ you: 'm1', nameOf: () => '' }, { code: 'BCDF', unified: true, members: [{ id: 'm1' }] }, location.origin + '/r/BCDF');
      return roomMatters();
    });
    ok(await again(), 'a page that starts again in the room knows of the invitation');
    await page.evaluate(() => BK.app.online.leaveRoom());
    ok(await outside() === null && !(await again()), 'and leaving the room forgets it');
    await clean(c, 'a room that nobody asked for');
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
  // An Android app answers only on the screens it knows for that (PlayerName.kt), so the editor has to be on one of them.
  {
    const c = await open({ shell: { platform: 'android', os: 'android', caps: ['store', 'firstName'], replies: { 'identity.firstName': { ok: true, value: { name: 'Zoë' } } } } });
    const { page } = c, kt = readFileSync(new URL('../../apps/android/app/src/main/kotlin/com/okgodoit/billionairekart/PlayerName.kt', import.meta.url), 'utf8');
    const screens = [.../SCREENS = setOf\(([^)]*)\)/.exec(kt)?.[1].matchAll(/"(\w+)"/g) || []].map(m => m[1]);
    await toMain(page); await online(page);
    await route(page, { unified: true }); await page.evaluate(() => BK.app.menus.open('privatePlayer', { id: 'm1' }));
    await page.getByRole('button', { name: 'Change name' }).click();
    await page.waitForFunction(() => document.querySelector('input.ol-name-in')?.list?.options[0]?.value === 'Zoë');
    const list = await posts(page), at = list.findLastIndex(m => m.cmd === 'identity.firstName'), on = list.slice(0, at).findLast(m => m.cmd === 'app.state')?.args.screen;
    ok(at > 0 && screens.includes(on), `Android offers the first name on the screen that asks for it (${on}; it knows ${screens.join(', ')})`);
    await clean(c, 'the first name on its own screen');
  }

  // ?go= in an app, warm and cold
  {
    const c = await open({ shell: {} });
    const { page } = c;
    for (const [url, want] of [['SITE/play?go=gp', 'cups:gp'], ['bkart://open/?go=quick', 'racers:vs'], ['SITE/play?go=friends', 'privateRoom:vs'], ['SITE/play?go=create', 'privateRoom:vs'], ['SITE/?go=trial&track=davos&cc=50', 'racers:timetrial:davos:50'], ['SITE/?go=trial&track=nowhere', 'racers:timetrial::'], ['SITE/?go=howto', 'howto'],
      ['SITE/play?go=options', 'options'], ['SITE/play?go=records', 'records'], ['SITE/play?go=items', 'items'], ['SITE/play?go=pair', 'pair'], ['SITE/?go=cup', 'main'], ['SITE/?go=nonsense', 'main']]) {
      await page.evaluate(() => BK.app.menus.reset('main')); await link(page, url);
      // The first link may be queued behind the title's shaders and the deferred links module.
      if (want === 'main') await wait(page, 500);
      else await page.waitForFunction(name => BK.app.menus.screen?.spec.name === name, want.split(':')[0], { timeout: 20000 });
      const { screen, flow } = await at(page);
      const got = screen === 'racers' && flow.mode === 'timetrial' ? `racers:timetrial:${flow.track || ''}:${flow.cc || ''}`
        : ['cups', 'racers', 'privateRoom'].includes(screen) ? `${screen}:${flow.mode}` : screen;
      ok(got === want, `${url}: ${got}`);
    }
    await page.evaluate(() => { BK.app.goOnline = o => (window.__online = o); BK.app.openPad = c => (window.__pad = c, true); BK.app.continueCup = () => (window.__cup = true); });
    for (const [url, want] of [['SITE/play?go=find', { go: 'find' }], ['SITE/play?go=join', { go: 'join' }], ['SITE/r/bcdf?i=abcdefgh', { room: 'BCDF' }],
      ['SITE/r/BCDF?screen=Blue%20Mac&hl=zh-Hant&i=abcdefgh', { room: 'BCDF', screen: 'Blue Mac' }],
      ['bkart://open/play?room=BCDF&screen=Gold+TV', { room: 'BCDF', screen: 'Gold TV' }],
      ['SITE/play?go=join&room=BCDF&screen=Red+iPad', { go: 'join', room: 'BCDF', screen: 'Red iPad' }],
      ['SITE/play?room=BCDF&screen=bad%2Flabel', { room:'BCDF' }], ['SITE/?room=BCDF', { room: 'BCDF' }], ['SITE/?c=000-443', { room: 'BCDF' }], ['SITE/?c=2CF-GHJ', { go: 'create', party: '2CF-GHJ' }], ['SITE/play?a=bk.activity.friends&c=000-443', { room: 'BCDF', how: 'gamecenter' }], ['SITE/play?a=bk.activity.friends&c=2CF-GHJ', { go: 'create', party: '2CF-GHJ', how: 'gamecenter' }]]) {
      await page.evaluate(() => { window.__online = null; BK.app.menus.reset('main'); }); await link(page, url); await wait(page, 300);
      const got = await page.evaluate(() => window.__online);
      ok(JSON.stringify(got) === JSON.stringify(want), `${url}: ${JSON.stringify(got)}`);
    }
    await link(page, 'SITE/pad/#bcdf'); await link(page, 'SITE/?go=cup'); await wait(page, 300);
    ok(await page.evaluate(() => window.__pad === 'BCDF' && window.__cup === true), 'a pad’s code and the cup go to the game’s own openPad and continueCup');
    // A controller covers the main menu while it drives another screen.
    await page.evaluate(() => { BK.app.pad = {}; window.__online = null; });
    await link(page, 'SITE/r/BCDF?screen=abcde01234'); await link(page, 'SITE/pad/#lmnp'); await wait(page, 600);
    ok(await page.evaluate(() => window.__pad === 'LMNP' && !window.__online && BK.app.pendingLink?.room === 'BCDF'),
      'a controller can pair again without joining a race behind it');
    await page.evaluate(() => { BK.app.pad = null; });
    await page.waitForFunction(() => window.__online?.room === 'BCDF');
    ok(await page.evaluate(() => window.__online.screen === 'abcde01234' && !BK.app.pendingLink),
      'closing the controller opens the pending invitation on its original display');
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
    const room = await open({ shell: { launchUrl: '/r/BCDF?screen=Blue%20Mac' }, first: ['title', 'online'] }); await room.page.waitForFunction(() => BK.app.online?.pendingJoin === 'BCDF', null, { timeout: 20000 }).catch(() => {});
    ok(await room.page.evaluate(() => BK.app.menus.screen?.spec.name === 'online' && BK.app.online?.pendingJoin === 'BCDF' && BK.app.online.hint === 'Blue Mac'), 'an app opened by a room QR keeps the screen and skips the title tap');
    await clean(room, 'cold room link');
    const resume = await open({ shell: {}, local: { 'bk-room': save({ at:Date.now(), hold:120000, code:'BCDF' }) }, first:['title','online'] });
    await resume.page.waitForFunction(() => BK.app.online?.pendingJoin === 'BCDF', null, { timeout:20000 }).catch(() => {});
    ok(await resume.page.evaluate(() => BK.app.online?.back && BK.app.online.pendingJoin === 'BCDF'), 'a browser handoff check preserves the seat saved by a native app');
    await clean(resume, 'cold room resume');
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
  // An installed browser can take a scanned screen locally.
  {
    const c = await open({});
    await c.page.waitForFunction(() => !document.getElementById('boot'));
    const got = await c.page.evaluate(async () => {
      const { takeRoom, rememberRoom } = await import('/src/ui/install.js');
      history.replaceState(null, '', '/?room=BCDF&screen=Blue+Mac');
      rememberRoom('BCDF');
      history.replaceState(null, '', '/?install=standalone');
      const link = await takeRoom();
      return { link, consumed: !localStorage.getItem('bk-room') && !document.cookie.includes('bk-room=') };
    });
    ok(got.link?.room === 'BCDF' && got.link.screen === 'Blue Mac' && got.consumed, 'a QR handoff preserves the target screen locally once');
    await clean(c, 'installed room QR');
  }
  // pasting, a room that cannot be joined, and rooms nearby
  {
    // The static test page has no server. Give the room flow a real server
    // address as well as the recording connection installed by online().
    const c = await open({ shell: { mode: 'bundled', caps: ['links'] } }), { page } = c;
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
    ok((await sent(page)).some(m => m.t === 'preview' && m.code === 'BCDF'), 'pasting on the main menu previews the invitation');
    for (const [code, want] of [['no_room', 'That room has closed|Open your own room,Back'], ['full', 'That room is full|Watch instead,Open your own room,Back'], ['version', 'That room is on a different version of the game|Try again,Open your own room,Back']]) {
      await page.evaluate(() => BK.app.online.join('BCDF')); await err(code); await wait(page, 200);
      ok(await heading() === 'onlineNoRoom|' + want, `${code}, after a link, a paste, or a room nearby: ${await heading()}`);
      if (code === 'full') {
        await page.locator('.ol-state .btn', { hasText: 'Watch instead' }).click();
        ok((await sent(page)).some(m => m.t === 'watch' && m.code === 'BCDF'), 'a full room can still be watched by code');
      }
    }
    await sent(page);
    await page.locator('.ol-state .btn', { hasText: 'Try again' }).click();
    ok((await sent(page)).some(m => m.t === 'preview' && m.code === 'BCDF'), 'retry checks the private invitation again before taking a seat');
    await err('no_room');
    await page.locator('.ol-state .btn', { hasText: 'Open your own room' }).click();
    await page.waitForFunction(() => __sent.some(m => m.t === 'create'));
    ok((await at(page)).screen === 'privateRoom' && (await sent(page)).some(m => m.t === 'create' && m.unified && m.rules.mode === 'single'),
      'a closed invitation can open a private Quick Race in Players');
    await page.evaluate(() => { const O = BK.app.online; O.leaveRoom(); O.leaving = false; O.show('onlineJoin'); }); await wait(page, 200);
    await paste('QKKN'); await wait(page, 100);
    const boxes = () => page.evaluate(() => [...document.querySelectorAll('.ol-box')].map(b => b.textContent).join('') + '|' + document.querySelector('.ol-err').textContent);
    ok(await boxes() === 'QKKN|' && (await sent(page)).some(m => m.t === 'preview' && m.code === 'QKKN'), 'pasting on the Join screen fills the boxes and previews the invitation');
    await err('no_room'); ok(await boxes() === 'QKKN|No room has that code.', 'a wrong code there says so beside the boxes');
    await page.evaluate(() => BK.app.menus.open('onlineJoin', { controller: true }));
    await paste('QKKN');
    ok(await boxes() === '|' && !(await sent(page)).some(m => ['preview', 'join'].includes(m.t)), 'a room pasted on the controller keypad cannot pair a phone');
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
