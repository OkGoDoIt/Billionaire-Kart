/* The roster: what decides a race (stats, specials, how each one drives as a rival) and how each one looks. Stats run 1-5.
   What they are called and what they say is in racer-words.js, which is not part of the race version. */
import { WORDS } from './racer-words.js';
export { RIVAL_PASS, HIT_REPLY } from './racer-words.js';

const R = (id, stats, colors, look, extra = {}) => {
  const { name, title, quote, bio, barks } = WORDS[id];
  return {
    id, name, title,
    stats: { speed: stats[0], accel: stats[1], handling: stats[2], weight: stats[3] },
    color: colors[0], color2: colors[1], look, quote, bio, barks, portrait: `assets/portraits/${extra.portrait || id}.webp`, ...extra,
  };
};

export const RACERS = [
  R('elon', [5, 2, 2, 4], [0xd8322a, 0x1c1d22],
    { skin: 0xf0c6a0, hair: 'short', hairColor: 0x3a2a20, outfit: 'jacket', top: 0x1b1c20, accent: 0xd8322a, kart: 'wedge', kit: 'puffer', prop: 'flamethrower' }),
  R('sam', [3, 5, 4, 2], [0x10a37f, 0xf2efe6],
    { skin: 0xf2cba8, hair: 'tousled', hairColor: 0x5a4030, outfit: 'sweater', top: 0x6f8f7a, accent: 0x10a37f, kart: 'pod', kit: 'henley', prop: 'moneybag' }),
  R('zuck', [3, 4, 5, 2], [0x1877f2, 0x9aa7b8],
    { skin: 0xf4d0b0, hair: 'curly', hairColor: 0x6b4a2e, outfit: 'tee', top: 0x8f959e, accent: 0x1877f2, chain: true, kart: 'standard', kit: 'tee', ride: 'headset' }),
  R('bezos', [5, 2, 2, 5], [0xff9900, 0x232f3e],
    { skin: 0xe9b890, hair: 'bald', hairColor: 0x555555, outfit: 'shirt', top: 0x3a66a8, accent: 0xff9900, hat: 'cowboy', glasses: 'shades', kart: 'rocket', kit: 'vest' }),
  R('jensen', [4, 4, 3, 3], [0x76b900, 0x15161a],
    { skin: 0xe6ba8c, hair: 'swept', hairColor: 0x2a2a2e, outfit: 'jacket', top: 0x141418, accent: 0x76b900, kart: 'gpu', kit: 'leather', hairStreak: 0xb8bcc4, hairGloss: 1 }),
  R('satya', [3, 3, 4, 3], [0x00a4ef, 0x2b3a4a],
    { skin: 0xc48a5c, hair: 'baldsides', hairColor: 0x3a3a3a, outfit: 'suit', top: 0x25324a, accent: 0x00a4ef, glasses: 'square', kart: 'standard', kit: 'suit', prop: 'copilot', ride: 'cloud' }),
  R('dario', [2, 4, 5, 2], [0xd97757, 0xf3ead8],
    { skin: 0xeec4a0, hair: 'curlybig', hairColor: 0x2a2220, outfit: 'shirt', top: 0x6a4a9a, accent: 0xd97757, glasses: 'round', kart: 'safety', kit: 'hivis' }),
  R('demis', [3, 4, 4, 2], [0x7b4fd0, 0x2a2140],
    { skin: 0xd6a374, hair: 'curly', hairColor: 0x2a2424, outfit: 'suit', top: 0x1f2a4a, accent: 0x7b4fd0, glasses: 'square', kart: 'standard', kit: 'suitTee', prop: 'pendant', ride: 'goban' }),
  R('trump', [5, 1, 2, 5], [0xf2b01e, 0x1c2a4a],
    { skin: 0xf0b488, hair: 'swoop', hairColor: 0xf2d27a, outfit: 'suit', top: 0x1a2748, accent: 0xd8232a, tie: 0xd8232a, kart: 'limo', kit: 'suitTie', hairGloss: 0.6 }),
  R('cook', [3, 3, 5, 3], [0xc7ccd4, 0x33383f],
    { skin: 0xeec6a4, hair: 'short', hairColor: 0xc9c9c9, outfit: 'polo', top: 0x222428, accent: 0xc7ccd4, glasses: 'round', kart: 'unibody', kit: 'polo' }),
  R('larrysergey', [4, 3, 3, 4], [0x4285f4, 0xea4335],
    { skin: 0xeec3a0, hair: 'short', hairColor: 0x8a8a8a, outfit: 'tee', top: 0x7a7f88, accent: 0x4285f4, duo: { skin: 0xd8a47a, hair: 'curly', hairColor: 0x2a2424, top: 0x1e1e22, hat: 'cap', prop: 'smartglass' }, glasses: 'round', kart: 'tandem', kit: 'tee' }),
  R('bill', [2, 4, 4, 3], [0x00adef, 0x7a6a55],
    { skin: 0xf0c8a6, hair: 'sidepart', hairColor: 0x8a7a66, outfit: 'sweater', top: 0x8a8f8a, accent: 0x00adef, glasses: 'square', kart: 'beige', kit: 'sweater' }),
  R('thiel', [4, 3, 3, 3], [0x3a3d48, 0x0f1014],
    { skin: 0xf0caa8, hair: 'sidepart', hairColor: 0x2a2624, outfit: 'suit', top: 0x15171c, accent: 0x6a7cff, kart: 'stealth', kit: 'trench', hairGloss: 0.5 }),
  R('holmes', [4, 5, 2, 1], [0xf2f2f0, 0x0a0a0a],
    { skin: 0xf4d6b4, hair: 'long', hairColor: 0x1a1614, outfit: 'turtleneck', top: 0x0c0c0e, accent: 0xb8f0ff, kart: 'lab', kit: 'turtleneck', hairGloss: 0.7 }),
  R('ellison', [5, 2, 3, 4], [0xc8222a, 0xf4f1ea],
    { skin: 0xd99668, hair: 'short', hairColor: 0x8a8a8a, outfit: 'racing', top: 0xc8222a, accent: 0xf4f1ea, hat: 'cap', beard: 0x9a9a9a, kart: 'yacht', kit: 'racing' }),
  R('murdoch', [3, 2, 4, 4], [0x7a1626, 0x24262c],
    { skin: 0xf0cdb0, hair: 'baldsides', hairColor: 0xe6e6e6, outfit: 'suit', top: 0x1a1a1e, accent: 0x7a1626, kart: 'press', kit: 'oldsuit', hairTufts: true }),
];

/* Specials: one per racer, and it applies to whoever drives them, you or a rival. The name and the text on the racer
   card are in racer-words.js. Here are the numbers the race code reads (src/race/kart.js and items.js); a number is a
   multiplier unless noted. Each is modest and most carry a cost. The slate is the one Roger
   reviewed for v1 (#51), carried onto v2's numbers (#84). */
const SPECIALS = {
  elon:        { startWindow: 2.6, startBoost: 1.17, burnoutAt: 2.9, burnoutT: 1.3 },
  sam:         { streak: 0.05, streakMax: 5 },
  zuck:        { mass: 1.3, targetR: 1.2 },
  bezos:       { orangeAt: 0.82, orangeDur: 0.89 },
  jensen:      { orangeDur: 1.26 },
  satya:       { boostDur: 1.2, mtRate: 0.9 },
  dario:       { mtRate: 1.26 },
  demis:       { bailout: 1.2 },
  trump:       { boostMul: 1.05, mtRate: 0.85 },
  cook:        { golden: 1.3 },
  larrysergey: { offroad: 0.45, mass: 0.75 },
  bill:        { absorb: 1 },
  thiel:       { seeItems: true },
  holmes:      { sputter: { every: [6, 14], chance: 0.15, t: 1.2 }, dodgeTweet: 0.3 },
  ellison:     { inkGive: 1.4, inkTake: 1.4 },
  murdoch:     { stun: 0.52, inkTake: 0.5, shrinkTake: 0.5 },
};
/* How each one drives as a rival: added to the level's skill, and to a middling 0.5 aggression. */
const RIVAL = {
  elon: { aggression: 0.3 }, sam: {}, zuck: { aggression: 0.1 }, bezos: { aggression: 0.2 }, jensen: {}, satya: { aggression: -0.1 }, dario: { aggression: -0.2 }, demis: {},
  trump: { aggression: 0.4 }, cook: { aggression: -0.2 }, larrysergey: {}, bill: { skill: 0.05, aggression: -0.1 }, thiel: { skill: 0.04, aggression: 0.1 }, holmes: { aggression: -0.1 },
  ellison: { aggression: 0.3 }, murdoch: { skill: 0.06 },
};
for (const r of RACERS) { r.special = SPECIALS[r.id] ? { ...WORDS[r.id].special, ...SPECIALS[r.id] } : null; r.ai = RIVAL[r.id] || {}; }

export const RACER_BY_ID = Object.fromEntries(RACERS.map(r => [r.id, r]));
export const STARTERS = RACERS.map(r => r.id);
