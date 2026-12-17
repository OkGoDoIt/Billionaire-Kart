'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ProblemLog, MOST, WAIT_MS } = require('../problems');

test('what went wrong waits for a page, goes without one, and keeps to the switch', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-problems-')), posts = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let timer = null, status = 500;
  const start = () => new ProblemLog({ dir, server: 'https://site', facts: () => ({ os: 'linux' }), fetch: async (url, o) => { posts.push([url, JSON.parse(o.body)]); return { ok: status < 300, status }; },
    timers: { setTimeout: (fn, ms) => { timer = { fn, ms }; return 1; }, clearTimeout: () => { timer = null; } } });
  const kinds = l => l.pending.map(p => p.kind + (p.away ? ' away' : ''));

  const a = start();
  assert.deepEqual(kinds(a), []);
  a.state('on'); a.trail('{"v":1}'); assert.equal(a.lastTrail, null, 'a page that goes on is nobody\'s past');
  a.pageEnded({ by: 'render_process', reason: 'oom' }); assert.equal(a.lastTrail, '{"v":1}'); a.fault(new Error('boom'));
  const b = start();   // the run before never said that it ended
  assert.equal(b.lastTrail, '{"v":1}'); b.trail(''); assert.equal(start().lastTrail, null, 'a page that ended as it should leaves none');
  assert.deepEqual(kinds(b), ['page_ended', 'app_crash', 'page_ended']);
  assert.deepEqual([b.pending[2].sure, b.pending[2].at], ['likely', undefined]);
  assert.equal(timer.ms, WAIT_MS);
  await b.send();
  assert.equal(b.pending.length, 3, 'a server that fails gets them again');
  status = 204; await b.send();
  assert.deepEqual(kinds(b), []);
  const [url] = posts.at(-1);
  assert.equal(url, 'https://site/api/problem');
  assert.deepEqual(posts.slice(-3).flatMap(([, body]) => body.list).map(e => [e.n, e.p.doing ?? e.p.kind, e.p.sure]), [['crash', 'starting', 'certain'], ['app_problem', 'app_crash', undefined], ['crash', 'starting', 'likely']]);

  b.state('on', false);
  const c = start();
  assert.deepEqual(kinds(c), ['page_ended away'], 'nobody could see it');
  c.taken([c.pending[0].id]); c.state('ended');
  assert.deepEqual(kinds(start()), []);
  for (let i = 0; i < MOST + 5; i++) c.note('reloaded');
  assert.equal(c.pending.length, MOST);
  c.share(false); c.note('reloaded');
  const d = start();
  assert.deepEqual([d.sharing, kinds(d)], [false, []]);
});

test('a retry keeps the original race, build, and id, without the error text or paths', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-retry-')), bodies = [], replies = [413, 204, 204];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const start = () => new ProblemLog({ dir, server: 'https://site', facts: () => ({ os: 'linux', build: 'fffffff', version: '1.2.0' }),
    fetch: async (_url, o) => { bodies.push(JSON.parse(o.body)); const status = replies.shift(); return { ok: status === 204, status }; },
    timers: { setTimeout: () => 1, clearTimeout: () => {} } });
  const a = start();
  a.trail(JSON.stringify({ v: { build: 'abc0123', app_version: '1.0.0', room: 'PRIVATE' }, doing: 'building', step: 'shaders',
    track: 'datacenter', online: true, mem: { textures: 42, extra: 'PRIVATE' }, most: { heap: 200 }, steps: [[123, 'PRIVATE']] }));
  a.pageEnded({ by: 'render_process', reason: 'oom', screen: 'PRIVATE' });
  const id = a.pending[0].id;
  a.trail('');
  a.fault({ name: 'TypeError', message: 'PRIVATE', stack: 'TypeError: PRIVATE\n  at run (' + path.resolve(__dirname, '../main.js') + ':11:5)\n  at /home/PRIVATE/other.js:1:1' });
  const b = start();
  assert.doesNotMatch(JSON.stringify(b.pending), /PRIVATE/);
  await b.send();
  assert.deepEqual(b.pending.map(p => p.id), [id]);
  const c = start();
  await c.send();
  assert.equal(start().pending.length, 0);
  assert.equal(bodies[2].list[0].id, id);
  assert.deepEqual(bodies[2].list[0], bodies[0].list[0]);
  const p = bodies[2].list[0].p;
  assert.deepEqual([p.doing, p.step, p.track, p.online, p.mem.textures, p.most.heap], ['building', 'shaders', 'datacenter', true, 42, 200]);
  assert.deepEqual([bodies[2].app.build, bodies[2].app.version], ['abc0123', '1.0.0']);
  assert.equal(bodies[1].list[0].p.stack, 'app/main.js:11:5');
  assert.doesNotMatch(JSON.stringify(bodies), /PRIVATE/);
  c.note('start_failed', { message: 'app.bootFailed module PRIVATE' });
  const pending = c.send();
  c.share(false);
  await pending;
  assert.equal(bodies.length, 3, 'turning off statistics while waiting for device facts sends nothing');
  assert.equal(start().pending.length, 0);
});
