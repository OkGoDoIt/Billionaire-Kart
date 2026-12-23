import assert from 'node:assert/strict';
import test from 'node:test';
import { achievements, write } from './achievement-texts.mjs';

const RESOURCES = {
  achievements: [{ vendorIdentifier: 'bk.ach.one', points: 30 }, { vendorIdentifier: 'bk.ach.two', points: 5 }, { vendorIdentifier: 'bk.ach.same', points: 10 }],
  achievementLocalizations: Object.fromEntries([['one', 'Win an online race.'], ['two', 'Win two races.'], ['same', 'Finish.']].map(([id, line]) => [`bk.ach.${id}`, [{ locale: 'en-US', name: id, beforeEarnedDescription: line, afterEarnedDescription: line }]])),
};
/** App Store Connect with three achievements. `states`: the versions of each, oldest first. `copies`: whether a new version
    starts with the words of the one before, which Apple does not document. */
function connect(states = {}, { copies = true } = {}) {
  const writes = [], had = { one: 'Finish an online race.', two: 'Win a race.', same: 'Finish.' };
  const db = Object.fromEntries(Object.keys(had).map(id => [id, (states[id] || ['LIVE']).map((state, i) => ({ id: `${id}-${i + 1}`, state, line: had[id] }))]));
  const apple = async (method, path, data) => {
    if (method !== 'GET') {
      writes.push([method, path, data.attributes || data.relationships.achievement.data.id]);
      if (method === 'POST') { const id = data.relationships.achievement.data.id; db[id].push({ id: `${id}-${db[id].length + 1}`, state: 'PREPARE_FOR_SUBMISSION', line: copies ? had[id] : null }); }
      else { const v = Object.values(db).flat().find(v => path.endsWith(`/text-${v.id}`)); assert.notEqual(v.state, 'LIVE'); v.line = data.attributes.beforeEarnedDescription; }
      return null;
    }
    if (path === '/apps/app/gameCenterDetail') return { data: { id: 'detail' } };
    if (path.startsWith('/gameCenterDetails/detail/gameCenterAchievements')) return { data: Object.keys(had).map(id => ({ id, attributes: { vendorIdentifier: `bk.ach.${id}`, points: 20, archived: false } })) };
    const [, id] = /^\/v2\/gameCenterAchievements\/(\w+)\/versions\?/.exec(path) || assert.fail(path);
    return { data: db[id].map((v, i) => ({ id: v.id, attributes: { version: i + 1, state: v.state }, relationships: { localizations: { data: v.line ? [{ id: `text-${v.id}` }] : [] } } })),
      included: db[id].filter(v => v.line).map(v => ({ id: `text-${v.id}`, attributes: { locale: 'en-US', name: id, beforeEarnedDescription: v.line, afterEarnedDescription: v.line } })) };
  };
  return { apple, writes, run: async () => write(apple, await achievements(apple, 'app', RESOURCES)) };
}
const words = line => ({ beforeEarnedDescription: line, afterEarnedDescription: line });

test('exactly what differs gets a new version with the words of the game, once', async () => {
  const c = connect({ two: ['LIVE', 'PREPARE_FOR_SUBMISSION'] });
  await achievements(c.apple, 'app', RESOURCES);
  assert.equal(c.writes.length, 0, 'looking changes nothing');
  assert.deepEqual(await c.run(), ['one-2', 'two-2']);
  const all = [
    ['POST', '/v2/gameCenterAchievementVersions', 'one'],
    ['PATCH', '/v2/gameCenterAchievementLocalizations/text-one-2', words('Win an online race.')],
    ['PATCH', '/v2/gameCenterAchievementLocalizations/text-two-2', words('Win two races.')],
  ];
  assert.deepEqual(c.writes, all);
  assert.deepEqual(await c.run(), ['one-2', 'two-2'], 'they are still to be sent');
  assert.deepEqual(c.writes, all);
});

test('what App Review has stays as it is, and a state that nobody knows stops everything', async () => {
  const c = connect(Object.fromEntries(['one', 'two', 'same'].map(id => [id, ['WAITING_FOR_REVIEW']])));   // 22 December 2026
  assert.deepEqual(await c.run(), []); assert.deepEqual(c.writes, []);
  for (const one of [['REJECTED'], ['LIVE', 'REJECTED'], ['A_STATE_APPLE_ADDS_LATER'], [undefined]]) {
    const odd = connect({ one });
    await assert.rejects(odd.run(), /nothing was changed.*bk\.ach\.one/, one.join());
    assert.deepEqual(odd.writes, [], one.join());
  }
  // a new version that Apple leaves empty would need its picture and its words by hand
  await assert.rejects(connect({}, { copies: false }).run(), /has no en-US text/);
});
