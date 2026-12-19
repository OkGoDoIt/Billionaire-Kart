/* Only the solo browser race reached through the marketing pages.
   Keep its local controls out of the shared multiplayer session. */
import { RaceSession } from './session.js';
import { RACERS } from '../content/racers.js';

// A website race brings its own field. Put the player last, as on the race grid,
// and ask for the same faces during startup that we will actually draw.
const hosts = {
  'silicon-valley': ['larrysergey', 'zuck', 'jensen'],
  'bliss-hills': ['bill'], 'crypto-cove': ['thiel', 'trump'],
  'datacenter-dash': ['jensen', 'satya', 'ellison'], 'capitol-hill': ['trump'],
  'mars-colony': ['elon'], 'singularity-speedway': ['sam', 'demis', 'dario'],
  'international-waters': ['bezos', 'ellison'], 'wework-memorial': ['holmes'],
  'boring-tunnel': ['elon'], 'apple-park': ['cook'],
};
export function quickGrid(trackId, rng) {
  const driver = rng.pick(hosts[trackId] || RACERS.map(r => r.id));
  return [...rng.shuffle(RACERS.map(r => r.id).filter(id => id !== driver)).slice(0, 7), driver];
}

export class GuideRace extends RaceSession {
  constructor(app, config) {
    super(app, config);
    this._poleSpoke = true;  // leave the countdown clear for the controls
    for (const guide of this.guides) guide.teachFromStart();
    const leave = this.quickMenu = document.createElement('button');
    leave.type = 'button';
    leave.className = 'quick-menu';
    leave.textContent = 'Main menu';
    leave.onclick = () => {
      if (leave.disabled || this.paused || app.session !== this) return;
      leave.disabled = true;
      app.quitToMenu();
    };
    app.ui.append(leave);
  }

  applyDrivingSettings() {
    super.applyDrivingSettings();
    for (const kart of this.race.players) kart.assist.steer = this.config.guideAssist ? 1 : 0;
  }

  frame(dt) {
    super.frame(dt);
    // Use the race clock so interruptions never eat into the exit window.
    if (this.quickMenu && this.race.time >= 2.5) {
      this.quickMenu.remove();
      this.quickMenu = null;
    }
  }

  setPaused(paused) {
    super.setPaused(paused);
    if (this.quickMenu) this.quickMenu.hidden = paused;
  }

  dispose() {
    this.quickMenu?.remove();
    return super.dispose();
  }
}
