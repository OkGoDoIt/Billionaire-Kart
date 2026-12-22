/* The way to a game service's Time Trial boards (Game Center, or another app's): a track's board and a challenge to friends
   after a Time Trial, and a button for each track in Records. Only in an app whose player is signed in; nowhere else is
   there anything here. The screens behind the buttons are the system's. */
import { h } from './menus.js';
import { t } from '../i18n/index.js';

/** After a Time Trial: the track's board and, where friends can be challenged, the challenge. Null at a class without boards. */
export function trialBoards(M, track, cc) {
  const S = M.app.services, board = S?.boardOf(track.id, cc);
  return board ? h('div', { class: 'trial-boards' }, M.btn('Leaderboard', () => S.show('leaderboard', board), { cls: 'small' }),
    S.canChallenge(board) && M.btn('Challenge friends', () => S.challenge(board), { cls: 'small' })) : null;
}

/** Records, the Time Trial table: one more cell for a track, and one for the heading (no track). The whole row opens the
    track's board. Null where there are no boards. */
export function recordsBoard(M, track) {
  const S = M.app.services;
  if (!track) return S?.boardOf('silicon-valley') ? h('th', { scope: 'col', class: 'rec-board' }, h('span', {}, 'Leaderboard')) : null;
  const board = S?.boardOf(track.id);
  return board ? h('td', { class: 'rec-board' }, h('button', { class: 'rec-btn', 'data-f': true, 'aria-label': t('{track} leaderboard', { track: t(track.name) }), onclick: () => S.show('leaderboard', board) },
    h('img', { src: 'assets/ui/trophy-gold.webp', alt: '' }))) : null;
}
