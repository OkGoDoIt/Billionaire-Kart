/* Device haptics by named effect, and controller rumble routed through an app (architecture 3.6.10, 3.6.11, 6).
   Filled in by package W5; until then nothing here plays anything, and the game keeps its own browser vibration and
   controller rumble exactly as before. */

/** One per game (app.haptics): turns race and menu moments into named effects for the app. */
export class Haptics {
  constructor(app) { this.app = app; }
  /** A kart event for a local player's kart. */
  kart(p, e, kart) {}
  /** A race-wide event (countdown, finish). */
  race(e) {}
  /** A menu moment ('tap', …). */
  ui(kind) {}
}

/** Can this player feel vibration from the game (for the Vibration option)? */
export function canVibrate(input) {
  return false;
}

/** Rumble one controller through the app. Returns true if the app took it; false means use the browser's own rumble. */
export function padRumble(index, id, strong, weak, ms) {
  return false;
}
