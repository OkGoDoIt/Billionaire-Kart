#!/usr/bin/env node
/* What to type into Steamworks, from the game's own lists: node apps/desktop/steam/lists.mjs [original|store]
   The names the app uses are made the same way in steam.js, and the tests compare them. */
import { readFileSync } from 'node:fs';
import { ACHIEVEMENTS, boardId } from '../../../src/content/achievements.js';
import { TRACKS } from '../../../src/content/tracks.js';
import steam from '../steam.js';

export const achievements = ACHIEVEMENTS.map(a => ({ api: steam.achievement(a.id), name: a.name, line: a.line }));
export const boards = TRACKS.map(t => ({ api: steam.board(boardId(t.id)), name: t.name }));

// Use the same changes as the edition builder and Game Center, even before the game is packaged.
// Only the names players see vary. Both editions submit to the same boards.
export function boardsFor(edition) {
  if (edition === 'original') return boards;
  if (edition !== 'store') throw new Error('Expected original or store for the Steam edition');
  const { swaps } = JSON.parse(readFileSync(new URL('../../../editions/store/edition.json', import.meta.url), 'utf8'));
  const tracks = swaps?.['src/content/tracks.js'];
  if (!Array.isArray(tracks) || !tracks.length) throw new Error('Missing store track names in editions/store/edition.json');
  if (swaps['src/content/achievements.js']) throw new Error('Store achievement text changed. Update the Steam list before uploading.');
  const renamed = new Map();
  for (const pair of tracks) {
    const [from, to] = pair.map(text => /^name: '(.+)'$/.exec(text)?.[1]);
    if (!to || !boards.some(b => b.name === from)) throw new Error('Check the track names in editions/store/edition.json');
    renamed.set(from, to);
  }
  return boards.map(b => ({ ...b, name: renamed.get(b.name) ?? b.name }));
}

if (process.argv[1]?.endsWith('lists.mjs')) {
  const names = boardsFor(process.argv[2] || process.env.BK_EDITION || 'original');
  console.log(`Achievements (${achievements.length}): API name, display name, description`);
  for (const a of achievements) console.log([a.api, a.name, a.line].join('\t'));
  console.log(`\nLeaderboards (${boards.length}): name, community name. Sort method Ascending, display type Milliseconds, writes not trusted, reads open`);
  for (const b of names) console.log([b.api, `Time Trial: ${b.name}`].join('\t'));
}
