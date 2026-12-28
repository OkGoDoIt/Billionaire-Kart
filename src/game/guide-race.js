/* Only the solo browser race reached through the marketing pages.
   Keep its local controls out of the shared multiplayer session. */
import { track } from '../core/tally.js';
import { handheldWord, PauseButton } from '../ui/touch.js';
import { installButton } from '../ui/install.js';
import { RaceSession } from './session.js';
import { RACERS, RACER_BY_ID } from '../content/racers.js';
import { TRACKS } from '../content/tracks.js';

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
export function quickGrid(trackId, rng, driver = rng.pick(hosts[trackId] || RACERS.map(r => r.id))) {
  return [...rng.shuffle(RACERS.map(r => r.id).filter(id => id !== driver)).slice(0, 7), driver];
}

export class GuideRace extends RaceSession {
  constructor(app, config) {
    super(app, config);
    this._poleSpoke = true;  // leave the countdown clear for the controls
    for (const guide of this.guides) guide.teachFromStart();
    // Touch drivers already have Pause with their steering and pedal.
    if (!this.touch) {
      this.quickPause = new PauseButton(app.ui, () => app.pause());
      this.quickPause.root.classList.replace('tc-watch', 'quick-pause');
    }
    const leave = this.quickMenu = document.createElement('button');
    leave.type = 'button';
    leave.className = 'quick-menu';
    const faces = ['bill', 'jensen', 'elon'].map(id => `<img src="${RACER_BY_ID[id].portrait}" alt="">`);
    leave.innerHTML = `<i>${faces.join('')}</i>
      <span>Main menu<small>${RACERS.length} racers · ${TRACKS.length} tracks</small></span>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h14L10 3m0 14 7-7" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="3.6"/></svg>`;
    // Only when focused, let the browser activate the button before the
    // game's item bindings can consume Space or Enter.
    leave.onkeydown = e => {
      if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();
    };
    if (this.quickPause) this.quickPause.root.onkeydown = leave.onkeydown;
    leave.onclick = () => {
      if (leave.disabled || this.paused || app.session !== this) return;
      leave.disabled = true;
      track('grid_menu', { track: config.trackId, ...this.tally?.snapshot() });
      app.quitToMenu();
    };
    app.ui.append(leave);
    installButton({ results: true });  // find out now whether the game is installed, so the finish never changes under a finger
  }

  applyDrivingSettings() {
    super.applyDrivingSettings();
    for (const kart of this.race.players) kart.assist.steer = this.config.guideAssist ? 1 : 0;
  }

  frame(dt) {
    super.frame(dt);
    const menu = this.quickMenu;
    if (!menu || this.paused) return;
    if (this.race.state === 'done') {
      this.quickPause?.setVisible(false);
      menu.remove();
      this.quickMenu = null;
      return;
    }
    if (this.gridMenuEnded) return;
    // Let the first countdown number land before the portraits arrive.
    // The player gets 2.5 seconds after GO even if the race was paused.
    if (this.race.time >= 2.5 && (this.quickPause || handheldWord() === 'tablet')) {
      // CSS keeps the shortcut beside Pause when the window has room, even after resizing.
      this.gridMenuEnded = true;
      const from = menu.getBoundingClientRect();
      menu.classList.replace('show', 'driving');
      // Animate from the grid position to the responsive layout, then let CSS handle rotation.
      if (getComputedStyle(menu).visibility === 'visible' && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
        const to = menu.getBoundingClientRect();
        const dx = from.x - to.x + (from.width - to.width) / 2;
        const dy = from.y - to.y + (from.height - to.height) / 2;
        this.slide = menu.animate([{ transform: `translate(${dx}px,${dy}px) scale(${from.width / to.width},${from.height / to.height})` }, { transform: 'none' }],
          { duration: 540, easing: 'cubic-bezier(.4,0,.16,1)' });
      }
    } else if (this.race.time >= 2.9) { // allow the 310 ms exit to finish on a slow frame
      menu.remove();
      this.quickMenu = null;
    } else if (this.race.time >= 2.5) {
      menu.classList.replace('show', 'out');
    } else if (this.race.countdown <= 2.72 && menu.className === 'quick-menu') {
      menu.classList.add('show');
    }
  }

  setPaused(paused) {
    super.setPaused(paused);
    if (this.slide && this.slide.playState !== 'finished') paused ? this.slide.pause() : this.slide.play();
    this.quickPause?.setVisible(!paused);
    if (this.quickMenu) this.quickMenu.hidden = paused;
  }

  dispose(keepView = false) {
    this.quickPause?.dispose();
    this.quickMenu?.remove();
    return super.dispose(keepView);
  }
}
