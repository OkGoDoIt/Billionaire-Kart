/* The online room, for the app around the game: what it is told of it (room.state), the app's own ways to invite
   (invite.open), and the name it suggests for the player. The messages are in docs/native/amendments-rooms.md.
   Loaded with online play (src/ui/online.js). In a browser there is nobody to tell, no such button, and no suggestion. */
import { shell, has, notify, request, on } from './bridge.js';
import P from './platform.js';
import { roomPreview } from '../core/links.js';
import { privateRoomName } from '../game/local-names.js';
import { t } from '../i18n/index.js';

/* ---------- what the app is told ---------- */
const PHASE = { lobby: 'lobby', track: 'track', race: 'racing', results: 'results' };
let told = null, code = null, seen = new Set(), joined = null;

/** What an app hears of the room: { code, url, public, host, members, capacity, displayOnly?, phase, title, joined, holdMs }, or null. */
function roomState(online, room, url) {
  const drivers = room.members.filter(m => !m.displayOnly);
  if (room.code !== code) { code = room.code; joined = null; seen = new Set(drivers.map(m => m.id)); }
  for (const m of drivers) if (!seen.has(m.id)) { seen.add(m.id); if (m.id !== online.you) joined = m.id; }
  for (const id of seen) if (!drivers.some(m => m.id === id)) seen.delete(id);   // someone who comes back later has come in again
  return {
    code, url: roomPreview(url), public: !!room.public, host: room.host === online.you, members: drivers.length, capacity: room.capacity || 8,
    ...(room.members.some(m => m.id === online.you && m.displayOnly) && { displayOnly: true }),
    phase: PHASE[room.phase] || 'lobby', title: roomTitle(online, room), joined: joined && online.nameOf(joined, room), holdMs: room.holdMs || 120000,
  };
}
/** A room's name is friendly context, independent of who controls a race. */
export function roomTitle(online, room) {
  if (room.public) return t('Public race');
  return (room.unified && privateRoomName(online, room)) || t('Room {code}', { code: room.code });
}
const onChange = new Set();
/** Run fn at every change of the room, and when the player leaves it. */
export function onRoom(fn) { onChange.add(fn); return () => onChange.delete(fn); }
/** The room changed, or the player left it (room: null). The app hears only what is new. */
export function tellRoom(online, room, url) {
  for (const fn of [...onChange]) fn();
  if (!has('rooms')) return;
  const state = room ? roomState(online, room, url) : null, text = JSON.stringify(state);
  if (!room) code = null;
  if (text === told) return;
  told = text; notify('room.state', { room: state });
}

/* ---------- the app's own ways to invite ---------- */
const clean = list => (Array.isArray(list) ? list : []).filter(i => i && typeof i.kind === 'string' && typeof i.label === 'string' && i.label).slice(0, 4).map(({ kind, label }) => ({ kind, label }));
let ways = has('invite') ? clean(shell?.invites) : [];
const onWays = new Set();
if (has('invite')) on('invites.changed', d => { ways = clean(d.invites); for (const fn of [...onWays]) fn(); });
/** Translate the labels when drawing, including offers received before the language loaded.
    Keep provider kinds unchanged for the native bridge. */
export const invites = () => ways.map(({ kind, label }) => ({ kind, label: t(label) }));
/** Run fn when the list changes. Returns what stops it. */
export function onInvites(fn) { onWays.add(fn); return () => onWays.delete(fn); }
/** Open one, at the button that was pressed. 'sent', 'cancelled', 'menu' (the system's own screen was shown, and nobody can know
    what was done there), or 'failed'. */
export async function openInvite(kind, button) {
  const r = button.getBoundingClientRect();
  const answer = await request('invite.open', { kind, anchor: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } });
  return answer.ok ? (['sent', 'menu'].includes(answer.value.result) ? answer.value.result : 'cancelled') : answer.error.code === 'cancelled' ? 'cancelled' : 'failed';
}

/* ---------- the name it suggests ---------- */
const tidy = v => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16).trim() : '');
let suggested = has('suggestedName') ? tidy(shell?.suggestedName) : '';
const onName = new Set();
if (has('suggestedName')) on('identity.changed', d => { const name = tidy(d.suggestedName); if (name === suggested) return; suggested = name; for (const fn of [...onName]) fn(); });
/** The player's name in a friends' room: what they typed, or the app's suggestion until they have typed or cleared one.
    '' is the preset name. */
export function roomNameOf(save) {
  if (P.communicationRestricted) return '';
  const typed = save.roomName;
  if (typed || save.nameTouched) return typed;
  // Old Android builds used the device name. A service can suggest an alias before its first status arrives.
  // Only an explicit choice may use those names in a room or on a paired controller.
  if (P.platform === 'android' || P.store === 'steam' || has('services')) return '';
  return suggested;
}
/** Run fn when the app suggests another name. Returns what stops it. */
export function onSuggestedName(fn) { onName.add(fn); return () => onName.delete(fn); }
