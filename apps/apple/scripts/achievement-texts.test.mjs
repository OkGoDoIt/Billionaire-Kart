import assert from 'node:assert/strict';
import test from 'node:test';
import { differences, write } from './achievement-texts.mjs';

const RESOURCES = {
  achievements: [{ vendorIdentifier: 'bk.ach.one', points: 30 }, { vendorIdentifier: 'bk.ach.two', points: 5 }, { vendorIdentifier: 'bk.ach.same', points: 10 }],
  achievementLocalizations: Object.fromEntries([['one', 'Win an online race.'], ['two', 'Win a race.'], ['same', 'Finish.']].map(([id, line]) => [`bk.ach.${id}`, [{ locale: 'en-US', name: id, beforeEarnedDescription: line, afterEarnedDescription: line }]])),
};
/** App Store Connect with three achievements. `states`: the versions of each, oldest first. */
function connect(states) {
  const writes = [], had = { one: [20, 'Finish an online race.'], two: [10, 'Win a race.'], same: [10, 'Finish.'] };
  const apple = async (method, path, data) => {
    if (method !== 'GET') { writes.push([method, path, data.attributes]); return null; }
    if (path === '/apps/app/gameCenterDetail') return { data: { id: 'detail' } };
    if (path.startsWith('/gameCenterDetails/detail/gameCenterAchievements')) return { data: Object.entries(had).map(([id, [points]]) => ({ id, attributes: { vendorIdentifier: `bk.ach.${id}`, points, archived: false } })) };
    const [, id, what] = /^(?:\/v2)?\/gameCenterAchievements\/(\w+)\/(localizations|versions)\?/.exec(path) || assert.fail(path);
    if (what === 'versions') { assert.ok(path.startsWith('/v2/')); return { data: (states[id] || []).map((state, i) => ({ attributes: { version: i + 1, state } })) }; }
    return { data: [{ id: `${id}-en`, attributes: { locale: 'en-US', name: id, beforeEarnedDescription: had[id][1], afterEarnedDescription: had[id][1] } }] };
  };
  return { apple, writes };
}
const PREPARED = { one: ['PREPARE_FOR_SUBMISSION'], two: ['LIVE', 'PREPARE_FOR_SUBMISSION'] };

test('exactly what differs is changed, points that go down first', async () => {
  const { apple, writes } = connect(PREPARED), changes = await differences(apple, 'app', RESOURCES);
  assert.equal(writes.length, 0, 'looking changes nothing');
  await write(apple, changes);
  assert.deepEqual(writes, [
    ['PATCH', '/gameCenterAchievements/two', { points: 5 }],
    ['PATCH', '/gameCenterAchievements/one', { points: 30 }],
    ['PATCH', '/gameCenterAchievementLocalizations/one-en', { beforeEarnedDescription: 'Win an online race.', afterEarnedDescription: 'Win an online race.' }],
  ]);
});

test('nothing at all is changed while one of them is with App Review, or has been', async () => {
  for (const one of [['WAITING_FOR_REVIEW'], ['IN_REVIEW'], ['READY_FOR_REVIEW'], ['REJECTED'], ['LIVE'], ['PREPARE_FOR_SUBMISSION', 'WAITING_FOR_REVIEW'], ['A_STATE_APPLE_ADDS_LATER'], []]) {
    const { apple, writes } = connect({ ...PREPARED, one }), changes = await differences(apple, 'app', RESOURCES);
    await assert.rejects(write(apple, changes), /nothing was changed.*bk\.ach\.one/, one.join());
    assert.deepEqual(writes, [], one.join());
  }
});
