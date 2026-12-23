'use strict';
/* What is news in a room for a player who is looking at another window: a friend came in, or the race starts. It reads what
   the page says of its room (room.state: { code, public, members, displayOnly?, phase, title, joined } or null) and
   says one thing at a time to `tell`:
     { kind: 'joined',   count, who, title }   a friend came into the room; count: the friends in it now;
                                               who: their name, or '' if it is not known
     { kind: 'starting', count, who, title }   the race needs this player: the room goes to the track, or races
     { kind: 'clear',    count: 0 }            nothing is news any more: the player is back, or there is no room
   A friend who leaves again is told as 'joined' with the smaller count and `who` null. Strangers who come into a public room
   are no news. How it shows is each system's own matter: the Dock (mac.js), the taskbar, a notification.
   The Mac App Store app has the same rules in apps/apple/Mac/RoomNews.swift. Plain Node, unit-tested. */

const CALLS = new Set(['track', 'racing']);   // phases that need the player

const friendCount = room => room.public ? 0 : Math.max(0, (room.members | 0) - (room.displayOnly ? 0 : 1));

class RoomNews {
  /* away(): is the player looking at something else now? Asked at each message, so nothing has to be kept in step. */
  constructor({ away, tell }) { this.away = away; this.tell = tell; this.was = null; this.told = null; }

  /* Every room.state. */
  room(now) {
    now = now && typeof now === 'object' && typeof now.code === 'string' ? now : null;
    const was = this.was && now && this.was.code === now.code ? this.was : null;   // another room: nothing in it is news yet
    this.was = now;
    if (!now || !this.away()) return this.clear();
    const friends = friendCount(now), came = !!was && friends > friendCount(was);
    const say = (kind, who = null) => { this.told = { kind, count: friends, who, title: typeof now.title === 'string' ? now.title : '' }; this.tell(this.told); };
    if (CALLS.has(now.phase)) { if (was && this.told?.kind !== 'starting' && was.phase !== now.phase && (now.public || friends)) say('starting'); return; }   // alone, the player starts it
    if (this.told?.kind === 'starting') this.clear();            // that race is over, and nobody came
    if (came) say('joined', typeof now.joined === 'string' ? now.joined : '');
    else if (this.told && friends !== this.told.count) { if (friends) say('joined'); else this.clear(); }
  }

  /* The player is back, or the page has gone. */
  clear() { if (this.told) { this.told = null; this.tell({ kind: 'clear', count: 0, who: null, title: '' }); } }
}

module.exports = { RoomNews };
