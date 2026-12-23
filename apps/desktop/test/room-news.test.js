'use strict';
/* What calls a player back who is looking at another window (room-news.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { RoomNews } = require('../room-news.js');

const room = (phase, members, more) => ({ code: 'BCDF', public: false, members, phase, title: 'Sam’s room', joined: null, ...more });
function play(steps) {
  const told = []; let away = false;
  const n = new RoomNews({ away: () => away, tell: t => told.push([t.kind, t.count, t.who].join(' ').trim()) });
  for (const s of steps) if (s === 'away') away = true; else if (s === 'back') { away = false; n.clear(); } else n.room(s);
  return told;
}

test('a friend who comes in while the player is away is news, with how many are there; coming back clears it', () => {
  assert.deepEqual(play([room('lobby', 1), room('lobby', 2, { joined: 'Ann' })]), [], 'nothing while the player looks');
  assert.deepEqual(play([room('lobby', 1), 'away', room('lobby', 1), room('lobby', 2, { joined: 'Ann' }), room('lobby', 3, { joined: 'Bo' }), room('lobby', 2, { joined: 'Bo' }), 'back', room('lobby', 3, { joined: 'Cy' })]),
    ['joined 1 Ann', 'joined 2 Bo', 'joined 1', 'clear 0']);
  assert.deepEqual(play([room('lobby', 2), 'away', room('lobby', 1)]), [], 'somebody leaving is no news');
  assert.deepEqual(play([room('lobby', 1), 'away', room('lobby', 2, { joined: 'Ann' }), room('lobby', 1, { joined: 'Ann' })]), ['joined 1 Ann', 'clear 0']);
});

test('the first driver calls an empty display back, and taking a seat locally adds no friend', () => {
  assert.deepEqual(play([room('lobby', 0, { displayOnly: true }), 'away', room('lobby', 1, { displayOnly: true, joined: 'Ann' }),
    room('lobby', 2), room('lobby', 1)]), ['joined 1 Ann', 'clear 0']);
});

test('the race that starts without the player calls once, and stops calling when it is over or the room is gone', () => {
  assert.deepEqual(play(['away', room('lobby', 2), room('track', 2), room('racing', 2), room('results', 2), room('track', 2), null]), ['starting 1', 'clear 0', 'starting 1', 'clear 0']);
  assert.deepEqual(play([room('track', 2), 'away', room('racing', 2)]), ['starting 1'], 'left while the track was picked');
  assert.deepEqual(play([room('racing', 2), 'away', room('racing', 3, { joined: 'Ann' })]), [], 'already racing');
  assert.deepEqual(play(['away', room('lobby', 2), room('lobby', 3, { joined: 'Ann' }), room('racing', 3)]), ['joined 2 Ann', 'starting 2']);
  assert.deepEqual(play(['away', room('lobby', 1), room('track', 1)]), [], 'nobody else is there: the player started it');
});

test('strangers in a public room are no news, its race is; another room starts over; junk does nothing', () => {
  const pub = (phase, n) => room(phase, n, { public: true, joined: 'Someone' });
  assert.deepEqual(play(['away', pub('lobby', 1), pub('lobby', 5), pub('racing', 5)]), ['starting 0']);
  assert.deepEqual(play(['away', room('lobby', 1), room('racing', 4, { code: 'GHJK' })]), []);
  const told = []; const n = new RoomNews({ away: () => true, tell: t => told.push(t.who) });
  for (const m of [1, 2, 3, 2]) n.room(room('lobby', m, { joined: m > 2 ? 'Bo' : null }));
  assert.deepEqual(told, ['', 'Bo', null], 'a friend without a name is still one; a smaller number is nobody');
  assert.deepEqual(play(['away', undefined, 7, {}, { code: 3 }]), []);
});
