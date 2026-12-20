import { HANDLING } from '../core/steering.js';
/* What a phone sends while it is a controller (docs/native/phone-controller.md): 16 bytes holding everything its thumbs
   are doing now, never "pressed" and "released". A frame that is lost or late costs nothing, because the next one says
   it all again, and one that is older than what the screen already has is dropped.
   Presses that must count exactly once (use the item, pause, a menu button) ride along as a running count and the last
   four of them: the screen acts on the ones it has not seen, however often they are repeated. A press older than a
   second is blanked out, so one made as the connection dropped never goes off much later.

     0 u8   1 (a driving frame)       8 u8     brake 0..255
     1 u8   seat, set by the server   9 u8     flags (FLAG)
     2 u16  run: this page's own id  10 u8     presses so far, mod 256
     4 u16  sequence number          11 u8×4   the last four presses (PRESS), newest last
     6 i8   steer -127..127          15 u8     handling index + 1 (optional), bit 7 = center on lift
     7 u8   throttle 0..255                                                              numbers little-endian */
export const FRAME = 16;
export const FLAG = { drift: 1, rear: 2, /** tricks are up to the kart: this phone is not being flicked */ autoTrick: 4, /** the page went out of sight */ dark: 8, /** which thumb the driving guide should show */ gasLeft: 16 };
/** Names of presses, by their number on the wire. 0 is a press that came too late to count. */
export const PRESSES = ['', 'item', 'itemBack', 'pause', 'up', 'down', 'left', 'right', 'confirm', 'back', 'trickLeft', 'trick', 'trickRight', 'reset'];
const KEPT = 4, STALE_MS = 1000;

/** The phone's half. */
export class Sender {
  constructor(run = 1 + Math.floor(Math.random() * 0xfffe)) { this.run = run; this.seq = 0; this.n = 0; this.made = []; this.sent = ''; }
  press(name, now) {
    const code = PRESSES.indexOf(name);
    if (code < 1) return;
    this.n = (this.n + 1) & 0xff; this.made.push({ code, at: now });
    if (this.made.length > KEPT) this.made.shift();
  }
  /** The frame for this state, and whether it says anything the last one sent did not. Sending it is up to the caller,
      who then calls `did()`: a frame held back on a slow link leaves the next one still new. */
  frame({ steer = 0, throttle = 0, brake = 0, flags = 0, handling, center }, now) {
    const b = new Uint8Array(FRAME), v = new DataView(b.buffer), level = x => Math.round(Math.max(0, Math.min(1, x)) * 255);
    b[0] = 1; v.setUint16(2, this.run, true); v.setUint16(4, (this.seq + 1) & 0xffff, true);
    v.setInt8(6, Math.round(Math.max(-1, Math.min(1, steer)) * 127)); b[7] = level(throttle); b[8] = level(brake); b[9] = flags;
    b[10] = this.n;
    this.made.forEach((p, i) => { b[11 + KEPT - this.made.length + i] = now - p.at < STALE_MS ? p.code : 0; });
    b[15] = (HANDLING.indexOf(handling) + 1) | (center ? 128 : 0);
    const says = b.slice(6, 11).join() + ',' + b[15];
    return { bytes: b, news: says !== this.sent, did: () => { this.seq = (this.seq + 1) & 0xffff; this.sent = says; } };
  }
}

/** The screen's half, one per phone. */
export class Receiver {
  constructor() { this.run = null; this.seq = 0; this.n = 0; }
  /** { steer, throttle, brake, flags, presses: [names] }, or null for a frame that is not news. */
  take(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b.length !== FRAME || b[0] !== 1) return null;
    const v = new DataView(b.buffer, b.byteOffset, FRAME), run = v.getUint16(2, true), seq = v.getUint16(4, true), fresh = run !== this.run;
    if (!fresh) { const d = (seq - this.seq) & 0xffff; if (!d || d > 0x7fff) return null; }
    // a phone's first frame here: the presses it has only just made count, the blanked ones do not
    const count = fresh ? KEPT : Math.min(KEPT, (b[10] - this.n) & 0xff), presses = [];
    for (let i = KEPT - count; i < KEPT; i++) { const name = PRESSES[b[11 + i]]; if (name) presses.push(name); }
    this.run = run; this.seq = seq; this.n = b[10];
    return { steer: v.getInt8(6) / 127, throttle: b[7] / 255, brake: b[8] / 255, flags: b[9], presses, handling: HANDLING[(b[15] & 127) - 1], center: !!(b[15] & 128) };
  }
}
