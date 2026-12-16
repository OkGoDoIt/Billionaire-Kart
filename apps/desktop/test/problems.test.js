'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ProblemLog, MOST, WAIT_MS } = require('../problems');

test('what went wrong waits for a page, goes without one, and keeps to the switch', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-problems-')), posts = [];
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
  const [url, body] = posts.at(-1);
  assert.equal(url, 'https://site/api/problem');
  assert.deepEqual(body.list.map(e => [e.n, e.p.doing ?? e.p.kind, e.p.sure]), [['crash', 'starting', 'certain'], ['app_problem', 'app_crash', undefined], ['crash', 'starting', 'likely']]);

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
