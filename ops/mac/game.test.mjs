import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gameId, releaseAction } from './game.mjs';

function bundle(sha) {
  const digest = data => [createHash('sha256').update(data).digest('hex'), data.length];
  return { v: 1, sha, contract: 1, race: 'v1', files: {
    'version.txt': digest(sha + '\n'), 'index.html': digest('kart'), 'src/main.js': digest('start()')
  } };
}

test('a new website stamp keeps the signed build or resumes its existing notarization', () => {
  const first = { game: gameId(bundle('a'.repeat(40))) };
  const next = bundle('b'.repeat(40));
  next.files = Object.fromEntries(Object.entries(next.files).reverse());
  const same = gameId(next);
  assert.equal(releaseAction(same, first), 'current');
  assert.equal(releaseAction(same, null, first), 'resume');
  for (const change of [b => b.files['src/main.js'][0] = '0'.repeat(64),
    b => delete b.files['src/main.js'], b => b.race = 'v2', b => b.contract++]) {
    const edited = structuredClone(next);
    change(edited);
    assert.equal(releaseAction(gameId(edited), first, first), 'build');
  }
  next.files['version.txt'] = bundle('a'.repeat(40)).files['version.txt'];
  assert.throws(() => gameId(next), /stamp/);
});
