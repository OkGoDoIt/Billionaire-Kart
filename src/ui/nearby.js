/* Rooms nearby (docs/online-protocol.md): the friends' rooms that are open on this device's own network, on the Online and
   the Join screens, one tap each; and a shared setting that keeps a room off those lists. The server knows who shares a
   network. A device on mobile data neither looks nor shows its room: a phone carrier puts strangers behind one address. */
import { h, hex } from './menus.js';
import P from '../platform/platform.js';
import { RACER_BY_ID } from '../content/racers.js';
import { handleName } from '../content/handles.js';

/** Is this device on mobile data now? The app knows, and so does Chrome on Android; any other browser does not say, and
    the server then goes by whose network the address is. */
async function onMobile() {
  const network = told ?? (await P.deviceInfo())?.network;
  return (network ?? navigator.connection?.type) === 'cellular';
}
let told = null;
P.on('device', d => { if (typeof d.network === 'string') told = d.network; });

const PHASE = { race: 'Racing now' };
const SETTLE_MS = 600;   // a row that has just pushed a button down does not take the tap that was meant for it

export class Nearby {
  constructor(online) { this.online = online; this.rooms = []; this.lists = new Set(); this.looking = false; this.said = null; }
  get _save() { return this.online.app.save; }

  /* ---------- showing a room ---------- */
  /** Preference for new rooms. A room's current visibility is shared through its rules. */
  get shows() { return this._save.settings.nearby; }
  set shows(on) { this._save.set('nearby', on); }
  /** At every room message: the host's word on it, once for each room and connection. */
  async tell() {
    const { room, you } = this.online, key = room && !room.public && room.host === you ? room.code : null;
    if (!key) { this.said = null; return; }
    if (this.said?.key === key) return;
    // A late device.info reply must not undo Invited only, even if the room's code is the same.
    const request = this.said = { key };
    const show = (room.rules.nearby != null || this.shows) && !(await onMobile());
    if (this.said === request && this.online.room?.code === key) this.online.conn?.send({ t: 'near', show });
  }
  /** Connected, or connected again: the server starts from nothing. */
  connected() { this.said = null; this.looking = false; if (this.lists.size) this._look(); this.tell(); }

  /* ---------- the list ---------- */
  async _look() {
    const want = this.lists.size > 0;
    if (want === this.looking || !this.online.conn?.ready) return;
    this.looking = want;
    if (want && await onMobile()) { this.looking = false; return; }
    if (this.looking === want) this.online.conn?.send({ t: 'near', look: want });
  }
  /** The server's list. */
  heard(rooms) {
    this.rooms = (Array.isArray(rooms) ? rooms : []).filter(r => r && typeof r.code === 'string' && r.code !== this.online.room?.code);
    for (const draw of [...this.lists]) draw();
  }
  /** The rows for a screen: { el, close }. Hidden while there is nobody near. */
  list(watch = false) {
    const M = this.online.menus, rows = new Map(), box = h('div', { class: 'ol-near-rows' });
    const el = h('div', { class: 'ol-near', hidden: true, role: 'group', 'aria-label': 'Rooms nearby' }, h('h3', { class: 'sub-h' }, 'Rooms nearby'), box);
    const draw = () => {
      for (const code of [...rows.keys()]) if (!this.rooms.some(r => r.code === code)) rows.delete(code);
      for (const r of this.rooms) {
        let row = rows.get(r.code);
        if (!row) {
          const at = performance.now();
          row = { face: h('span'), line: h('b'), sub: h('small') };
          row.el = h('button', { class: 'join-slot in ol-member ol-near-row', 'data-f': true, onclick: () => { if (performance.now() - at > SETTLE_MS) this._join(r.code); } }, row.face, h('span', { class: 'ol-who' }, row.line, row.sub), h('span', { class: 'ol-near-go', 'aria-hidden': 'true' }, watch ? 'Watch' : 'Join'));
          rows.set(r.code, row);
        }
        const racer = RACER_BY_ID[r.racer], name = (!P.communicationRestricted && r.name) || handleName(r.handle);
        const face = racer ? h('img', { class: 'ol-face', src: racer.portrait, alt: '', style: `--rc:${hex(racer.color)}` }) : h('span', { class: 'ol-face empty' });
        row.face.replaceWith(face); row.face = face;
        row.line.textContent = `${watch ? 'Watch' : 'Race with'} ${name}`;
        row.sub.textContent = [racer?.name, `${r.members} ${r.members === 1 ? 'player' : 'players'}`, PHASE[r.phase]].filter(Boolean).join(' · ');
        row.el.setAttribute('aria-label', `${row.line.textContent}, ${row.sub.textContent}`);
      }
      const want = this.rooms.map(r => rows.get(r.code).el), lost = M.focusEl && box.contains(M.focusEl) && !want.includes(M.focusEl);
      for (const e of [...box.children]) if (!want.includes(e)) e.remove();
      want.forEach((e, i) => { if (box.children[i] !== e) box.insertBefore(e, box.children[i] || null); });
      el.hidden = !want.length;
      if (lost) M.focus(M.screen?.el.querySelector('[data-f][data-default]') || M.screen?.el.querySelector('[data-f]:not(.back)'), false);
    };
    draw();
    this.lists.add(draw); this._look();
    return { el, close: () => { this.lists.delete(draw); if (!this.lists.size) { this.rooms = []; this._look(); } } };
  }
  _join(code) { const O = this.online, take = O.menus.screen?.take; if (take) take(code, { how: 'near' }); else { O.joinedBy = { how: 'near' }; O.join(code); } }
}
