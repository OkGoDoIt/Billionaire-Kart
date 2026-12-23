/* The online room, for the app around the game: what it is told of it (room.state), the app's own ways to invite
   (invite.open), and the name it suggests for the player. The messages are in docs/native/amendments-rooms.md.
   Loaded with online play (src/ui/online.js). In a browser there is nobody to tell, no such button, and no suggestion. */
import { shell, has, notify, request, on } from './bridge.js';
import P from './platform.js';
import { roomPreview } from '../core/links.js';
import { privateRoomName } from '../game/local-names.js';
import { t } from '../i18n/index.js';

/* ---------- what the app is told ---------- */
/* A room opens as soon as the Players screen does, because that screen shows its code, and it stays open while the player
   races alone. Nobody asked for that one, so there is nothing to wait for and nothing to come back to: an app hears
   holdMs: 0, and shows nothing outside the game (no Live Activity, no notification, no "Back to the Room"). That changes when
   somebody else is there, or once the player has invited someone (inviting below), until the last of the others has gone. */
const PHASE = { lobby: 'lobby', track: 'track', race: 'racing', results: 'results' };
const INVITED = 'bk-room-invited';   // the room with an invitation out, for a page that starts again in it
let told = null, code = null, seen = new Set(), joined = null, invited = false, company = false, latest = null;

/** The room this page's player has invited someone into, kept so that a page that starts again in it knows. */
const kept = {
  get() { try { return localStorage.getItem(INVITED); } catch { return null; } },
  set(room) { if (shell) try { if (room) localStorage.setItem(INVITED, room); else localStorage.removeItem(INVITED); } catch { /* no storage: only this page knows */ } },
};
/** Anybody but the people at this device. Who is away for a while still has a seat, so they are in the room. */
const othersIn = (online, room) => room.watchers > 0 || room.members.some(m => m.id !== online.you && !(m.local && m.device === online.you));
/** Follow who comes and goes, whether or not an app hears of it. */
function follow(online, room) {
  if (!room) { if (code) kept.set(null); code = null; invited = company = false; return; }
  const drivers = room.members.filter(m => !m.displayOnly), others = othersIn(online, room);
  if (room.code !== code) {
    code = room.code; joined = null; seen = new Set(drivers.map(m => m.id));
    invited = !!online.party || kept.get() === code;   // a party from Apple's Games app was an invitation to begin with
  } else if (company && !others) { invited = false; kept.set(null); }   // the last of them has left
  company = others;
  for (const m of drivers) if (!seen.has(m.id)) { seen.add(m.id); if (m.id !== online.you) joined = m.id; }
  for (const id of seen) if (!drivers.some(m => m.id === id)) seen.delete(id);   // someone who comes back later has come in again
}
/** Is there anybody in the player's room to wait for or to come back to? */
export const roomMatters = () => !!code && (company || invited);
/** The player invites somebody into the room. Say so before the way to do it opens: it can lead straight out of the game.
    Returns what takes it back, for an invitation that was not sent after all. */
export function inviting() {
  if (!code || invited) return () => {};
  const room = code, set = on => { if (code !== room) return; invited = on; kept.set(on ? room : null); tellRoom(...latest); };
  set(true);
  return () => set(false);
}

/** What an app hears of the room: { code, url, public, host, members, capacity, displayOnly?, phase, title, joined, holdMs }, or null. */
function roomState(online, room, url) {
  return {
    code, url: roomPreview(url), public: !!room.public, host: room.host === online.you, members: room.members.filter(m => !m.displayOnly).length, capacity: room.capacity || 8,
    ...(room.members.some(m => m.id === online.you && m.displayOnly) && { displayOnly: true }),
    phase: PHASE[room.phase] || 'lobby', title: roomTitle(online, room), joined: joined && online.nameOf(joined, room), holdMs: roomMatters() ? room.holdMs || 120000 : 0,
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
  latest = room && [online, room, url];
  follow(online, room);
  for (const fn of [...onChange]) fn();
  if (!has('rooms')) return;
  const state = room ? roomState(online, room, url) : null, text = JSON.stringify(state);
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
