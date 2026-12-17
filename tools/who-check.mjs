#!/usr/bin/env node
/* Who is who in a race: what the tags, bubbles, feed, and boards call each kart's driver (src/game/who.js), for every
   kind of race. Plain data, no browser. That the longest names fit is text-check's job (--screens).
   Usage: node tools/who-check.mjs */
import { whoIs, PLAYER_COLORS } from '../src/game/who.js';
import { nameHtml } from '../src/ui/symbols.js';

let fails = 0;
const RACERS = ['Elon', 'Sam', 'Zuck', 'Bezos'].map((name, i) => ({ name, color: 0x101010 * (i + 1) }));
/** The field as "symbol first / second" for each kart. local: the devices on this screen, on the first karts. */
const field = (local, names = null, open = false, shared = false) => {
  const players = local.map(device => ({ device })), karts = RACERS.map((racer, slot) => ({ racer, slot, isPlayer: slot < local.length, playerIndex: slot < local.length ? slot : -1 }));
  return karts.map(k => whoIs(k, { karts, players, names, open, shared }));
};
const says = list => list.map(w => `${w.symbol || '-'} ${w.first}${w.second ? ' / ' + w.second : ''}`).join(', ');
const is = (what, list, want) => { const got = says(list), ok = got === want; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${ok ? '' : `\n        got  ${got}\n        want ${want}`}`); };
const ok = (cond, what) => { if (!cond) fails++; console.log(`${cond ? 'ok  ' : 'FAIL'}  ${what}`); };
const people = (...list) => new Map(list.map(([slot, name, away = false]) => [slot, { name, away, color: '#a66bff' }]));

is('alone against computer drivers: nobody wears a symbol', field(['any']), '- You / Elon, - Sam, - Zuck, - Bezos');
is('a shared screen: each player wears what they hold', field(['pad0', 'kb1', 'phone2']), 'pad P1 / Elon, kb P2 / Sam, phone P3 / Zuck, - Bezos');
is('a shared touch screen uses the phone symbol', field(['touch', 'pad0']), 'phone P1 / Elon, pad P2 / Sam, - Zuck, - Bezos');
ok(field(['pad0', 'kb1']).slice(0, 2).every((w, i) => w.color === PLAYER_COLORS[i]), 'and their color from the Join screen');
is('friends and computer drivers: one symbol each, the friend\'s name first', field(['any'], people([0, 'Pilot'], [1, 'Ana'], [2, 'Bo'])), '- You / Elon, person Ana / Sam, person Bo / Zuck, robot Bezos');
is('sharing a friends’ race: the host has a name in the other panes', field(['any'], people([0, 'Pilot'], [1, 'Nova']), false, true), 'person Pilot / Elon, person Nova / Sam, robot Zuck, robot Bezos');
is('friends only: no symbols', field(['any'], people([0, 'Pilot'], [1, 'Ana'], [2, 'Bo'], [3, 'Cy'])), '- You / Elon, - Ana / Sam, - Bo / Zuck, - Cy / Bezos');
is('one of them away: that kart is the computer\'s until they are back', field(['any'], people([0, 'Pilot'], [1, 'Ana', true], [2, 'Bo'], [3, 'Cy'])), '- You / Elon, robot Ana / Sam, - Bo / Zuck, - Cy / Bezos');
is('strangers: the racer first, the preset name second', field(['any'], people([0, 'Dropout 0001'], [1, 'Thought Leader 4821']), true), '- You / Elon, person Sam / Thought Leader 4821, robot Zuck, robot Bezos');
is('a room with nobody else in it: as if alone', field(['any'], people([0, 'Pilot'])), '- You / Elon, - Sam, - Zuck, - Bezos');
is('watching a race: every person, every computer driver', field([], people([1, 'Ana'])), 'robot Elon, person Ana / Sam, robot Zuck, robot Bezos');
is('a friend named like their racer is named once', field(['any'], people([0, 'Pilot'], [1, 'SAM'])), '- You / Elon, person SAM, robot Zuck, robot Bezos');
for (const name of ['W'.repeat(16), '雪のきつね🦊', 'الصقر', '<b> & "Nova"']) {
  const room = people([0, 'Pilot'], [1, name]);
  const friend = () => field(['any'], room)[1];
  ok(friend().first === name && friend().second === 'Sam', 'a typed name survives intact: ' + name);
  room.get(1).away = true;
  ok(friend().symbol === 'robot' && friend().first === name, 'autopilot keeps the name');
  Object.assign(room.get(1), { away: false, name: 'Rocket' });
  ok(friend().symbol === 'person' && friend().first === 'Rocket', 'the returning driver can rename the kart');
}
const escaped = nameHtml({ first: '<b> & "Nova"', second: '<star>' }, true);
ok(escaped.includes('&lt;b&gt; &amp; &quot;Nova&quot;') && escaped.includes('&lt;star&gt;'), 'typed text stays text on the feed and board');
console.log(fails ? `who-check: ${fails} FAILED` : 'who-check: ok');
process.exit(fails ? 1 : 0);
