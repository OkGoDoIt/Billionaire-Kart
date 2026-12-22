import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gameId, releaseAction } from './game.mjs';

function bundle(sha, extra = '') {
  const digest = data => [createHash('sha256').update(data).digest('hex'), Buffer.byteLength(data)];
  const tally = 'page.build="' + sha + '";' + extra + '\n';
  return [{ v: 1, sha, contract: 1, race: 'v1', files: {
    'version.txt': digest(sha + '\n'), 'index.html': digest('kart'),
    'src/core/tally.js': digest(tally), 'src/main.js': digest('start()')
  } }, tally];
}

test('a website deploy keeps the signed build or resumes notarization unless the game changed', () => {
  const first = { game: gameId(...bundle('a'.repeat(40))) };
  const [next, tally] = bundle('b'.repeat(40));
  next.files = Object.fromEntries(Object.entries(next.files).reverse());
  const same = gameId(next, tally);
  assert.equal(releaseAction(same, first), 'current');
  assert.equal(releaseAction(same, null, first), 'resume');
  for (const change of [b => b.files['src/main.js'][0] = '0'.repeat(64),
    b => delete b.files['src/main.js'], b => b.race = 'v2', b => b.contract++]) {
    const edited = structuredClone(next);
    change(edited);
    assert.equal(releaseAction(gameId(edited, tally), first, first), 'build');
  }
  assert.equal(releaseAction(gameId(...bundle(next.sha, 'send();')),first,first), 'build');
  assert.throws(() => gameId(next, tally + 'x'), /Analytics/);
  next.files['version.txt'] = bundle('a'.repeat(40))[0].files['version.txt'];
  assert.throws(() => gameId(next, tally), /stamp/);
});
