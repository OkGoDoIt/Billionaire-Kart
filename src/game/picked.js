/* Whose face a phone may show while it works the menus of a screen: the racer this player has in the game that is being
   set up, raced, or finished. A racer left over from the last game, or the one a picker only starts on, is nobody's yet. */
import { drivers, localSeat } from '../ui/private.js';

// The screens of a game whose racers are settled ('racers' is another player's picker by then). A screen opened over one of
// them, such as Options, changes nothing.
const SETTLED = new Set(['privateRoom', 'lineup', 'join', 'racers', 'setup', 'tracks', 'cups', 'pause', 'results', 'cupResults']);

const picks = (spec, seat) => spec.name === 'onlineRacers' ? seat === 0 : spec.name === 'racers' && (spec.params.player || 0) === seat;

/** The racer picker for this player is on the screen. */
export const picking = (app, seat) => !!app.menus.screen && picks(app.menus.screen.spec, seat);

/** The id of the racer that the player in this seat (0 to 3) has, or null. */
export function pickedRacer(app, seat) {
  const session = app.attract ? null : app.session, raced = session?.race.players[seat]?.racer.id || null;
  const { flow, menus: M } = app, room = app.online?.room, chosen = flow.racers?.[seat] || null;
  if (!M.screen) return raced || chosen;
  for (let i = M.stack.length; i >= 0; i--) {
    const spec = M.stack[i] || M.screen.spec;   // the one on top first, then what is under it
    if (picks(spec, seat)) return null;
    if (spec.name === 'title' || spec.name === 'main') return null;
    // Grand Prix asks for the cup first, and for the racer after it
    if (spec.name === 'cups' && flow.privatePlay) return null;
    if (room && !room.watching && /^(online|private)/.test(spec.name)) {
      return (room.unified ? drivers(room).filter(m => localSeat(app.online, m))[seat] : seat ? null : app.online.mine(room))?.racer || null;
    }
    if (spec.name === 'pause' && raced) return raced;
    if (SETTLED.has(spec.name)) return chosen;
  }
  return raced;
}
