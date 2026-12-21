import { t } from '../i18n/index.js';
/* Who is at the wheel of each kart, in as few words as tell it apart: the one rule behind the tags over the karts, the
   speech bubbles, the feed, the maps, and the boards. Plain data, so tools/who-check.mjs tests it without a screen.

   A symbol shows only where it tells something apart. Alone against computer drivers nobody wears one. On a shared
   screen each player wears what they hold. Online, people and computer drivers wear one each when a race has both, and
   a person whose kart is driving itself (menu open, connection lost, or gone) wears the computer driver's until they
   are back. Among friends a person is their name first and their racer second; among strangers the racer, which is what
   you see on the road, comes first and the preset name second. */

/** P1 to P4: the Join screen's colors, on the karts, the maps, and the results. */
export const PLAYER_COLORS = ['#ff4d6d', '#38b6ff', '#ffd23c', '#2ee6a6'];
const hex = n => '#' + n.toString(16).padStart(6, '0');
const held = device => (!device || device === 'any' ? null : device === 'touch' || device.startsWith('phone') ? 'phone' : device.startsWith('pad') ? 'pad' : 'kb');

/**
 * k: a kart. race: { karts, players: the players on this screen ({ device, name? }), names: online only, slot -> { name,
 * color, away } of every person, open: strangers, shared: several people watching their panes on this device }.
 * Returns { person, symbol: 'phone' | 'pad' | 'kb' | 'person' | 'robot' | null, first, second, color, away: online, their kart is driving itself }.
 */
export function whoIs(k, { karts = [], players = [], names = null, open = false, shared = false } = {}) {
  const racer = t(k.racer.name), on = names?.get(k.slot);
  const who = (person, symbol, first, second, color) => ({ person, symbol, first, second: second && second.toLowerCase() !== first.toLowerCase() ? second : '', color });
  // The host's kart is also in the guests' panes. Everyone there needs the host's name.
  if (k.isPlayer && !(on && shared)) {
    const p = players[k.playerIndex] || {}, many = players.length > 1;
    return who(true, many ? held(p.device) : null, p.name || (many ? `P${k.playerIndex + 1}` : t('You')), racer, on && !many ? on.color : PLAYER_COLORS[k.playerIndex]);
  }
  const mixed = !!names && karts.some(o => !names.has(o.slot)) && karts.some(o => names.has(o.slot) && !o.isPlayer);
  if (!on) return who(false, mixed ? 'robot' : null, racer, '', hex(k.racer.color));
  return { ...who(true, on.away ? 'robot' : mixed ? 'person' : null, open ? racer : on.name, open ? on.name : racer, on.color), away: !!on.away };
}
