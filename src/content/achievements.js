/* Achievements and leaderboards shared by every game service (architecture 7.1). Roger approved the names.
   How soon an ordinary player gets each (architecture 7.4, measured 22 December 2026): two to four on the first day, for
   things worth a small cheer, most within weeks, and a few that only a very good or very dedicated player gets. Whoever
   has one keeps it when its rule changes: a recorded unlock is never checked again (Services._record).
   id: stable forever (each app derives its platform ids from it: Game Center bk.ach.<id>, Steam ACH_<ID>).
   points: Game Center points (total 1000, all that is allowed, each at most 100).
   src: 'save' (checked from the save at boot and after each race and cup), 'race' (one race's events, for a player on
   this screen), 'online' (an online race's results).
   progress: the app is also told how far along the player is (achievement.progress), for the counting ones.
   Only an app checks, records, or reports any of this; a browser player's game is unchanged. */
export const ACHIEVEMENTS = [
  { id: 'first_race', src: 'save', points: 5, name: 'Pre-Seed', line: 'Finish your first race. Most startups never get this far.' },
  { id: 'first_win', src: 'save', points: 5, name: 'Product-Market Fit', line: 'Win a race. Say it was the plan all along.' },
  { id: 'wins_25', src: 'save', points: 40, progress: true, name: 'Serial Founder', line: 'Win 25 races. Exit, repeat.' },
  { id: 'races_100', src: 'save', points: 40, progress: true, name: 'Burn Rate', line: 'Finish 100 races. Somebody else is paying for the tires.' },
  { id: 'coins_1000', src: 'save', points: 30, progress: true, name: 'Liquidity Event', line: 'Bank 1,000 coins across all your races.' },
  { id: 'takeovers_100', src: 'save', points: 30, progress: true, name: 'Hostile Takeover', line: 'Land 100 hits on rivals. Call each one a merger.' },
  { id: 'lawsuits_100', src: 'save', points: 15, progress: true, name: 'Lawyered Up', line: 'Weather 100 hits. Your legal team bills by the hour.' },
  { id: 'cup_seed', src: 'save', points: 20, name: 'Seed Round Closed', line: 'Win the Seed Round Cup.' },
  { id: 'cup_unicorn', src: 'save', points: 40, name: 'Valued at a Billion', line: 'Win the Unicorn Cup at 100cc or faster. Nobody can explain why.' },
  { id: 'cup_offshore', src: 'save', points: 50, name: 'Offshore Account', line: 'Win the Offshore Cup at 150cc or faster. Your accountant would rather not discuss it.' },
  { id: 'three_stars', src: 'save', points: 50, name: 'Flawless Quarter', line: 'Win every race of a cup at 150cc or faster.' },
  { id: 'cups_200', src: 'save', points: 90, progress: true, name: 'Too Rich to Be Told No', line: 'Win every cup at 200cc.' },
  { id: 'trial_every_track', src: 'save', points: 50, progress: true, name: 'Ghost Writer', line: 'Set a Time Trial time on every track.' },
  { id: 'beat_ghost', src: 'save', points: 30, name: 'Previous Record Holder: You', line: 'Beat your own Time Trial ghost on five tracks.' },
  { id: 'rocket_start', src: 'race', points: 20, name: 'Liftoff', line: 'Nail a perfect rocket start and win the race.' },
  { id: 'stalled', src: 'race', points: 5, name: 'Failure to Launch', line: 'Rev too early and stall on the grid.' },
  { id: 'purple_sparks', src: 'race', points: 25, name: 'Hockey Stick', line: 'Turn your drift sparks purple three times in one race.' },
  { id: 'clean_audit', src: 'race', points: 40, name: 'Clean Audit', line: 'Win a race without taking a single hit.' },
  { id: 'monopoly', src: 'race', points: 40, name: 'Monopoly', line: 'Lead at the end of every lap and win.' },
  { id: 'case_dismissed', src: 'race', points: 20, name: 'Case Dismissed', line: 'Beat an Antitrust Suit with a funding boost.' },
  { id: 'perfectly_legal', src: 'race', points: 10, name: 'Perfectly Legal', line: 'Steal a rival’s item with Insider Trading.' },
  { id: 'too_big_to_fail', src: 'race', points: 30, name: 'Too Big to Fail', line: 'Flatten three rivals with one Government Bailout.' },
  { id: 'spin_doctor', src: 'race', points: 30, name: 'Spin Doctor', line: 'Spin three rivals with one PR Blitz.' },
  { id: 'hypergrowth', src: 'race', points: 40, name: 'Hypergrowth', line: 'Make twenty overtakes in one race and win it.' },
  { id: 'cloud_native', src: 'race', points: 30, name: 'Cloud Native', line: 'Spend thirty seconds in the air in one race.' },
  { id: 'strategic_review', src: 'race', points: 10, name: 'Strategic Review', line: 'Get fished out three times in one race.' },
  { id: 'long_term_thinking', src: 'race', points: 5, name: 'Long-Term Thinking', line: 'Finish dead last. Call it a long-term bet.' },
  { id: 'challenge_beaten', src: 'race', points: 30, name: 'Called Their Bluff', line: 'Beat a friend’s challenge.' },
  { id: 'board_meeting', src: 'race', points: 10, name: 'Board Meeting', line: 'Finish a split-screen race with friends.' },
  { id: 'going_public', src: 'online', points: 30, name: 'Going Public', line: 'Win an online race.' },
  { id: 'unicorn_status', src: 'online', points: 80, name: 'Unicorn Status', line: 'Reach a billion-dollar valuation online.' },
  { id: 'diversified', src: 'save', points: 50, progress: true, name: 'Diversified Portfolio', line: 'Finish a race with every racer.' },
];
export const ACHIEVEMENT_BY_ID = Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, a]));

export const LEADERBOARD_CC = 150;                         // Time Trial boards: one per track at this class
export const boardId = trackId => `tt150_${trackId}`;      // value: best race time in integer milliseconds, lower is better
/* The fastest time a board accepts, per track, in milliseconds: 0.7 of the game's own autopilot's 150cc Time Trial
   (the fastest of its runs with each of the 16 racers), rounded down to the second. Measured with
   `node tools/sim.mjs --trial` (15 December 2026: autopilot runs from 97.9 s to 138.7 s). A time under it is not
   submitted; a track with no entry never submits. Measure again when a track's layout or the karts' speed changes. */
export const TRIAL_FLOOR_MS = {
  'silicon-valley': 84000, 'bliss-hills': 76000, 'crypto-cove': 77000, 'datacenter-dash': 97000, 'capitol-hill': 77000,
  'burning-circuit': 77000, 'mars-colony': 93000, 'singularity-speedway': 85000, 'davos': 89000,
  'international-waters': 77000, 'wework-memorial': 87000, 'boring-tunnel': 69000, 'apple-park': 68000,
};
