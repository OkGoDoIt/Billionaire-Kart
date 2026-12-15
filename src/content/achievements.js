/* Achievements and leaderboards shared by every game service (architecture 7.1). DRAFT content, owner approval
   pending: package W6 fills the list and the time-trial floors. Until then there are none. */
export const ACHIEVEMENTS = [];
export const LEADERBOARD_CC = 150;                         // Time Trial boards: one per track at this class
export const boardId = trackId => `tt150_${trackId}`;      // value: best race time in integer milliseconds, lower is better
export const TRIAL_FLOOR_MS = {};                          // a track with no entry never submits
