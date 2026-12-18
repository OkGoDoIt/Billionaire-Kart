/* Guest identity when Share, Online, and deletion overlap. No server or browser required. */
import assert from 'node:assert/strict';
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false });
globalThis.BKShell = { v: 1, os: 'ios', platform: 'ios', form: 'phone', mode: 'bundled', store: 'appstore',
  liveOrigin: 'https://localhost:5231', caps: [], post() {}, listen() {} };
const storage = new Map(), requests = [];
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) } });
globalThis.fetch = (url, init) => new Promise(resolve => requests.push({ url, init, reply: token => resolve({ ok: true, json: async () => ({ token }) }) }));
const { openSession, playerToken, forgetPlayer, erasePlayer } = await import('../src/core/server.js');

const { deleteOnlineData } = await import('../src/core/erase.js');
const app = { save: { roomName: 'Guest' } };
// A private cup stores a second copy of the names for the Join screen.
const cup = 'billionaire-kart-v2:cup', progress = { at: Date.now(), index: 1, privateSeats: [0, 1], totals: { sam: 10, cook: 8 } };
storage.set(cup, JSON.stringify({ ...progress, names: ['Guest', 'Friend'], handles: [{ title: 1, number: 45 }, { title: 2, number: 2 }] }));
storage.set('bk-room', 'remembered-room');
const online = openSession(), share = openSession();
assert.equal(requests.length, 1, 'one player created for both actions');
const deletion = deleteOnlineData(app);
await assert.rejects(openSession(), /Deleting/);
assert.equal(requests.length, 1, 'hold deletion for the first session');
requests[0].reply('guest');
await Promise.all([online, share]);
await new Promise(resolve => setImmediate(resolve));
const remove = requests.pop();
assert.ok(remove.url.endsWith('/api/player/delete'));
assert.equal(remove.init.headers['X-BK-Player'], 'guest');
assert.ok(storage.get(cup).includes('Guest'), 'names stay until deletion succeeds');
remove.reply();
await deletion;
assert.equal(app.save.roomName, null);
assert.equal(playerToken(), '');
assert.deepEqual(JSON.parse(storage.get(cup)), progress, 'forget private cup names and keep standings');
assert.equal(storage.has('bk-room'), false, 'never rejoin the room after erasure');

const stale = openSession();
forgetPlayer();
const fresh = openSession();
requests[1].reply('forgotten');
await assert.rejects(stale, /forgotten/);
assert.equal(storage.get('bk-player'), '', 'an old answer cannot restore deleted credentials');
assert.equal(openSession(), fresh, 'an old answer cannot displace the next request');
requests[2].reply('new');
await fresh;
await assert.rejects(erasePlayer(async () => { throw new Error('offline'); }), /offline/);
assert.equal(playerToken(), 'new', 'failed deletion leaves the token for retry');
console.log('session-check: ok');
