#!/usr/bin/env node
/* Writes the app's Game Center configuration from the game's own content, so the two never drift (architecture 7.1, 7.2):
     apps/apple/iOS/BillionaireKart.gamekit/gameCenterResources.json   Xcode's local Game Center configuration
     apps/apple/Shared/GameCenterIds.swift                             the ids the app may report, and their units
   Sources: ACHIEVEMENTS, TRIAL_FLOOR_MS, boardId (src/content/achievements.js) and TRACKS (src/content/tracks.js).
   Ids: achievement bk.ach.<id>, leaderboard bk.<boardId>, or a neutral name for two tracks (one classic Low to High board per track at 150cc).
   The game measures times in milliseconds; the boards keep hundredths of a second (the finest elapsed-time format
   Game Center offers), so the app divides by ten, rounding to the nearest.

   Activities (a room with friends, a Time Trial) and one challenge per board are for iOS and macOS 26 and later. Each
   board's property names the board again, which is how the app knows the track a challenge leads to. The shapes are the
   ones Xcode 27's own GameKit editor reads and writes. Their pictures: scripts/activity-art.mjs.

   node apps/apple/scripts/gamekit.mjs           write the files
   node apps/apple/scripts/gamekit.mjs --check   exit 1 if any file differs from what the content says (no writes)
   It also keeps editions/store/gameCenterResources.json: the same boards and achievements with the App Store edition's
   track names (docs/native/app-store-edition.md). Those are the names to enter in App Store Connect.
   Never edit these files by hand: change the content file or the edition's swaps, and run this again. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const APPLE = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = join(APPLE, '..', '..');
const { ACHIEVEMENTS, TRIAL_FLOOR_MS, boardId, LEADERBOARD_CC } = await import(join(REPO, 'src/content/achievements.js'));
const { TRACKS } = await import(join(REPO, 'src/content/tracks.js'));

const LOCALE = 'en-US';
const MAX_CS = 360000;   // one hour, in hundredths: the slowest time a board accepts
export const achievementId = id => `bk.ach.${id}`;
/* App Store Connect never lets an id change, and App Review reads them, so two tracks have ids without a company's name. */
const BOARD_TRACK = { 'apple-park': 'cupertino', 'wework-memorial': 'coworking' };
export const leaderboardId = track => `bk.${boardId(BOARD_TRACK[track] ?? track).replaceAll('-', '_')}`;   // App Store Connect takes letters, digits, underscores, and periods
export const challengeId = track => leaderboardId(track).replace('bk.', 'bk.challenge.');
export const ACTIVITY = { friends: 'bk.activity.friends', trial: 'bk.activity.trial' };
const challengeName = t => `Challenge ${LEADERBOARD_CC}cc: ${t.name}`;
const FALLBACK = 'https://billionaire-kart.okgodoit.com/play';   // Apple adds ?a=<activity>&c=<party code> for a device without activities
const cs = ms => Math.round(ms / 10);

function fail(msg) { console.error(`gamekit: ${msg}`); process.exit(1); }

// Game Center's own limits (App Store Connect): at most 100 points each, 1000 in all, ids at most 100 characters.
const total = ACHIEVEMENTS.reduce((n, a) => n + a.points, 0);
if (total > 1000) fail(`${total} points in all; Game Center allows 1000`);
const seen = new Set();
for (const a of ACHIEVEMENTS) {
  if (!/^[a-z0-9_]{1,60}$/.test(a.id)) fail(`achievement id "${a.id}" must be lower-case letters, digits, and _`);
  if (seen.has(a.id)) fail(`achievement id "${a.id}" twice`);
  seen.add(a.id);
  if (!Number.isInteger(a.points) || a.points < 1 || a.points > 100) fail(`${a.id}: points must be 1 to 100`);
  if (!a.name || !a.line) fail(`${a.id}: needs a name and a line`);
}
for (const t of TRACKS) {
  if (!/^[a-z0-9-]{1,60}$/.test(t.id)) fail(`track id "${t.id}"`);
  if (!Number.isFinite(TRIAL_FLOOR_MS[t.id])) fail(`track ${t.id} has no TRIAL_FLOOR_MS entry, so it never submits`);
  if (challengeName(t).length > 40) fail(`"${challengeName(t)}": App Store Connect takes 40 characters`);
}

const achievements = ACHIEVEMENTS.map(a => ({
  activityProperties: {},
  archived: false,
  points: a.points,
  referenceName: a.name,
  repeatable: false,
  showBeforeEarned: true,
  vendorIdentifier: achievementId(a.id),
}));
const achievementLocalizations = Object.fromEntries(ACHIEVEMENTS.map(a => [achievementId(a.id), [{
  afterEarnedDescription: a.line,
  beforeEarnedDescription: a.line,
  localID: `${achievementId(a.id)}-${LOCALE}`,
  locale: LOCALE,
  name: a.name,
}]]));
/** The file Xcode reads, with `tracks` naming the boards. */
const resources = tracks => {
  const leaderboards = tracks.map(t => ({
    activityProperties: { board: leaderboardId(t.id) },
    archived: false,
    defaultFormatter: 'ELAPSED_TIME_CENTISECOND',
    referenceName: `Time Trial ${LEADERBOARD_CC}cc: ${t.name}`,
    scoreRangeEnd: String(MAX_CS),
    scoreRangeStart: String(Math.floor(TRIAL_FLOOR_MS[t.id] / 10)),
    scoreSortType: 'ASC',
    submissionType: 'BEST_SCORE',
    vendorIdentifier: leaderboardId(t.id),
    visibility: 'SHOW_FOR_ALL',
  }));
  const leaderboardLocalizations = Object.fromEntries(tracks.map(t => [leaderboardId(t.id), [{
    formatterOverride: null,
    formatterSuffix: null,
    formatterSuffixSingular: null,
    localID: `${leaderboardId(t.id)}-${LOCALE}`,
    locale: LOCALE,
    // what a player sees: the board holds only this class and mode, so the name says so (wording DRAFT for the owner)
    name: `${t.name} · ${LEADERBOARD_CC}cc`,
  }]]));
  const localized = (id, name, description) => [{ description, localID: `${id}-${LOCALE}`, locale: LOCALE, name }];
  const challenges = tracks.map(t => ({
    archived: false,
    challengeType: 'LEADERBOARD',
    referenceName: challengeName(t),
    repeatable: true,
    vendorIdentifier: challengeId(t.id),
  }));
  const gameActivities = [{
    archived: false,
    maximumPlayersCount: 8,
    minimumPlayersCount: 2,
    playStyle: 'SYNCHRONOUS',
    properties: {},
    referenceName: 'Race with Friends',
    supportsPartyCode: true,
    vendorIdentifier: ACTIVITY.friends,
  }, {
    archived: false,
    properties: {},
    referenceName: 'Time Trial',
    supportsPartyCode: false,
    vendorIdentifier: ACTIVITY.trial,
  }];
  return JSON.stringify({
    meta: { version: '2024-11-15' },
    resources: {
      achievementLocalizations, achievements,
      challengeLeaderboardRelationships: Object.fromEntries(tracks.map(t => [challengeId(t.id), [{ leaderboardLocalID: leaderboardId(t.id), localID: `${challengeId(t.id)}-board` }]])),
      challengeLocalizations: Object.fromEntries(tracks.map(t => [challengeId(t.id), localized(challengeId(t.id), t.name, `The fastest Time Trial at ${LEADERBOARD_CC}cc wins.`)])),
      challenges,
      gameActivities,
      gameActivityAssociatedResources: ['Leaderboard', { [ACTIVITY.trial]: tracks.map(t => leaderboardId(t.id)) }],
      gameActivityFallbackURLs: { [ACTIVITY.friends]: FALLBACK, [ACTIVITY.trial]: FALLBACK },
      gameActivityLocalizations: {
        [ACTIVITY.friends]: localized(ACTIVITY.friends, 'Race with Friends', 'A private room for up to eight players.'),
        [ACTIVITY.trial]: localized(ACTIVITY.trial, 'Time Trial', 'You, the track, and the clock.'),
      },
      leaderboardLocalizations, leaderboards,
    },
  }, null, 2) + '\n';
};

// The edition's track names are its swaps in tracks.js. It changes no achievement today; one it did change would need the same.
const { swaps } = JSON.parse(readFileSync(join(REPO, 'editions/store/edition.json'), 'utf8'));
if (swaps['src/content/achievements.js']) fail('the store edition changes achievements.js: read its swaps here too');
const renamed = new Map((swaps['src/content/tracks.js'] || []).map(pair => pair.map(text => /^name: '(.+)'$/.exec(text)?.[1])));
const storeTracks = TRACKS.map(t => ({ ...t, name: renamed.get(t.name) ?? t.name }));

const swiftList = items => items.map(s => `        ${s},`).join('\n');
const swift = `// GENERATED by apps/apple/scripts/gamekit.mjs from src/content/achievements.js and src/content/tracks.js.
// Do not edit: change the content and run \`node apps/apple/scripts/gamekit.mjs\`.

/// What Game Center knows about (BillionaireKart.gamekit): the web ids the app may report, mapped as in
/// architecture 7.1 (achievement bk.ach.<id>, leaderboard as in boardIds).
enum GameCenterIds {
    /// Web achievement ids, in the content file's order.
    static let achievements: [String] = [
${swiftList(ACHIEVEMENTS.map(a => JSON.stringify(a.id)))}
    ]
    /// The counting achievements, the only ones achievement.progress may move.
    static let progress: Set<String> = [
${swiftList(ACHIEVEMENTS.filter(a => a.progress).map(a => JSON.stringify(a.id)))}
    ]
    /// Time Trial boards (web ids, one per track at ${LEADERBOARD_CC}cc) and the fastest time each accepts, in milliseconds.
    static let boardFloorMs: [String: Int] = [
${swiftList(TRACKS.map(t => `${JSON.stringify(boardId(t.id))}: ${TRIAL_FLOOR_MS[t.id]}`))}
    ]
    /// Each board's id in Game Center.
    static let boardIds: [String: String] = [
${swiftList(TRACKS.map(t => `${JSON.stringify(boardId(t.id))}: ${JSON.stringify(leaderboardId(t.id))}`))}
    ]
    /// The slowest time a board accepts, in milliseconds.
    static let boardMaxMs = ${MAX_CS * 10}
    /// The engine class every board is for.
    static let boardClass = ${LEADERBOARD_CC}
    /// Each board's challenge (iOS and macOS 26).
    static let challengeIds: [String: String] = [
${swiftList(TRACKS.map(t => `${JSON.stringify(boardId(t.id))}: ${JSON.stringify(challengeId(t.id))}`))}
    ]
    /// The activities: a room with friends, and a Time Trial on the track that its property "board" names.
    static let friendsActivity = ${JSON.stringify(ACTIVITY.friends)}
    static let trialActivity = ${JSON.stringify(ACTIVITY.trial)}
}
`;

const out = [
  [join(APPLE, 'iOS/BillionaireKart.gamekit/gameCenterResources.json'), resources(TRACKS)],
  [join(APPLE, 'Shared/GameCenterIds.swift'), swift],
  [join(REPO, 'editions/store/gameCenterResources.json'), resources(storeTracks)],
];
if (process.argv.includes('--check')) {
  let bad = 0;
  for (const [path, text] of out) {
    const now = await readFile(path, 'utf8').catch(() => null);
    if (now !== text) { bad++; console.error(`gamekit: ${relative(REPO, path)} is out of date; run node apps/apple/scripts/gamekit.mjs`); }
  }
  if (bad) process.exit(1);
  console.log(`gamekit: ok (${ACHIEVEMENTS.length} achievements, ${total} points, ${TRACKS.length} leaderboards)`);
} else {
  for (const [path, text] of out) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
    console.log(`gamekit: wrote ${relative(REPO, path)}`);
  }
  console.log(`gamekit: ${ACHIEVEMENTS.length} achievements, ${total} points, ${TRACKS.length} leaderboards`);
}
