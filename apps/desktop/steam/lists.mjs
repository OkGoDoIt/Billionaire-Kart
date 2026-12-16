#!/usr/bin/env node
/* What to type into Steamworks, from the game's own lists: node apps/desktop/steam/lists.mjs
   The names the app uses are made the same way in steam.js, and the tests compare them. */
import { ACHIEVEMENTS, boardId } from '../../../src/content/achievements.js';
import { TRACKS } from '../../../src/content/tracks.js';
import steam from '../steam.js';

export const achievements = ACHIEVEMENTS.map(a => ({ api: steam.achievement(a.id), name: a.name, line: a.line }));
export const boards = TRACKS.map(t => ({ api: steam.board(boardId(t.id)), name: t.name }));

if (process.argv[1]?.endsWith('lists.mjs')) {
  console.log(`Achievements (${achievements.length}): API name, display name, description`);
  for (const a of achievements) console.log([a.api, a.name, a.line].join('\t'));
  console.log(`\nLeaderboards (${boards.length}): name, community name. Sort method Ascending, display type Milliseconds, writes not trusted, reads open`);
  for (const b of boards) console.log([b.api, `Time Trial: ${b.name}`].join('\t'));
}
