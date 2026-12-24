/* The screen's side of phones as controllers (docs/native/phone-controller.md). A paired phone is one more device in
   core/input.js, 'phone0' to 'phone3', beside the keyboard and the controllers: it joins a split screen, drives,
   pauses, and works the menus by the same calls they make. Fetched the first time phones are wanted (App.openPhones),
   so a game nobody pairs a phone with never loads it.

     const phones = await app.openPhones();   // shows a code as soon as the server has made one
     phones.code, phones.url, await phones.qr()
     phones.onChange = draw;                  // phones.link: 'opening' | 'on' | 'lost' | 'off'
     phones.show(true);                       // the code is on the screen (an app may offer the phone beside it)
     phones.ids(); phones.nameOf('phone0'); phones.close();

   A phone that goes silent: after QUIET its kart coasts, after AWAY the game's stand-in drives it (RaceSession), and the
   phone takes over again with its next frame. The race never stops for it: phones lock all the time. */
import { sourceText } from '../i18n/dom.js';
import { t } from '../i18n/index.js';
import { track } from '../core/tally.js';
import { ITEMS } from '../race/items.js';
import { ROULETTE } from '../ui/hud.js';
import { RACERS, RACER_BY_ID } from '../content/racers.js';
import { pickedRacer, picking } from '../game/picked.js';
import { siteOrigin } from '../core/server.js';
import { qrSvg } from '../ui/qr.js';
import P from '../platform/platform.js';
import { has, notify } from '../platform/bridge.js';
import { hasKeyboard } from '../platform/device.js';
import { raceEffect, rumbleOn } from '../platform/haptics.js';
import { RelayLink, onWake } from './link.js';
import { Receiver, FLAG } from './wire.js';

const QUIET = 0.5, AWAY = 3;                 // seconds
const PULSE = 0.09, GAP = 0.04;              // a press is held this long, as the touch controls hold theirs, then let go before the next
const PICTURE = 1 / 30, RUMBLES = 20;        // seconds between pictures at most; rumbles a second at most
const BUSY = 600;                            // seconds: somebody pressed something on a phone this lately, so the screen stays on
export const STORE = 'bk-pad-screen';        // in sessionStorage: a reload is the same screen, another tab is not. An app has no tabs, and starts again with an empty one: there localStorage
const NAME = 16;                             // characters of a name, as in a friends' room
const keys = () => (P.native ? localStorage : sessionStorage);
/** A typed name as it is shown: one line, trimmed, and no longer than NAME. */
const tidy = v => [...String(v).replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, NAME).join('').trim();
const DRIVING = { item: 1, itemBack: 1, trick: 1, trickLeft: 1, trickRight: 1 };
const hex = n => '#' + n.toString(16).padStart(6, '0');
const isPhone = d => typeof d === 'string' && d.startsWith('phone');

class Seat {
  constructor(i) {
    this.device = 'phone' + i; this.i = i; this.rx = new Receiver(); this.now = null; this.silent = 0; this.presses = []; this.pulses = []; this.t = 0; this.shown = ''; this.felt = 0; this.hard = 0; this.fxAt = 0; this.fxK = 0;
    this.racer = null; this.chosen = false;   // the racer held for this phone, and whether its player has picked one
    this.name = '';                           // what its player is called, typed on the phone
    this.guest = false;                       // came mid-race: in the next race, and drives nothing until then
    this.place = 0;                           // where it finished, until the screen moves on
  }
  /** Somebody is, or was, at it: not a phone that took the place and was gone before its player picked a racer. */
  get real() { return this.chosen || this.state !== 'away'; }
  get state() { return this.silent > AWAY ? 'away' : this.silent > QUIET ? 'quiet' : 'ok'; }
}

export class Phones {
  constructor(app) {
    this.app = app; this.seats = [null, null, null, null]; this.pills = new Map(); this.count = 0; this.gone = new Set();
    this.code = null; this.link = 'off'; this.onChange = null; this.clock = 0; this.solo = false; this.shown = false; this.offered = null; this.touchedAt = -Infinity; this.busy = false;
    this.capacity = 4;
    this.relay = new RelayLink({ hello: () => ({ t: 'screen', key: this._key(), limit: this.capacity, seats: this.seats.flatMap(s => s ? [s.i] : []) }), onText: m => this._heard(m),
      onBytes: b => this._frame(b), onLink: up => { if (!up && this.link === 'on') { this._quiet(this.seats); this._set('lost'); } } });
    onWake(() => this.relay.wake());
  }
  _key(value) {
    try { if (value !== undefined) { if (value) keys().setItem(STORE, value); else keys().removeItem(STORE); } return keys().getItem(STORE) || undefined; } catch { return undefined; }
  }
  _set(link) { this.link = link; this._offer(); this.onChange?.(this); }
  /** The code is on the screen to be scanned, or no longer. */
  show(on) { this.shown = !!on; this._offer(); }
  /** An app that can tell phones nearby (capability 'padOffer') hears of the address while it is on the screen. */
  _offer() {
    const url = this.shown && this.link === 'on' ? this.url : null;
    if (url !== this.offered && has('padOffer')) notify('pad.offer', { url });
    this.offered = url;
  }

  open() { if (this.link === 'off') { this.app.input.phones = this; this._set('opening'); this.relay.open(); } return this; }
  limit(n) {
    if (n === this.capacity) return;
    this.capacity = n;
    if (this.link === 'on') this.relay.text({ t: 'open', on: true, limit: n });
  }
  /** Let every phone go: the code stops working. */
  close() { this.relay.text({ t: 'end' }); this._off(); }
  _off() {
    this.relay.close(); this._key(null); this.code = null;
    for (const s of this.seats) if (s) this._gone(s, true);
    this.capacity = 4; this.show(false);
    this._pills([]); this.app.input.phones = null; this._set('off'); this._busy();
  }
  /** The address of the phones' page for this screen: on the live site, or beside the game in development. */
  get url() { return this.code ? `${siteOrigin()}/pad/#${this.code}` : null; }
  /** The address as a QR code (an SVG). */
  async qr() { return this.url ? qrSvg(this.url) : ''; }
  /** Somebody is at one of the phones. */
  get anyHere() { return this.seats.some(s => s && s.state !== 'away'); }
  /** Whether phones are being played with. The system sees nobody at this screen, whose player is a phone. */
  _busy() { const busy = this.link !== 'off' && this.anyHere && this.clock - this.touchedAt < BUSY; if (busy !== this.busy) { this.busy = busy; this.app.keepAwake(); } }
  /** The name typed on this phone, or ''. */
  nameOf(device) { return P.communicationRestricted ? '' : this.seat(device)?.name || ''; }
  handling(device) { return this.seat(device)?.now?.handling; }
  gasLeft(device) { return !!(this.seat(device)?.now?.flags & FLAG.gasLeft); }
  ids() { return this.seats.flatMap(s => s ? [s.device] : []); }
  seat(device) { return this.seats.find(s => s?.device === device) || null; }

  /* ---------- from the server ---------- */
  _heard(m) {
    if (m.t === 'code') {
      this.code = m.code; this._key(m.key);
      const there = new Set(m.seats.map(s => s.seat));
      for (const s of this.seats) if (s && !there.has(s.i)) this._gone(s, false);
      this.link = 'on';
      for (const s of m.seats) this._joined(s.seat, s.on);
      this._set('on');
    } else if (m.t === 'phone') {
      const s = this.seats[m.seat];
      if (m.on) this._joined(m.seat, true); else if (s) { if (m.left) this._gone(s, !m.late); else this._quiet([s]); }
      this.onChange?.(this);
    } else if (m.t === 'say') { const s = this.seats[m.seat]; if (s) this._said(s, m.m); }
    else if (m.t === 'err' && m.code !== 'busy') this._off();   // busy: the server is restarting, or full; the link asks again
  }
  _joined(i, on) {
    // A physical controller could have claimed the last place while the phone was connecting.
    if (!this.seats[i] && this.ids().length >= this.capacity) { this.relay.text({ t: 'drop', seat: i }); return; }
    const known = this.seats[i], s = this.seats[i] ||= new Seat(i);
    s.shown = ''; s.silent = on ? Math.min(s.silent, QUIET) : Math.max(s.silent, QUIET + 0.01);
    // the racers it can choose from, with the names this copy of the game gives them, and the pictures the item slot rolls through.
    // store: the phone's page is the website's, and this tells it to show the App Store edition's pictures
    if (on) this.relay.text({ t: 'fx', seat: i, m: { roster: RACERS.map(r => [r.id, r.name, hex(r.color)]), rolls: ROULETTE.map(id => ITEMS[id].img), store: P.edition === 'store' || undefined } });
    if (known) return;
    const A = this.app, f = A.flow, at = f.devices?.indexOf(s.device) ?? -1;
    s.guest = at < 0 && !!f.raced && (!A.online?.room || !!A.editingPlayers) && !A.padsLost.length && (!this._alone() || this._driverHere());
    // A remembered code can outlive the last available kart in a humans-only cup.
    // Joining a saved cup or replacing a lost controller takes over an existing seat.
    const seat = at >= 0 ? at : A.padsLost[0] ?? (A.menus.screen?.spec?.name === 'join' ? f.devices?.indexOf(null) : -1);
    s.racer = f.racers?.[seat] || this.freeRacer();
    if (!s.racer) { this.seats[i] = null; this.relay.text({ t: 'drop', seat: i }); return; }
    track('pad_join', { pad: this.code, seat: i });
    this.gone.delete(s.device); this.touchedAt = this.clock;
    if (at >= 0 || (f.devices?.[0] === 'any' && !s.guest) || A.menus.screen?.spec?.name === 'pair') s.chosen = true;
    A._padFound(s.device);   // a player whose controller is gone gets this phone
  }
  /** One player has this screen to themselves: whatever they hold drives. */
  _alone() { const f = this.app.flow; return f.devices?.[0] === 'any' && f.racers?.length === 1; }
  /** A local touch player keeps their own pane when a phone joins, just like a keyboard or gamepad player. */
  _driverHere() {
    const I = this.app.input, d = I.lastDevice;
    if (isPhone(d)) return !!this.seat(d) && this.seat(d).state !== 'away';
    return d.startsWith('pad') ? I.pads().includes(d) : I.touch.active || hasKeyboard();
  }
  /** Back in the menus: nobody is waiting for the next race of a game that is over. */
  settle() { for (const s of this.seats) if (s) s.guest = false; }
  _quiet(seats) { for (const s of seats) if (s) s.silent = Math.max(s.silent, QUIET + 0.01); }
  /** A phone's place is empty: it left (`left`), or was away for longer than its place is held. */
  _gone(s, left) {
    const A = this.app, r = A.session && !A.attract && A.session.race.state !== 'done' ? A.session : null, mine = r && this._player(s.device) > 0;
    const solo = A.input.assign[0] === 'any';
    this.seats[s.i] = null;
    if (!left) return;
    this.gone.add(s.device);
    if (!mine) return;
    if (solo) {
      if (A.input.lastDevice === s.device) A.input.lastDevice = 'kb';
      if (this.pausedBy === s.device && (r.paused || r.menuOpen)) A.resume();
      return;
    }
    // nobody is left to drive: the race is over. Otherwise it goes on, and does not stay paused by the one who left
    const others = A.input.assign.some(d => d !== s.device && (!isPhone(d) || this.seat(d)));
    if (!others) A.quitToMenu(); else if (this.pausedBy === s.device && (r.paused || r.menuOpen)) A.resume();
  }
  _frame(b) {
    const s = this.seats[b[1]], f = s?.rx.take(b);
    if (!f) return;
    s.now = f;
    if (f.flags & FLAG.dark) this._quiet([s]); else s.silent = 0;
    if (f.throttle || f.brake || f.steer || f.presses.length) this.touchedAt = this.clock;
    for (const p of f.presses) if (s.presses.length < 8) s.presses.push(p);
    if (this._active(s) && (f.throttle || f.presses.length || Math.abs(f.steer) > 0.3)) this.app.input.lastDevice = s.device;
  }
  /** A choice made on a phone. The screen has the last word: one that no longer fits is passed over, and the phone is
      shown what is true. */
  _said(s, m) {
    const A = this.app, g = this._picture(s);
    s.shown = ''; this.touchedAt = this.clock;
    if (typeof m.name === 'string') {
      const name = tidy(m.name);
      if (name !== s.name) {
        s.name = name;
        A.online?.controllerRenamed?.(s.device);
        this.onChange?.(this);
      }
      return;
    }
    if (typeof m.racer === 'string' && RACER_BY_ID[m.racer] && !g.fixed && (!g.only || g.only.includes(m.racer)) && (g.phase === 'menu' || g.phase === 'done') && !this.taken(s.device)[m.racer]) {
      const i = this._player(s.device) - 1, from = A.flow.racers?.indexOf(m.racer) ?? -1, held = this.seats.find(q => q && q !== s && q.racer === m.racer);
      // somebody only started out with it: they get this one's in exchange
      if (from >= 0 && from !== i) A.flow.racers[from] = s.racer;
      if (held) held.racer = s.racer;
      s.racer = m.racer; s.chosen = true;
      if (i >= 0 && A.flow.racers?.[i]) { A.flow.racers[i] = m.racer; A.save.data.last.racer[i] = m.racer; A.save.write(); A.audio?.racerPicked?.(RACER_BY_ID[m.racer]); }
      this.onChange?.(this);
    } else if (m.resume && g.paused && !A.editingPlayers) A.resume();
    else if (Number.isInteger(m.act) && g.lead) this._acts()[m.act]?.click();
  }

  /* ---------- who is playing as whom ---------- */
  /** { racer id: player number } of the racers others have. While people are still joining, only a racer somebody picked
      counts: the one everybody starts out with is theirs until another player wants it. */
  taken(device, all = this.app.menus.screen?.spec.name !== 'join') {
    const out = {}, me = device ? this._player(device) : 0, f = this.app.flow;
    (f.racers || []).forEach((id, i) => { if (i + 1 !== me && (all || this.seat(f.devices?.[i])?.chosen)) out[id] = i + 1; });
    for (const s of this.seats) if (s && s.device !== device && s.racer && (all || s.chosen) && !this._player(s.device)) out[s.racer] ||= this._number(s);
    return out;
  }
  freeRacer(device) {
    const t = this.taken(device, true), rivals = this.app.gp?.grid, last = this.app.save.data.last.racer || [];
    return [...last, ...(rivals || RACERS.map(r => r.id))].find(id => RACER_BY_ID[id] && !t[id] && (!rivals || rivals.includes(id)));
  }
  /** The phones that will be in from the next race on. */
  waiting() { const f = this.app.flow, guests = this.seats.filter(s => s?.guest && s.real); return this._alone() ? guests : this.seats.filter(s => s?.real && !f.devices?.includes(s.device)); }
  /** Before every race: phones that left are out, and phones that came since are in. Within a cup a new player takes over a
      rival, points and all, and a rival takes over from a player who left. */
  lineup() {
    const A = this.app, f = A.flow, g = A.gp;
    if (!f.racers?.length || f.mode === 'timetrial') return;
    const here = this.seats.filter(s => s?.real), guests = here.filter(s => s.guest), alone = this._alone();
    let list = f.racers.map((racer, i) => ({ racer, device: f.devices?.[i] || 'any', handle: f.handles?.[i], seat: f.privateSeats?.[i] ?? i }));
    const extra = alone ? guests : here;
    // the one player who had the screen alone needs a device of their own now
    if (alone && extra.length) {
      const last = A.input.lastDevice, own = here.find(s => !s.guest);
      if (this._driverHere()) list[0].device = /^(phone|pad)/.test(last) ? last : A.input.touch.active ? 'touch' : 'kb';
      else list[0].device = own?.device || extra[0].device;
    }
    if (list[0].device !== 'any') {
      const stay = list.filter(p => !isPhone(p.device) || this.seat(p.device)), left = list.filter(p => !stay.includes(p));
      if (stay.length || extra.length) {
        if (g) for (const p of left) g.grid.push(p.racer);
        for (const s of extra) {
          if (stay.length >= 4 || stay.some(p => p.device === s.device)) continue;
          // A late phone can only take over an existing kart in a cup.
          if (g && !g.grid.length) break;
          if (g) { if (!g.grid.includes(s.racer)) s.racer = g.grid[0]; g.grid.splice(g.grid.indexOf(s.racer), 1); s.chosen = true; }
          stay.push({ racer: s.racer, device: s.device });
        }
        list = stay;
      }
    }
    this.settle();
    if (f.handles) {
      const spare = f.handles.filter(h => !list.some(entry => entry.handle === h));
      f.handles = list.map(entry => entry.handle || spare.shift()).concat(spare);
    }
    if (f.privatePlay) {
      const free = [0, 1, 2, 3].filter(i => !list.some(p => p.seat === i));
      f.privateSeats = list.map(p => p.seat ?? free.shift());
    }
    delete f.joined; f.racers = list.map(p => p.racer); f.devices = list.length > 1 ? list.map(p => p.device) : ['any']; f.players = list.length;
  }

  /* ---------- for core/input.js, once a frame ---------- */
  poll(dt) {
    this.clock += dt;
    for (const s of this.seats) {
      if (!s) continue;
      s.silent += Math.min(dt, 0.1);   // a frame this screen was slow to draw is not the phone's silence
      if (!this._active(s)) { s.presses.length = 0; continue; }
      for (const p of s.presses.splice(0)) {
        if (DRIVING[p]) { s.pulses.push(p); continue; }
        if (p === 'pause') this.pausedBy = s.device;
        this.app.input.onAnyInput?.(); this.app.input._menu(p, s.device);
        // the phone has already felt the press itself. Only the screen knows that there was nothing there
        if (this.app.menus.visible && this.app.menus.felt === 'uiEdge') this._feel(s, ['uiEdge', 0]);
      }
      if (s.t > -GAP) s.t -= dt; else if (s.pulses.length) { s.press = s.pulses.shift(); s.t = PULSE; }
    }
    this._race(); this._busy();
    if ((this.since = (this.since || 0) + dt) >= PICTURE) { this.since = 0; for (const s of this.seats) if (s) this._show(s); }
  }
  /** Add one phone's driving to a player's input (no device: solo play, the first phone). out.away: nobody is at the phone that
      was driving, so the stand-in drives. */
  read(device, out) {
    const mine = device || (isPhone(this.app.input.lastDevice) ? this.app.input.lastDevice : null), s = mine && this.seat(mine);
    if (mine) out.away = !s || s.silent > AWAY;
    for (const q of [device ? s : this._soloPhone()]) {
      if (!q?.now || q.guest || q.silent > QUIET) continue;
      const f = q.now, press = q.t > 0 ? q.press : '';
      if (Math.abs(f.steer) > Math.abs(out.steer)) { out.steer = f.steer; out.steering = f.handling; }
      if (f.center && !out.steer) out.center = true;
      out.throttle = Math.max(out.throttle, f.throttle); out.brake = Math.max(out.brake, f.brake);
      out.drift ||= !!(f.flags & FLAG.drift); out.rear ||= !!(f.flags & FLAG.rear);
      if (press === 'item' || press === 'itemBack') { out.item = true; out.itemBack ||= press === 'itemBack'; }
      else if (press) { out.trick = true; out.trickDir = press === 'trickLeft' ? -1 : press === 'trickRight' ? 1 : 0; }
    }
  }
  /** A controller's rumble, sent to the phone that drives this player ('any': solo play, the phone last used). */
  rumble(device, strong, weak, ms) {
    const s = this.seat(device === 'any' ? this.app.input.lastDevice : device);
    if (!s || (ms && this.clock - s.felt < 1 / RUMBLES && strong <= s.hard)) return;   // (a hit right after a bump is still felt)
    if (ms) { s.felt = this.clock; s.hard = strong; } else if (this.clock - s.felt > 1) return;   // nothing is still rumbling
    this.relay.text({ t: 'fx', seat: s.i, m: { r: [+strong.toFixed(2), +weak.toFixed(2), Math.round(ms)] } });
  }

  /** What the driver of player p feels, by name (kartEffect in src/platform/haptics.js): the phone plays it its own way. A
      phone that does not know the names has the rumble above, which goes out as well. */
  feel(p, felt) {
    const d = this.app.input.assign[p];
    if (felt) this._feel(this.seat(d === 'any' ? this.app.input.lastDevice : d), felt);
  }
  feelRace(e) { this.app.input.assign.forEach((d, p) => this.feel(p, raceEffect(e, p))); }
  _feel(s, felt) {
    if (!s || s.guest || !rumbleOn(this.app) || (this.clock - s.fxAt < 1 / RUMBLES && felt[1] <= s.fxK)) return;
    s.fxAt = this.clock; s.fxK = felt[1];
    this.relay.text({ t: 'fx', seat: s.i, m: { h: [felt[0], +felt[1].toFixed(2), felt[2] || undefined] } });
  }

  /* ---------- the race ---------- */
  _soloPhone() { return this.seats.find(s => s && !s.guest); }
  _active(s) {
    const A = this.app;
    return !s.guest && (!A.session || A.attract || A.input.assign[0] !== 'any' || this._soloPhone() === s);
  }
  /** 1 for Player 1, and so on; 0 for a phone that is not playing. */
  _player(device) {
    const A = this.app, list = A.session && !A.attract ? A.input.assign : A.flow.devices || [];
    if (this.seat(device)?.guest) return 0;
    // In solo modes a second phone left over from split screen must never steer the same kart.
    if (list[0] === 'any') return this._soloPhone()?.device === device ? 1 : 0;
    return list.indexOf(device) + 1;
  }
  /** The number this phone's player has, or will have from the next race on. */
  _number(s) { const at = this.waiting().indexOf(s); return this._player(s.device) || (this.app.flow.racers?.length && at >= 0 ? Math.min(4, this.app.flow.racers.length + at + 1) : s.i + 1); }
  _race() {
    const A = this.app, s = A.session, devices = A.input.assign, solo = devices[0] === 'any';
    const racing = s && !A.attract && s.race.state !== 'done' && !s.config.auto;
    if (this.solo && !isPhone(A.input.lastDevice)) { this.solo = false; A.applySettings(true); }   // solo, back on this screen's own controls: the kart follows the options again
    if (!racing) { this._pills([]); return; }
    const drivers = devices.map(d => (d === 'any' ? A.input.lastDevice : d));
    // a phone is a touch screen: tricks by themselves unless it is flicked, and the steering help (RaceSession does the same for touch)
    drivers.forEach((d, p) => {
      const k = s.race.players[p], seat = this.seat(d);
      if (!seat?.now || !k) return;
      k.autoTrick = !!(seat.now.flags & FLAG.autoTrick); k.assist.steer = s.config.mode === 'timetrial' ? 0 : 1;
      this.solo = solo;
    });
    this._pills(s.paused ? [] : drivers.flatMap((d, p) => isPhone(d) && !this.gone.has(d) && this.seat(d)?.state !== 'ok' && !s.race.players[p]?.finished ? [p] : []));
  }
  /** "Reconnecting to Player 2’s phone", on the panes of these players. */
  _pills(players) {
    for (const [p, pill] of this.pills) if (!players.includes(p) || !pill.isConnected) { pill.remove(); this.pills.delete(p); }
    for (const p of players) {
      const session = this.app.session;
      const hud = !this.pills.has(p) && session?.huds[session.playerPanes?.[p] ?? p];
      if (!hud) continue;
      const name = this.app.playerName(p) || t('Player {number}', { number:p + 1 });
      const pill = Object.assign(document.createElement('div'), {
        className: 'pj-pill', textContent: t('Reconnecting to {name}’s phone', { name }), translate: false,
      });
      hud.root.append(pill); this.pills.set(p, pill);
    }
  }
  /** A race event (RaceSession._onEvent). */
  event(kind, e) {
    if (kind === 'race' && e.type === 'count') this.count = e.data;
    if (kind === 'race' && e.type === 'go') this.count = 0;
  }
  /** What Player 1 can do next, off this screen's own buttons: start the race, or what the results offer (not Share, and
      not Change racer, which every phone has of its own). */
  _acts() {
    const screen = this.app.menus.screen, name = screen?.spec.name;
    if (this.app.menus.cover || !['join', 'results', 'cupResults'].includes(name)) return [];
    return [...screen.el.querySelectorAll('.foot .btn, .pj-foot .go')].filter(b => !b.disabled && !b.closest('[hidden], [inert]') && !b.matches('.share, .join') && sourceText(b.querySelector('.btn-label') || b) !== 'Change racer').slice(0, 2);
  }
  /** The phone that leads: Player 1's, or the first one there when Player 1's phone is gone or nobody plays yet. */
  _leads(s) {
    const first = this.app.flow.devices?.[0], here = this.seats.filter(q => q && q.state !== 'away' && !q.guest);
    if (first && first !== 'any' && !isPhone(first)) return false;   // Player 1 holds a controller or the keyboard
    if (first && first !== 'any' && here.some(q => q.device === first)) return s.device === first;
    return here[0] === s;
  }
  /** Everything a phone may want to show. Sent whole, and only when it differs from the last one. */
  _picture(s) {
    const A = this.app, r = A.session && !A.attract ? A.session : null, p = this._player(s.device), k = r?.race.players[p - 1], driving = k && !k.finished && r.race.state !== 'done';
    // once over the line, the racer it has next: it may change before the next race
    const screen = A.menus.screen, name = screen?.spec.name || null, own = p && !driving ? pickedRacer(A, p - 1) : null, racer = (driving && k.racer) || RACER_BY_ID[own || (p && A.flow.racers?.[p - 1]) || s.racer];
    const g = { p: p || this._number(s), lead: this._leads(s), phase: 'menu', racer: racer.id };
    if (driving) {
      s.place = 0;
      g.phase = r.phase === 'intro' ? 'intro' : 'race';
      g.paused = !!(r.paused || r.menuOpen); g.frozen = !!r.race.frozen; g.rank = k.rank;
      if (g.frozen && this.count) g.count = this.count;
      // the item slot, as the race screen has it (Hud.update)
      if (k.item) Object.assign(g, { item: k.item, img: ITEMS[k.item].img, say: ITEMS[k.item].name, desc: ITEMS[k.item].desc, uses: k.itemUses > 1 ? k.itemUses : 0, gold: k.goldenActive === true && k.goldenT > 0 });
      else if (k.rouletteT > 0) g.roll = true;
      if (k.drifting) g.drift = k.driftDir;
      // a hard turn now would start a drift (TouchControls.sync asks the kart the same)
      g.ready = k.grounded && k.hitT <= 0 && k.speed > k.baseTop * 0.52;
      return g;
    }
    // Online the order at the line is provisional. The screen shows the server's
    // results. Keep the phone usable for watching and choosing the next race.
    if (r?.net) s.place = 0;
    else if (k) s.place = k.rank;
    const cup = name === 'cupResults' ? screen.spec.params.standings.findIndex(x => x.racer.id === racer.id) + 1 : 0;
    if (cup || (s.place && (r || !name || name === 'results'))) { g.phase = 'done'; g.rank = cup || s.place; if (cup) g.cup = true; }
    else s.place = 0;
    g.out = !!r && !k;                       // a race is on, without this phone
    g.next = !!name;                         // the screen waits for somebody's choice
    g.chosen = s.chosen; g.fixed = !!r?.net || !!name?.startsWith('online') || (!!A.gp && p > 0) || (g.out && !s.guest);   // within a cup everybody keeps their racer
    if (A.gp && !p) g.only = A.gp.grid;         // and somebody new takes over one of the rivals
    // Keep the instruction about P1 short. Send a preset separately from the optional private name.
    if (!g.lead) g.first = this.nameOf(A.flow.devices?.[0]) || undefined;
    if (!r?.net && !name?.startsWith('online') && p && A.flow.devices?.[p - 1] === s.device && !this.nameOf(s.device)) {
      const h = A.flow.handles?.[p - 1];
      if (h) g.handle = { title: h.title, number: h.number };
    }
    g.taken = this.taken(s.device);
    if (g.lead) {
      const acts = this._acts();
      if (acts.length) {
        // A win from a track guide promotes the next course by name. Keep
        // readable labels for old phones and let current ones inflect it.
        if (acts[0].dataset.padTrack) g.nextTrack = acts[0].dataset.padTrack;
        g.acts = acts.map((b, i) => i === 0 && g.nextTrack ? 'Next track' : sourceText(b.querySelector('.btn-label')));
      } else g.nav = name ? name !== 'join' : !!(r?.net && k?.finished);
    }
    // A modal on the results screen owns Back and Confirm until it closes.
    if (g.lead && A.menus.cover && g.phase === 'done') { g.phase = 'menu'; g.fixed = true; }
    g.start = name === 'join';
    // Nobody is on the phone until its player has a racer. The one that works the menus shows who the game on the screen
    // has for it. The others keep the racer picked on the phone itself. (An older phone still shows g.racer.)
    if (g.nav ? !own : p ? picking(A, p - 1) : !s.chosen) g.nobody = true;
    if (g.nav && !own && !p) g.chosen = true;   // the menus first: it is asked for a racer when it joins a game
    return g;
  }
  _show(s) {
    const g = this._picture(s), text = JSON.stringify(g);
    if (text === s.shown || this.link !== 'on') return;
    s.shown = text; this.relay.text({ t: 'to', seat: s.i, m: g });
  }
}
