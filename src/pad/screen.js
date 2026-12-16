/* The screen's side of phones as controllers (docs/native/phone-controller.md). A paired phone is one more device in
   core/input.js, 'phone0' to 'phone3', beside the keyboard and the controllers: it joins a split screen, drives,
   pauses, and works the menus by the same calls they make. Fetched the first time phones are wanted (App.openPhones),
   so a game nobody pairs a phone with never loads it.

     const phones = await app.openPhones();   // shows a code as soon as the server has made one
     phones.code, phones.url, await phones.qr()
     phones.onChange = draw;                  // phones.link: 'opening' | 'on' | 'lost' | 'off' (phones.why says why)
     phones.list()                            // [{ device, player, state: 'ok' | 'quiet' | 'away' }]
     phones.allow(false)                      // no new phones (those that have a place still come back)
     phones.drop('phone2'); phones.close();

   A phone that goes silent: after QUIET its kart coasts, after AWAY the game's stand-in drives it (RaceSession), and the
   phone takes over again with its next frame. When nobody at all is left driving for ALONE, or a phone leaves for
   good, the race pauses as it does for a controller that disconnects. */
import { ITEMS, HIT_LINES } from '../race/items.js';
import { RACER_BY_ID } from '../content/racers.js';
import { siteOrigin } from '../core/server.js';
import { RelayLink, onWake } from './link.js';
import { Receiver, FLAG, LAYOUTS } from './wire.js';

const QUIET = 0.5, AWAY = 3, ALONE = 10;     // seconds
const PULSE = 0.09, GAP = 0.04;              // a press is held this long, as the touch controls hold theirs, then let go before the next
const PICTURE = 1 / 30, RUMBLES = 20;        // seconds between pictures at most; rumbles a second at most
export const STORE = 'bk-pad-screen';        // in sessionStorage: a reload is the same screen, another tab is not
const DRIVING = { item: 1, itemBack: 1, trick: 1, trickLeft: 1, trickRight: 1 };
const hex = n => '#' + n.toString(16).padStart(6, '0');

class Seat {
  constructor(i) { this.device = 'phone' + i; this.i = i; this.rx = new Receiver(); this.now = null; this.silent = 0; this.presses = []; this.pulses = []; this.t = 0; this.shown = ''; this.felt = 0; }
  get state() { return this.silent > AWAY ? 'away' : this.silent > QUIET ? 'quiet' : 'ok'; }
}

export class Phones {
  constructor(app) {
    this.app = app; this.seats = [null, null, null, null];
    this.code = null; this.link = 'off'; this.why = null; this.onChange = null; this.clock = 0; this.alone = 0; this.solo = false;
    this.relay = new RelayLink({ hello: () => ({ t: 'screen', key: this._key(), seats: this.seats.flatMap(s => s ? [s.i] : []) }), onText: m => this._heard(m),
      onBytes: b => this._frame(b), onLink: up => { if (!up && this.link === 'on') { this._quiet(this.seats); this._set('lost'); } } });
    onWake(() => this.relay.wake());
  }
  _key(value) {
    try { if (value !== undefined) { if (value) sessionStorage.setItem(STORE, value); else sessionStorage.removeItem(STORE); } return sessionStorage.getItem(STORE) || undefined; } catch { return undefined; }
  }
  _set(link, why = null) { this.link = link; this.why = why; this.onChange?.(this); }

  open() { if (this.link === 'off') { this.app.input.phones = this; this._set('opening'); this.relay.open(); } return this; }
  /** Let every phone go: the code stops working. */
  close() { this.relay.text({ t: 'end' }); this._off('ended'); }
  _off(why) {
    this.relay.close(); this._key(null); this.code = null;
    for (const s of this.seats) if (s) this._gone(s);
    this.app.input.phones = null; this._set('off', why);
  }
  allow(on) { this.relay.text({ t: 'open', on }); }
  drop(device) { const s = this._seat(device); if (s) { this.relay.text({ t: 'drop', seat: s.i }); this._gone(s); this.onChange?.(this); } }
  /** The address of the phones' page for this screen: on the live site, or beside the game in development. */
  get url() { return this.code ? `${siteOrigin()}/pad/#${this.code}` : null; }
  /** The address as a QR code (an SVG), with the quiet border that readers need. */
  async qr() {
    if (!this.url) return '';
    const { data, size } = (await import('../../vendor/uqr/uqr.js')).encode(this.url, { ecc: 'M', border: 2 });
    let d = ''; data.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x} ${y}h1v1h-1z`; }));
    return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#12142b"/></svg>`;
  }
  ids() { return this.seats.flatMap(s => s ? [s.device] : []); }
  list() { return this.seats.flatMap(s => s ? [{ device: s.device, player: this._player(s.device), state: s.state }] : []); }
  _seat(device) { return this.seats.find(s => s?.device === device) || null; }
  layout(device) { return LAYOUTS[this._seat(device)?.now?.layout] || LAYOUTS[0]; }

  /* ---------- from the server ---------- */
  _heard(m) {
    if (m.t === 'code') {
      this.code = m.code; this._key(m.key);
      const there = new Set(m.seats.map(s => s.seat));
      for (const s of this.seats) if (s && !there.has(s.i)) this._gone(s);
      for (const s of m.seats) this._joined(s.seat, s.on);
      for (const s of this.seats) if (s) s.shown = '';
      this._set('on');
    } else if (m.t === 'phone') {
      const s = this.seats[m.seat];
      if (m.on) this._joined(m.seat, true); else if (s) { if (m.left) this._gone(s); else this._quiet([s]); }
      this.onChange?.(this);
    } else if (m.t === 'err' && m.code !== 'busy') this._off(m.code);   // busy: the server is restarting, or full; the link asks again
  }
  _joined(i, on) {
    const known = this.seats[i], s = this.seats[i] ||= new Seat(i);
    s.shown = ''; s.silent = on ? Math.min(s.silent, QUIET) : Math.max(s.silent, QUIET + 0.01);
    if (known) return;
    const A = this.app;
    A._padFound(s.device);   // a player whose controller or phone is gone gets this one
    if (A.menus.screen?.spec.name === 'join') A.input._menu('confirm', s.device);   // scanning the code is joining
  }
  _quiet(seats) { for (const s of seats) if (s) s.silent = Math.max(s.silent, QUIET + 0.01); }
  _gone(s) { this.seats[s.i] = null; this.app._padLost(s.device); }
  _frame(b) {
    const s = this.seats[b[1]], f = s?.rx.take(b);
    if (!f) return;
    s.now = f; s.at = performance.now();
    if (f.flags & FLAG.dark) this._quiet([s]);
    else { if (s.silent > QUIET) { this.app._padFound(s.device); s.silent = 0; this.onChange?.(this); } s.silent = 0; }
    for (const p of f.presses) if (s.presses.length < 8) s.presses.push(p);
    if (f.throttle || f.presses.length || Math.abs(f.steer) > 0.3) this.app.input.lastDevice = s.device;
  }

  /* ---------- for core/input.js, once a frame ---------- */
  poll(dt) {
    this.clock += dt;
    for (const s of this.seats) {
      if (!s) continue;
      const was = s.state;
      s.silent += Math.min(dt, 0.1);   // a frame this screen was slow to draw is not the phone's silence
      if (s.state !== was) this.onChange?.(this);
      for (const p of s.presses.splice(0)) { if (DRIVING[p]) s.pulses.push(p); else { this.app.input.onAnyInput?.(); this.app.input._menu(p, s.device); } }
      if (s.t > -GAP) s.t -= dt; else if (s.pulses.length) { s.press = s.pulses.shift(); s.t = PULSE; }
    }
    this._race(dt);
    if ((this.since = (this.since || 0) + dt) >= PICTURE) { this.since = 0; for (const s of this.seats) if (s) this._show(s); }
  }
  /** Add one phone's driving to a player's input. out.away: nobody is at this phone, so the stand-in drives. */
  read(device, out) {
    for (const s of this.seats) {
      if (!s?.now || (device ? s.device !== device : false)) continue;
      if (s.silent > QUIET) { if (device || this.app.input.lastDevice === s.device) out.away = s.silent > AWAY; continue; }
      const f = s.now, press = s.t > 0 ? s.press : '';
      if (Math.abs(f.steer) > Math.abs(out.steer)) out.steer = f.steer;
      out.throttle = Math.max(out.throttle, f.throttle); out.brake = Math.max(out.brake, f.brake);
      out.drift ||= !!(f.flags & FLAG.drift); out.rear ||= !!(f.flags & FLAG.rear);
      if (press === 'item' || press === 'itemBack') { out.item = true; out.itemBack ||= press === 'itemBack'; }
      else if (press) { out.trick = true; out.trickDir = press === 'trickLeft' ? -1 : press === 'trickRight' ? 1 : 0; }
    }
  }
  /** A controller's rumble, sent to the phone that drives this player ('any': solo play, the phone last used). */
  rumble(device, strong, weak, ms) {
    const s = this._seat(device === 'any' ? this.app.input.lastDevice : device);
    if (!s || (ms && this.clock - s.felt < 1 / RUMBLES)) return;
    if (ms) s.felt = this.clock; else if (this.clock - s.felt > 1) return;   // nothing is still rumbling
    this.relay.text({ t: 'fx', seat: s.i, m: { r: [+strong.toFixed(2), +weak.toFixed(2), Math.round(ms)] } });
  }

  /* ---------- the race ---------- */
  _player(device) {
    const A = this.app;
    if (A.session && !A.attract) return A.playerFor(device) + 1;
    const list = (A.menus.screen?.spec.name === 'join' ? A.flow.joined : A.flow.devices) || [];
    return list[0] === 'any' ? 1 : list.indexOf(device) + 1;
  }
  _race(dt) {
    const A = this.app, s = A.session, devices = A.input.assign, solo = devices[0] === 'any';
    const racing = s && !A.attract && s.race.state !== 'done' && !s.config.auto;
    if (solo && this.solo && !this._seat(A.input.lastDevice)) A.applySettings(true);   // solo, back on this screen's own controls: the kart follows the options again
    this.solo = false;
    if (!racing) { this.alone = 0; return; }
    const seats = devices.map(d => this._seat(d === 'any' ? A.input.lastDevice : d));
    // a phone is a touch screen: tricks by themselves unless it is flicked, and the steering help (RaceSession does the same for touch)
    seats.forEach((seat, p) => {
      const k = s.race.players[p];
      if (!seat?.now || !k) return;
      k.autoTrick = !!(seat.now.flags & FLAG.autoTrick); k.assist.steer = s.config.mode === 'timetrial' ? 0 : 1;
      this.solo = solo;
    });
    const driving = !s.paused && s.phase !== 'intro' && seats.length && seats.every((seat, p) => seat && (seat.silent > AWAY || s.race.players[p]?.finished)) && s.race.players.some(k => !k.finished);
    this.alone = driving ? this.alone + dt : 0;
    if (this.alone > ALONE) { this.alone = 0; for (const seat of seats) if (seat.silent > AWAY) A._padLost(seat.device); }
  }
  /** A race event (RaceSession._onEvent): being hit shows on the phone too. */
  event(kind, e) {
    const v = kind === 'race' && e.type === 'kartHit' ? e.data.victim : null;
    if (!v?.isPlayer) return;
    const d = this.app.input.assign[v.playerIndex], s = this._seat(d === 'any' ? this.app.input.lastDevice : d), w = e.data.with;
    if (s) this.relay.text({ t: 'fx', seat: s.i, m: { hit: { img: ITEMS[w]?.img || null, say: ITEMS[w]?.hit || HIT_LINES[w] || 'HIT!' } } });
  }
  /** Everything a phone may want to show. Sent whole, and only when it differs from the last one. */
  _picture(s) {
    const A = this.app, r = A.session && !A.attract ? A.session : null, p = this._player(s.device), k = r?.race.players[p - 1];
    const menu = A.menus.screen?.spec.name || null, racer = k?.racer || RACER_BY_ID[A.flow.racers?.[p - 1]];
    const g = { p, lead: p === 1 || (!p && this.seats.find(x => x) === s), menu, phase: 'menu' };
    if (racer) Object.assign(g, { racer: racer.id, name: racer.name, color: hex(racer.color) });
    if (!k) return g;
    g.phase = k.finished || r.race.state === 'done' ? 'done' : r.phase === 'intro' ? 'intro' : 'race';
    g.paused = !!(r.paused || r.menuOpen); g.frozen = !!r.race.frozen; g.rank = k.rank;
    if (k.item && !(k.rouletteT > 0)) { g.item = k.item; g.img = ITEMS[k.item].img; }
    if (k.drifting) { g.drift = k.driftDir; g.tier = k.driftTier; }
    // a hard turn now would start a drift (TouchControls.sync asks the kart the same)
    g.ready = k.grounded && k.hitT <= 0 && k.speed > k.baseTop * 0.52;
    return g;
  }
  _show(s) {
    const g = this._picture(s), text = JSON.stringify(g);
    if (g.p !== s.p) { s.p = g.p; this.onChange?.(this); }
    if (text === s.shown || this.link !== 'on') return;
    s.shown = text; this.relay.text({ t: 'to', seat: s.i, m: g });
  }
}
