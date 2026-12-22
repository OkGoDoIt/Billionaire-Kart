/* Legacy rooms on Online and Join keep their direct invitations. Private races
   created through Add players advertise one name and a mode. Their code is
   revealed to a nearby guest only after someone in the room accepts their request. */
import { deck } from './connecting.js';
import { h, hex, icon } from './menus.js';
import P from '../platform/platform.js';
import { RACER_BY_ID } from '../content/racers.js';
import { handleName } from '../i18n/handles.js';
import { t } from '../i18n/index.js';

import { onMobile, privateRaces, askButton, askingAs } from './discover.js';
import { namedRoom } from '../game/local-names.js';
import { roomNickname } from './private.js';

const PHASE = { race: 'Racing now' };
const SETTLE_MS = 600;   // a row that has just pushed a button down does not take the tap that was meant for it
const atTheDoor = deck([
  'Same Wi-Fi. Different tax brackets.',
  'Getting into Davos was easier.',
  '“I’m with the band” rarely works on a pit crew.',
  'The velvet rope is an Ethernet cable.',
  'Your kart is double-parked outside.',
  'So close, you could just yell “LET ME IN.”',
  'Your other kart is on the guest list.',
  'You can buy the track. You still have to knock.',
  'Petition to replace the doorbell with a horn.',
  'Try looking more like a sponsor.',
  'The bouncer recognizes your yacht.',
  'Your plus-one is a set of spare tires.',
]);

export class Nearby {
  constructor(online) {
    this.online = online; this.rooms = []; this.lists = new Set(); this.looking = false; this.said = null;
    this.waiting = new Map();
  }
  get _save() { return this.online.app.save; }

  /* ---------- showing a room ---------- */
  /** Saved preference for rooms started here. Joining a room never opts a guest in. */
  get shows() { return this._save.settings.nearby; }
  set shows(on) { this._save.set('nearby', on); }
  clearRequests() {
    if (this.waiting.size) { this.waiting.clear(); this.drawRequests?.(); }
  }
  /** Anyone already in a private room can answer, even without advertising it. */
  async tell() {
    const { room, you, openingGroup } = this.online;
    const code = room?.unified ? room.code : null;
    if (this.privateCode !== code) {
      this.clearRequests();
      this.privateCode = code;
      this.startedHere = !!code && !!openingGroup;
    }
    if (code) {
      // Rejoining from Watch opens Players automatically, without an invitation gesture.
      if (room.watching) this.startedHere = false;
      if (!['lobby', 'results'].includes(room.phase)) {
        this.clearRequests(); this._unshow(); this.said = null; return;
      }
      if (this.switch?.code !== code) { this._unshow(); this.said = null; return; }
      if (!this.said) this._show();
      return;
    }
    this._unshow();
    const key = room && !room.public && room.host === you ? room.code : null;
    if (!key) { this.said = null; return; }
    if (this.said?.key === key) return;
    // A late device.info reply must not undo Invited only, even if the room's code is the same.
    const request = this.said = { key };
    const show = (room.rules.nearby != null || this.shows) && !(await onMobile());
    if (this.said === request && this.online.room?.code === key) this.online.conn?.send({ t: 'near', show });
  }
  disconnected() {
    this.lookCheck = null; this.cancelling = false;
    this.said = null;
    this.clearRequests();
    this._unshow();
    if (this.discovery && this.pending?.sent) {
      this.pending = this.nearby = null;
      this.notice = 'Connection lost';
      this.discovery([]);
    }
  }
  /** Connected, or connected again: the server starts from nothing. */
  connected() {
    this.cancelling = false;
    this.said = null; this.looking = false;
    this.clearRequests();
    if (this.discovery) {
      if (this.pending?.sent) { this.pending = null; this.notice = 'Request expired'; }
      this.nearby = null; this.discovery([]);
    }
    this._look(); this.tell();
  }

  /* ---------- the list ---------- */
  async _look() {
    const want = this.discovery ? 'private' : this.lists.size > 0;
    const conn = this.online.conn;
    if (!conn?.ready) return;
    const check = this.lookCheck = {};
    const mobile = want && await onMobile();
    if (this.lookCheck !== check || this.online.conn !== conn || !conn.ready) return;
    const next = mobile ? false : want;
    if (next !== this.looking) {
      this.looking = next;
      conn.send({ t: 'near', look: !!next, unified: next === 'private' || undefined });
    }
    this.mobile = mobile;
    if (mobile) this.heard([]);
  }
  /** The server's list. */
  heard(rooms) {
    const all = !this.mobile && Array.isArray(rooms) ? rooms : [];
    // Never show a server's legacy name or direct-join code on the main menu.
    if (this.discovery) {
      this.nearby = privateRaces(all);
      this._request();
      this.discovery(this.nearby);
    }
    this.rooms = all.filter(r => r && typeof r.code === 'string' && r.code !== this.online.room?.code);
    for (const draw of [...this.lists]) draw();
  }
  /** The rows for a screen: { el, close }. Hidden while there is nobody near. */
  list(watch = false, unified = false, onWaiting) {
    if (unified) return this._nearbyRaces(onWaiting);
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
        row.line.textContent = t(watch ? 'Watch {name}' : 'Race with {name}', { name });
        const players = t(r.members === 1 ? '{count} player' : '{count} players', { count: r.members });
        row.sub.textContent = [t(racer?.name), players, t(PHASE[r.phase])].filter(Boolean).join(' · ');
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

  // Give a new request the ring only if replacing the action someone just used.
  // A passive update never takes focus from another part of the menu.
  _replace(el, ...children) {
    const M = this.online.menus, hadFocus = M.focusEl && el.contains(M.focusEl);
    el.replaceChildren(...children); el.hidden = !children.length;
    if (hadFocus) M.focus(el.querySelector('[data-f]') || M.screen?.el.querySelector('[data-f][data-default]') ||
      M.screen?.el.querySelector('[data-f]:not(.back):not(:disabled)'), false);
  }

  _send(fields) {
    if (this.online.conn?.ready) this.online.conn.send({ t: 'near', ...fields });
  }

  _unshow() {
    if (!this.switch) return;
    if (this.switch.visible) this._send({ show: false });
    this.switch.visible = false;
    this.switch.name.textContent = '';
    this.switch.name.style.color = '';
  }

  async _show() {
    const view = this.switch;
    if (!view) return;
    const request = this.said = {};
    const { room } = this.online;
    if (!view.enabled || document.hidden || !room?.unified || room.code !== view.code ||
        !['lobby', 'results'].includes(room.phase)) {
      this._unshow(); return;
    }
    const mobile = await onMobile();
    if (this.switch !== view || this.said !== request) return;
    if (mobile) { this._unshow(); view.name.textContent = 'Use Wi-Fi to show nearby'; return; }
    if (this.online.conn?.ready) { view.visible = true; this._send({ show: true, name:roomNickname(this._save) }); }
  }

  host({ label }) {
    if (!this.switch?.visible || !this.switch.enabled) return;
    this.switch.name.textContent = label && !P.communicationRestricted ? namedRoom(label) : '';
  }

  /** A guest must opt in on this visit, even if they later inherit the host role. */
  toggle() {
    const name = h('small', { 'aria-live': 'polite' });
    const view = this.switch = { name, code: this.online.room.code, enabled: !!this.startedHere && this.shows, visible: false };
    const el = h('button', {
      class: 'near-switch', role: 'switch', 'aria-checked': String(view.enabled), 'data-f': true,
      onclick: () => {
        view.enabled = !view.enabled;
        if (this.startedHere) this.shows = view.enabled;
        el.setAttribute('aria-checked', String(view.enabled)); this._show();
      },
    }, h('i', { 'aria-hidden': 'true' }), h('span', {}, 'Show nearby', name));
    const sync = () => this._show();
    const off = P.on('device', sync);
    navigator.connection?.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return { el, close: () => {
      off(); navigator.connection?.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
      if (this.switch === view) { this._unshow(); this.switch = null; this.said = null; }
    } };
  }

  // Players has its own slot, including while the room is being created. Keep
  // requests available to people editing settings, reading results or watching.
  mountRequests(screen) {
    const { room } = this.online;
    if (!room?.unified || room.phase === 'race' || screen.spec.name === 'privateRoom') return;
    const pending = this.requests(), close = screen.onClose;
    const head = screen.el.querySelector(':scope > .menu-head');
    if (head) head.append(pending.el); else screen.el.prepend(pending.el);
    screen.onClose = () => { pending.close(); close?.(); };
  }

  /** Requests queue rather than covering a control or opening another dialog. */
  requests() {
    const M = this.online.menus;
    const el = h('div', { class: 'near-requests', role: 'group', 'aria-label': 'Nearby request', 'aria-live': 'polite' });
    const draw = this.drawRequests = () => {
      const first = this.waiting.values().next().value;
      if (!first) { this._replace(el); return; }
      const reply = accept => {
        if (!this.waiting.delete(first.id)) return;
        this._send({ reply: first.id, accept }); draw();
      };
      this._replace(el, h('span', {}, h('b', {}, P.communicationRestricted ? 'Nearby racer' : first.label), h('small', {}, 'Wants to join')),
        M.btn('Accept', () => reply(true), { cls: 'go' }), M.btn('Decline', () => reply(false)));
    };
    draw();
    return { el, close: () => { if (this.drawRequests === draw) this.drawRequests = null; } };
  }

  knock(m) {
    if (!m.status) {
      const { room } = this.online;
      if (room?.unified && ['lobby', 'results'].includes(room.phase) && m.id && !this.waiting.has(m.id)) {
        this.waiting.set(m.id, m); this.drawRequests?.();
      }
      return;
    }
    if (this.waiting.delete(m.id)) { this.drawRequests?.(); return; }
    // The first reply supplies the ID needed to cancel. Drain it before
    // sending a new request so a late approval cannot join the previous room.
    if (this.cancelling && (m.status === 'pending' || !m.id)) {
      this.cancelling = false;
      if (m.id) this._send({ cancel: m.id });
      this._request(); this.discovery?.(); return;
    }
    const pending = this.pending;
    if (!pending || !this.discovery) {
      if (m.status === 'pending') this._send({ cancel: m.id });
      return;
    }
    if (m.status === 'pending') {
      pending.id = m.id; pending.label = m.label || pending.label; this.discovery(); return;
    }
    if (m.id && pending.id !== m.id) return;
    this.pending = null;
    if (m.status === 'accepted' && m.code) {
      this.discovery();
      // Entering a code or scanning another room takes priority over a late approval.
      if (!this.online.joining) {
        this.online.joinedBy = { how: 'near' };
        this.online.preview(m.code);
      }
    } else {
      this.notice = m.status === 'declined' ? 'Request declined' : 'Request expired';
      this.discovery();
    }
  }

  ask(id) {
    if (!this.discovery || this.pending) return;
    this.pending = { room: id, label:askingAs(this.online.app) };
    this._request(); this.discovery();
  }

  // A tap on the main menu may precede the first socket reply.
  _request() {
    if (!this.nearby || !this.pending || this.pending.sent) return;
    this.pending.destination = this.nearby.find(r => r.id === this.pending.room);
    if (!this.pending.destination) {
      this.notice = 'Race no longer nearby'; this.pending = null; return;
    }
    if (this.cancelling) return;
    this.pending.sent = true; this._send({ ask:this.pending.room, name:roomNickname(this._save) });
  }

  _nearbyRaces(onWaiting) {
    const M = this.online.menus;
    const el = h('div', { class: 'near-races ol-near', hidden: true, role: 'group', 'aria-label': 'Nearby races' });
    const aside = h('small', { class: 'ask-quip' });
    let timer;
    let rooms = [];
    const cancel = () => {
      if (this.pending?.id) this._send({ cancel: this.pending.id });
      else if (this.pending?.sent) this.cancelling = true;
      this.pending = null; this.notice = null;
    };
    const dismiss = () => { cancel(); draw(); };
    const draw = this.discovery = (update = rooms) => {
      rooms = update;
      // Repeated room updates mustn't restart the wait or move the Cancel button.
      if (!this.pending) {
        clearInterval(timer); timer = null; aside.textContent = '';
      } else if (this.pending.id && !timer) {
        timer = setInterval(() => {
          if (document.hidden || !aside.offsetWidth) return;
          if (aside.textContent && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
          aside.textContent = atTheDoor();
        }, 7000);
      }
      if (this.pending) {
        const { label, destination } = this.pending;
        const name = destination && !P.communicationRestricted ? namedRoom(destination.label) : 'Nearby race';
        const mode = destination?.mode === 'cup' ? 'Grand Prix' : 'Quick Race';
        this._replace(el, h('div', { class: 'near-pending awaiting' },
          h('div', {class:'ask-race'}, icon('flag'), h('span', {}, h('strong', {}, name), destination && h('small', {}, mode))),
          h('div', {class:'ask-status', role:'status'},
            h('div', {class:'ask-lights', 'aria-hidden':'true'}, h('i'), h('i'), h('i')),
            h('h1', {}, 'Waiting for approval'),
            label && h('p', {}, 'Joining as ', h('b', {}, label)),
            h('small', {}, 'Anyone in the room can let you in.')),
          aside,
          M.btn('Cancel', dismiss, { back: true })));
      } else if (this.notice) {
        this._replace(el, h('div', { class: 'near-pending' }, h('b', {}, this.notice),
          M.btn('Dismiss', dismiss, { back: true })));
      } else {
        this._replace(el, ...rooms.map(r => askButton(r, () => this.ask(r.id), askingAs(this.online.app))));
      }
      onWaiting?.(!!this.pending);
    };
    const sync = () => this._look();
    const off = P.on('device', sync);
    navigator.connection?.addEventListener('change', sync);
    sync();
    return { el, dismiss, close: () => {
      clearInterval(timer);
      off(); navigator.connection?.removeEventListener('change', sync);
      if (this.discovery === draw) { cancel(); this.nearby = null; this.discovery = null; this._look(); }
    } };
  }
}
