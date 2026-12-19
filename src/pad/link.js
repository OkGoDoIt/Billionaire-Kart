/* The way between a phone and the screen it plays on. This is all the rest of src/pad/ knows about the network:
     const link = new RelayLink({ hello, onText, onBytes, onLink });
     link.open(); link.text({...}); link.bytes(frame) -> false when the last ones have not left yet; link.wake(); link.close();
   RelayLink goes through our own server (/ws/pad). Another way, such as WebRTC, would be another class with these
   calls. It keeps itself connected: a link that drops, goes silent, or meets a restarting server is opened again, and
   `hello` is asked each time for what to introduce itself with. */
import { siteOrigin } from '../core/server.js';

/* Between tries, ms: quick, because a race is waiting, and after half a minute of nothing, unhurried. */
const WAITS = [100, 300, 600, 800], PATIENT = 5000, HURRIED = 40, OPEN_MS = 5000, SILENT_MS = 5000;
/** Bytes still waiting in the browser past this mean that the last frames have not left: hold the next one back. */
const BACKLOG = 2 * 16;

export class RelayLink {
  /** hello: () => object. onText(message), onBytes(Uint8Array), onLink(up). pingEvery: ms between pings. */
  constructor({ hello, onText, onBytes = null, onLink = () => {}, pingEvery = 2000 }) {
    Object.assign(this, { hello, onText, onBytes, onLink, pingEvery });
    this.ws = null; this.up = false; this.tries = 0; this.closed = true; this.heardAt = 0;
  }
  open() { if (!this.closed) return; this.closed = false; this._connect(); }
  _connect() {
    clearTimeout(this._retry);
    if (this.closed) return;
    let ws;
    try {
      const at = new URL('/ws/pad', siteOrigin()); at.protocol = at.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = this.ws = new WebSocket(at.href);
    } catch { this._lost(null); return; }
    ws.binaryType = 'arraybuffer';
    this.heardAt = Date.now();
    this._late = setTimeout(() => this._lost(ws), OPEN_MS);
    ws.onopen = () => { if (ws !== this.ws) return; clearTimeout(this._late); this.heardAt = Date.now(); ws.send(JSON.stringify(this.hello())); this._pinging(); };
    ws.onmessage = e => {
      if (ws !== this.ws) return;
      this.heardAt = Date.now();
      if (typeof e.data !== 'string') { this.onBytes?.(new Uint8Array(e.data)); return; }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'pong') return;
      if (m.t !== 'err' && !this.up) { this.up = true; this.tries = 0; this.onLink(true); }
      this.onText(m);
    };
    ws.onclose = e => { if (ws !== this.ws) return; if (e.reason === 'replaced') { this.close(); this.onText({ t: 'err', code: 'replaced' }); } else this._lost(ws); };
  }
  _pinging() {
    clearInterval(this._ping);
    this._ping = setInterval(() => { if (Date.now() - this.heardAt > SILENT_MS) this._lost(this.ws); else this.text({ t: 'ping' }); }, this.pingEvery);
  }
  _lost(ws) {
    if (ws !== this.ws) return;
    this.ws = null; clearInterval(this._ping); clearTimeout(this._late);
    try { ws?.close(); } catch { /* already gone */ }
    const was = this.up; this.up = false;
    if (was) this.onLink(false);
    if (!this.closed) this._retry = setTimeout(() => this._connect(), (this.tries < HURRIED ? WAITS[Math.min(this.tries, WAITS.length - 1)] : PATIENT) * (0.75 + Math.random() / 2)); this.tries++;
  }
  /** The page is back in front, or the network is: a link that may have died in the meantime is replaced at once. */
  wake() {
    if (this.closed) return;
    this.tries = 0;
    if (!this.ws) this._connect();
    else if (this.ws.readyState > 1 || Date.now() - this.heardAt > this.pingEvery * 2) { this._lost(this.ws); this._connect(); }
  }
  text(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  bytes(b) { if (!this.up || this.ws.readyState !== 1 || this.ws.bufferedAmount > BACKLOG) return false; this.ws.send(b); return true; }
  /** Nothing has come back for a while: the link may be stalled, so what is sent now only queues up behind it. */
  get stalled() { return Date.now() - this.heardAt > this.pingEvery * 2.5; }
  close() { this.closed = true; clearTimeout(this._retry); if (this.ws) this._lost(this.ws); }
}

/** Runs `fn` whenever a page that was away may be back: unlocked, returned to, shown again, or back online. Until `signal` aborts. */
export function onWake(fn, signal) {
  const seen = () => { if (!document.hidden) fn(); };
  document.addEventListener('visibilitychange', seen, { signal });
  for (const ev of ['pageshow', 'focus', 'online']) addEventListener(ev, seen, { signal });
}
