'use strict';
/* Steam in the game, against the stand-in (steam-standin.js): what is offered, joining, saves, and a game without Steam. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { attach, start, saveFolder, partition, words, _reset } = require('../steam.js');
const { connect } = require('../steam-client.js');
const { fromArgv } = require('../links.js');
const { standin } = require('./steam-standin.js');
const { testKit, LIVE } = require('./kit.js');

const ROOM = { code: 'BCDF', public: false, members: 2, capacity: 8, phase: 'lobby', title: "Sam's room" };
function up(opts, more = {}) {
  const steam = standin(opts), kit = testKit({ pkg: { steamAppId: 480 }, ...more }), opened = [], waits = [];
  let tick = null;
  attach(kit, { steam, open: u => opened.push(u), every: fn => { tick = fn; return 0; }, later: fn => waits.push(fn), scaleOf: () => 2 });
  return { steam, kit, opened, waits, tick: () => tick(), told: steam.told };
}

test('without Steam nothing is offered, whatever the reason', () => {
  const kit = testKit(); attach(kit, { steam: null });
  assert.deepEqual([kit.caps, kit.fields, kit.sent], [[], {}, []]);
  _reset(); assert.equal(start({ pkg: {} }), null);                                   // not Steam's package
  _reset(); assert.equal(start({ pkg: {}, env: { BK_STEAM: 'standin' } }), null);       // an installed app takes no test switch
  _reset(); const logs = []; assert.equal(start({ pkg: { store: 'steam', steamAppId: 480 }, dir: '/nowhere', log: (...a) => logs.push(a.join(' ')) }), null);   // no library
  assert.match(logs.at(-1), /goes on without it/); _reset();
});

test('the driver: no Steam running is no Steam, and a library that fails is not a crash', () => {
  const lib = init => () => ({ SteamworksSDK: { getInstance: () => ({ setLogger() {}, setSdkPath() {}, init }) } });
  assert.equal(connect({ appId: 480, dir: '/x', load: lib(() => false) }), null);
  assert.equal(connect({ appId: 480, dir: '/x', load: lib(() => { throw new Error('no libsteam_api'); }) }), null);
});

test('the driver hears invitations, keyboard dismissal, and save changes and stops before Steam closes', () => {
  const order = [], made = [];
  class Push { constructor(_l, _c, name, id, size, fn) { Object.assign(this, { name, id, size, fn }); made.push(this); } register() { order.push('+' + this.id); } unregister() { order.push('-' + this.id); } }
  const sdk = { setLogger() {}, setSdkPath() {}, init: () => true, getStatus: () => ({ steamId: '76561197960287930' }), friends: { getPersonaName: () => 'Sam' }, overlay: { onGameOverlayActivated() {} }, shutdown: () => order.push('shutdown') };
  const c = connect({ appId: 480, dir: '/x', load: f => (f.endsWith('SteamPushCallback.js') ? { SteamPushCallback: Push } : { SteamworksSDK: { getInstance: () => sdk } }) });
  const heard = []; c.on('join', t => heard.push(t)); c.on('keyboard', () => heard.push('closed')); c.on('files', () => heard.push('sync'));
  const bytes = Buffer.alloc(264, 0); bytes.write('+bkroom BCDF', 8);
  made.find(p => p.id === 337).fn(bytes); made.find(p => p.id === 738).fn(Buffer.alloc(1)); made.find(p => p.id === 1333).fn(Buffer.alloc(1));
  c.close();
  assert.deepEqual(heard, ['+bkroom BCDF', 'closed', 'sync']); assert.deepEqual(order, ['+337', '+738', '+1333', '-337', '-738', '-1333', 'shutdown']);
});

test('Join Game is there while the room can be joined, and no longer', () => {
  const { kit, told } = up();
  assert.equal(told.presence.connect, undefined);
  assert.ok(kit.caps.includes('rooms')); assert.deepEqual(up({}, { caps: ['rooms'] }).kit.caps.filter(c => c === 'rooms'), ['rooms']);   // or the page says nothing of its room
  kit.page('room.state', { room: ROOM });
  assert.deepEqual(told.presence, { connect: '+bkroom BCDF', steam_player_group: 'BCDF', steam_player_group_size: '2', steam_display: '#FriendsRoom' });
  kit.page('room.state', { room: { ...ROOM, members: 8 } }); assert.equal(told.presence.connect, undefined);     // full
  kit.page('room.state', { room: { ...ROOM, public: true } });                                                     // strangers: no code, no group
  assert.deepEqual(told.presence, { steam_display: '#Online' });
  kit.page('room.state', { room: { ...ROOM, members: 1, holdMs: 0 } });                                            // only the Players screen opened it
  assert.deepEqual(told.presence, { steam_display: '#Menus' });
  kit.page('room.state', { room: ROOM }); kit.page('room.state', { room: null });
  assert.deepEqual(told.presence, { steam_display: '#Menus' });
  const old = up(); old.kit.page('app.state', { screen: 'onlineRoom', mode: 'online', room: { joinable: true, code: 'BCDF' } });   // a game from before room.state
  assert.equal(old.told.presence.connect, '+bkroom BCDF');
});

test('a friend who joins: from a closed game, in the menus, and never with anything but a room', () => {
  assert.equal(fromArgv(['/app', '--ozone-platform=x11', '+bkroom', 'BCDF'], LIVE), LIVE + '/?room=BCDF');
  assert.equal(fromArgv(['/app', '+bkroom BCDF'], LIVE), LIVE + '/?room=BCDF');
  assert.deepEqual(up({ launch: '+bkroom BCDF' }).kit.links, [[LIVE + '/?room=BCDF', 'steam']]);
  const { steam, kit } = up();
  steam.say('join', '+bkroom XZWV');
  for (const bad of ['', '+bkroom ABCD', '+bkroom bcdf', '+bkroom BCDFG', '+connect BCDF', 'https://evil.example/', '+bkroom BCDF'.padStart(400, 'x'), null]) { steam.say('join', bad); assert.equal(fromArgv(['/app', ...String(bad).split(' ')], LIVE), null, String(bad)); }
  assert.deepEqual(kit.links, [[LIVE + '/?room=XZWV', 'steam']]);
});

test('invitations only where Steam can show its list, which may come up late', () => {
  const { steam, kit, told, waits } = up();
  assert.ok(kit.caps.includes('invite')); assert.deepEqual(kit.fields.invites, []);
  kit.page('room.state', { room: ROOM });
  assert.equal(kit.page('invite.open', { kind: 'steam' }).said.fail, 'unavailable');
  steam.overlayOn = true; waits.shift()();
  assert.deepEqual(kit.sent.at(-1), ['invites.changed', { invites: [{ kind: 'steam', label: 'Invite Steam friends' }] }]);
  assert.deepEqual(kit.page('invite.open', { kind: 'steam' }).said.ok, { result: 'menu' }); assert.deepEqual(told.invited, ['+bkroom BCDF']);
  kit.page('room.state', { room: null }); assert.equal(kit.page('invite.open', { kind: 'steam' }).said.fail, 'unavailable');
  const never = up(); let n = 0; while (never.waits.length) { never.waits.shift()(); n++; } assert.ok(n < 100);   // it gives up
});

test('achievements, times, the name, the pause, and the end', async () => {
  const { steam, kit, told, opened, tick } = up({ name: 'Sam the Magnificent One' });
  assert.equal(kit.fields.suggestedName, undefined);
  assert.ok(!kit.caps.includes('suggestedName') && !kit.sent.some(([event]) => event === 'identity.changed'));
  assert.ok(!JSON.stringify(kit.fields).includes(steam.name));
  assert.deepEqual(kit.page('services.status').said.ok, { kind: 'steam', signedIn: true, alias: 'Sam the Magnificent One' });
  kit.page('achievement.unlock', { id: 'first_race' }, false); kit.page('achievement.unlock', { id: '../x' }, false);
  kit.page('leaderboard.submit', { board: 'tt150_silicon-valley', value: 91234 }, false); kit.page('leaderboard.submit', { board: 'tt150_davos', value: 1.5 }, false);
  await new Promise(r => setImmediate(r));
  assert.deepEqual([told.unlocked, told.scores], [['ACH_FIRST_RACE'], [['TT150_SILICON_VALLEY', 91234]]]);
  kit.page('services.show', { view: 'achievements' }); assert.match(opened[0], /my\/stats\/480\/achievements$/);
  steam.overlayOn = true; kit.page('services.show', { view: 'achievements' }); assert.deepEqual([told.shown, opened.length], [['achievements'], 1]);
  steam.say('overlay', true); steam.say('overlay', false);
  assert.deepEqual(kit.sent.slice(-2), [['app.pause', { reason: 'overlay' }], ['app.resume', { reason: 'overlay' }]]);
  tick(); kit.quit[0](); assert.deepEqual([told.ticks, told.closed], [1, true]);
});

test('the keyboard: clear of the field, in the pixels of the window, and answered when it is closed', () => {
  const { steam, kit, told } = up({}, { win: {} });
  const first = kit.page('ui.textInput', { title: 'Your name', rect: { x: 10, y: 20.4, w: 100, h: 30 } });
  assert.deepEqual(told.keyboards, [{ x: 20, y: 41, w: 200, h: 60 }]); assert.equal(first.said, undefined);
  steam.say('keyboard'); assert.deepEqual(first.said, { ok: {} });
  assert.equal(up({ keyboard: false }).kit.page('ui.textInput', { rect: {} }).said.fail, 'unavailable');
});

test('every state has words, and they are in the file for Steamworks', () => {
  const vdf = fs.readFileSync(path.join(__dirname, '..', 'steam', 'rich-presence.vdf'), 'utf8');
  const tokens = new Set([...vdf.matchAll(/^\s*"#(\w+)"\s+"[^"]+"/gm)].map(m => m[1])), used = new Set();
  for (const room of [null, { public: true }, { public: false }]) for (const screen of ['title', 'race']) for (const mode of [undefined, 'grandprix', 'quick', 'timetrial', 'online']) used.add(words({ screen, mode }, room));
  assert.deepEqual([...used].sort(), [...tokens].sort());
  assert.deepEqual([words({ screen: 'race', mode: 'grandprix' }, null), words({ screen: 'race', mode: 'online' }, { public: false }), words({ screen: 'tracks', mode: 'timetrial' }, null)], ['GrandPrix', 'FriendsRace', 'Menus']);
});

test('a save for each player: the first takes over what was there, the second starts anew, and without Steam the only player keeps theirs', () => {
  const base = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bk-steam-')), 'save'), A = '76561197960287930', B = '76561197960287931';
  const as = id => { _reset(); const env = { BK_STEAM: 'standin' }; const s = start({ dev: true, env, pkg: {} }); s.id = id; return saveFolder(base, { dev: true, env, pkg: { store: 'steam' } }); };
  fs.mkdirSync(base, { recursive: true }); fs.writeFileSync(path.join(base, 'billionaire-kart-v2.json'), '{"at":1,"v":"x"}');
  _reset(); assert.equal(saveFolder(base, { pkg: {} }), base);                       // every other package: as it was
  fs.writeFileSync(path.join(base, 'billionaire-kart-v2~player.json'), '{"at":1,"v":"local-only"}');
  const a = as(A); assert.equal(a, path.join(base, A)); assert.ok(fs.existsSync(path.join(a, 'billionaire-kart-v2.json')));
  _reset(); assert.equal(saveFolder(base, { pkg: { store: 'steam', steamAppId: 1 }, dir: '/nowhere' }), a);   // Steam did not come up
  const b = as(B); assert.equal(b, path.join(base, B)); assert.ok(!fs.existsSync(path.join(b, 'billionaire-kart-v2.json')));
  assert.ok(!fs.existsSync(path.join(a, 'billionaire-kart-v2~player.json')));
  assert.equal(partition(base), null); assert.notEqual(partition(a), partition(b));
  assert.ok(partition(a).startsWith('persist:') && !partition(a).includes(A));
  fs.mkdirSync(b);   // as the save store does
  assert.equal(as(A), a);
  _reset(); assert.equal(saveFolder(base, { pkg: { store: 'steam', steamAppId: 1 }, dir: '/nowhere' }), base);   // two players: nobody's
  _reset(); fs.rmSync(path.dirname(base), { recursive: true, force: true });
});

test('Steam Cloud shares records only, with no player token, name, or device settings in either direction', t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-records-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const saveDir = path.join(base, standin().id), file = path.join(saveDir, 'records.json');
  const { kit } = up({}, { saveDir });
  assert.ok(kit.caps.includes('cloudSave'));
  assert.deepEqual(kit.page('cloud.get').said.ok.values, []);
  const data = { trophies: {}, best: {}, stats: { races: 7 } };
  const value = JSON.stringify({ ...data, online: { name: 'Private' }, player: 'local-only', settings: { sound: 0 } });
  kit.page('cloud.set', { value });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), data);
  kit.page('cloud.set', { value: '{}' });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), data);
  fs.writeFileSync(file, value);
  assert.deepEqual(kit.page('cloud.get').said.ok.values.map(s => JSON.parse(s)), [data]);
  assert.ok(!up({}, { saveDir: base }).kit.caps.includes('cloudSave'));
});

test('a Deck waking after Steam replaces its save merges progress before any stale page write', async t => {
  const { SaveStore, fileOf } = require('../store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-wake-')), saveDir = path.join(dir, standin().id);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const saveStore = new SaveStore(saveDir), powerMonitor = new (require('node:events').EventEmitter)();
  const { kit, steam } = up({}, { saveStore, saveDir, powerMonitor });
  const records = n => JSON.stringify({ best: {}, trophies: {}, stats: { races: n } });
  const file = path.join(saveDir, 'records.json');
  kit.page('cloud.get'); kit.page('cloud.set', { value: records(10) });
  fs.writeFileSync(file, records(12));
  kit.page('cloud.set', { value: records(11) });   // already in flight before Steam's callback
  assert.equal(fs.readFileSync(file, 'utf8'), records(12));
  assert.deepEqual(kit.sent.pop(), ['cloud.changed', { value: records(12), revision: 1 }]);
  kit.page('cloud.set', { value: records(13), revision: 1 });
  assert.equal(fs.readFileSync(file, 'utf8'), records(13));
  const key = 'billionaire-kart-v2:ghost:davos:150', ghost = time => JSON.stringify({ time, d: [0, 0, 0, 1, 2, 3, 4, 5] });
  saveStore.set({ key, value: ghost(80), base: 0, at: 100 });
  const replay = time => fs.writeFileSync(path.join(saveDir, fileOf(key)), JSON.stringify({ at: 90, v: ghost(time) }));
  const delivered = () => new Promise(resolve => {
    const send = kit.send;
    kit.send = (name, data) => { send(name, data); if (name === 'store.changed') { kit.send = send; resolve(data); } };
  });
  replay(70);
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(records(7)), online: { name: 'Hidden' }, settings: { music: 0 } }));
  const first = delivered(); powerMonitor.emit('resume');
  assert.deepEqual(kit.sent.pop(), ['cloud.changed', { value: records(7), revision: 2 }]);
  assert.deepEqual(await first, { key, source: 'cloud', value: ghost(70), at: 101 });
  assert.equal(new SaveStore(saveDir).get(key).at, 90, 'no redundant write of the downloaded replay');
  kit.page('cloud.set', { value: records(13), revision: 2 });
  assert.equal(fs.readFileSync(file, 'utf8'), records(13));
  replay(85);
  const second = delivered(); steam.say('files');
  assert.equal((await second).value, ghost(70));
  assert.equal(JSON.parse(fs.readFileSync(path.join(saveDir, fileOf(key)), 'utf8')).v, ghost(70));
  fs.writeFileSync(file, '{');
  kit.page('cloud.set', { value: records(14), revision: 2 });
  assert.equal(fs.readFileSync(file, 'utf8'), '{');
  assert.ok(kit.sent.every(([event]) => event === 'store.changed'));
});

test('a queued replay cannot erase a faster Steam download before, during, or after wake', async t => {
  const { SaveStore, fileOf } = require('../store');
  const { EventEmitter } = require('node:events');
  const key = 'billionaire-kart-v2:ghost:davos:150';
  const ghost = time => JSON.stringify({ time, step: 0.1, d: [0, 0, 0, 1, 2, 3, 4, 5] });
  for (const order of ['before', 'during', 'after', 'retry']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-replay-')), saveDir = path.join(dir, standin().id);
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(saveDir, fileOf(key)), powerMonitor = new EventEmitter();
    const download = time => fs.writeFileSync(file, JSON.stringify({ at: 90, v: ghost(time) }));
    let locked = false;
    const saveStore = new SaveStore(saveDir, { fs: { ...fs, renameSync(from, to) {
      if (locked) { locked = false; download(70); throw Object.assign(new Error('locked'), { code: 'EBUSY' }); }
      fs.renameSync(from, to);
    } } });
    const { kit, steam } = up({}, { saveStore, saveDir, powerMonitor });
    const save = (time, base) => saveStore.set({ key, value: ghost(time), at: base + 1, base });
    assert.ok(save(80, 99).ok);
    if (order === 'retry') locked = true;
    else download(70);
    if (order === 'during') powerMonitor.emit('resume');
    if (order === 'after') {
      const updated = new Promise(resolve => { kit.send = (name, data) => { if (name === 'store.changed') resolve(data); }; });
      steam.say('files');
      assert.equal((await updated).value, ghost(70));
    }
    const result = save(75, 100);
    assert.equal(result.conflict?.value, ghost(70), order);
    assert.equal(saveStore.get(key).v, ghost(70));
    assert.equal(new SaveStore(saveDir).get(key).v, ghost(70));
    assert.equal(fs.existsSync(file + '.tmp'), false);
    fs.writeFileSync(file, '{');
    assert.equal(save(65, result.conflict.at).error, 'write');
    assert.equal(fs.readFileSync(file, 'utf8'), '{', 'do not replace a partial download');
    // A subsequent real improvement must still win over a different downloaded run.
    download(72);
    assert.ok(save(65, result.conflict.at).ok);
    assert.equal(new SaveStore(saveDir).get(key).v, ghost(65));
  }
});

test('a replay that was damaged at the start and arrives whole from Steam counts, and is not set aside as damaged later', async t => {
  const { SaveStore, fileOf } = require('../store');
  const key = 'billionaire-kart-v2:ghost:davos:150', ghost = time => JSON.stringify({ time, step: 0.1, d: [0, 0, 0, 1, 2, 3, 4, 5] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-damaged-')), saveDir = path.join(dir, standin().id), file = path.join(saveDir, fileOf(key));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(saveDir);
  fs.writeFileSync(file, '{');
  const saveStore = new SaveStore(saveDir), { kit, steam } = up({}, { saveStore, saveDir });
  const updated = new Promise(resolve => { kit.send = (name, data) => { if (name === 'store.changed') resolve(data); }; });
  fs.writeFileSync(file, JSON.stringify({ at: 90, v: ghost(70) }));
  steam.say('files');
  const { at } = await updated;
  fs.writeFileSync(file, '{');   // the next download is only partly there
  assert.equal(saveStore.set({ key, value: ghost(65), at: at + 1, base: at }).error, 'write');
  assert.deepEqual([fs.readFileSync(file, 'utf8'), fs.existsSync(file + '.bad')], ['{', false]);
});

test('the lists for Steamworks name what the app sends', async () => {
  const { achievements, boards } = await import('../steam/lists.mjs'), { kit, told } = up();
  assert.ok(achievements.length > 30 && boards.length > 12); for (const l of [achievements, boards]) assert.equal(new Set(l.map(x => x.api)).size, l.length);
  kit.page('achievement.unlock', { id: 'board_meeting' }, false); kit.page('leaderboard.submit', { board: 'tt150_apple-park', value: 60000 }, false);
  await new Promise(r => setImmediate(r));
  assert.ok(achievements.some(a => a.api === told.unlocked[0])); assert.ok(boards.some(b => b.api === told.scores[0][0])); assert.doesNotMatch(boards.map(b => b.api).join(), /APPLE|WEWORK/);
});
