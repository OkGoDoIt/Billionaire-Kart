/* Screens for links that reach the game inside an app (src/platform/links.js; architecture 4.7 and 5.6):
   - bringProgress, "Bring in your progress?": progress from a browser arrives by a #moved= link. Nothing is written
     until the player chooses Bring it in, which merges it into this game's save (the better of every record); Not now
     (or Back) leaves everything as it was.
   - linkUnreachable: a room or challenge link opened on the copy of the game that has no race server.
   Built from the menus' own pieces. Registered only inside an app; a browser takes #moved= in src/moved.js as always. */
import { t as translate } from '../i18n/index.js';
import { h } from './menus.js';
import { importMoved } from '../platform/store.js';
import P from '../platform/platform.js';
import { TRACKS } from '../content/tracks.js';
import { RACERS } from '../content/racers.js';

/** The ids a #moved= link may name (as src/platform/links.js has them): listed tracks and racers. */
const KNOWN = { tracks: TRACKS.map(t => t.id), racers: RACERS.map(r => r.id) };

const plural = (count, one, many) => translate(count === 1 ? one : many, { count });

/** Register the bringProgress and linkUnreachable screens with the menus. */
export function installBring(menus, app) {
  if (!P.native) return;
  menus.s_bringProgress = ({ packed, records = 0, trophies = 0, races = 0 }) => {
    const bring = () => {
      importMoved(app.save, packed, KNOWN);
      app.services?.saveCheck();   // what the brought-in progress has earned
      // the screen it opened over, drawn again with the progress in it (as Back does, but without Back's sound: the
      // press already sounded as every button's does)
      const prev = menus.stack.pop();
      if (prev) menus._mount(prev); else menus.close();
    };
    // the game's own question card (the flick card's layout: a heading, one line, a yes and a not now)
    const el = h('div', {}, h('div', { class: 'panel narrow' },
      h('h1', {}, 'Bring in your progress?'),
      h('p', { class: 'turn-sub' }, translate('{records}, {trophies}, and {races} from your browser.', {
        records: plural(records, '{count} record', '{count} records'), trophies: plural(trophies, '{count} trophy', '{count} trophies'),
        races: plural(races, '{count} race', '{count} races'),
      })),
      menus.btn('Bring it in', bring, { def: true, cls: 'go' }),
      menus.btn('Not now', () => menus.back(), { back: true })));
    return { el };
  };
  menus.s_linkUnreachable = () => {
    const el = h('div', {}, h('div', { class: 'panel narrow' },
      h('h1', {}, 'Can’t reach the online server'),
      h('p', { class: 'turn-sub' }, 'Check your connection and try again.'),
      menus.btn('Back', () => menus.back(), { def: true, back: true })));
    return { el };
  };
}
