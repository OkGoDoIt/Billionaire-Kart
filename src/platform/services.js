/* Game services (Game Center now; Steam and Play Games later; architecture 3.6.12 and 7). Filled in by package W6;
   until then every call does nothing, so the game is unchanged with or without an app. */
import { CHECKS } from './achievements.js';
import { ACHIEVEMENTS, LEADERBOARD_CC, boardId, TRIAL_FLOOR_MS } from '../content/achievements.js';

/** One per game (app.services). */
export class Services {
  constructor(app) { this.app = app; }
  /** A local race finished (offline). */
  raceDone(...args) {}
  /** A cup finished (offline). */
  cupDone(...args) {}
  /** An online race finished. */
  onlineDone(...args) {}
  /** At boot: report what the save has already earned. */
  bootCheck(save) {}
}
