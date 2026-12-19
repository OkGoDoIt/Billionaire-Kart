/* The connection to the game server (docs/online-protocol.md): hello, clock sync,
   text and binary dispatch, and reconnecting. Works in the browser and in Node:
   give it a transport factory, a function returning an object shaped like a
   WebSocket ({ send(data), close(), onopen, onmessage(data), onclose(reason, event) }), plus an
   optional clock and scheduler so tests can run it on simulated time.

     const conn = Conn.open({ build, race });    // browser: wss://<host>/ws
     conn.on('room', m => ...); conn.send({ t: 'find' });
     conn.now()                                  // estimated server ms
*/
export const PROTO = 1;
/** How long a new socket has to open and be welcomed, ms. */
export const OPEN_TIMEOUT = 10000;
/** A page that has sent no kart for this long, ms, is not driving any more: the server has had someone stand in (OwnerSilenceSeconds). */
const DRIVING_MS = 2000;
/* During a race alive() is asked every frame. Nothing heard for ASK_MS: the server is asked for a sign of life. None for
   STALE_MS after that: no more snapshots go out, for they would only pile up and arrive as a backlog (and break the limit
   on frames). None by DRIVING_MS after the last word: someone else drives by now. None for GIVE_UP_MS: another socket. */
const ASK_MS = 400, STALE_MS = 300, GIVE_UP_MS = 4000;
const FAST_RETRY_MS = 100, FAST_COOLDOWN_MS = 10000;

/** How far past what its round trip allows a clock sample may be, ms, before the estimate it contradicts is dropped. */
const CLOCK_SLACK = 25;

/** A WebSocket to the same origin's /ws, wrapped as a transport. */
export function webSocketTransport(url, protocols) {
  return () => {
    const ws = new WebSocket(url, protocols);
    ws.binaryType = 'arraybuffer';
    const t = {
      // The socket can start closing between a welcome and its scheduled
      // pings. A browser discards writes in this window and logs an error.
      send: d => { if (t.open) ws.send(d); }, close: () => ws.close(),
      onopen: null, onmessage: null, onclose: null,
      get open() { return ws.readyState === 1; },
    };
    ws.onopen = () => t.onopen?.();
    ws.onmessage = ev => t.onmessage?.(ev.data);
    ws.onclose = ev => t.onclose?.(ev.reason, ev);
    ws.onerror = () => {};   // onclose follows
    return t;
  };
}

export class Conn {
  /**
   * opts: { transport: () => transport, build, race (this copy's race version, src/core/version.js), move (which others it
   *         can load, src/core/server.js canMove), to (the room or the race it is headed for), clock: () => localMs, schedule: (fn, ms) => cancel,
   *         clearName: () => bool (remove the old nickname on return), racing: () => bool (race on screen),
   *         reconnect: bool (default true), pings: 8, pingEvery: 5000, openTimeout: OPEN_TIMEOUT }
   */
  constructor(opts) {
    this.opts = opts;
    this.clock = opts.clock || (() => performance.now());
    this.schedule = opts.schedule || ((fn, ms) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); });
    this.handlers = new Map();
    this.offset = 0; this.bestRtt = Infinity; this.synced = false;
    this.you = null; this.ready = false; this.closed = false; this.tries = 0;
    this.fastAt = -Infinity;
    this.queue = [];          // text sent while not connected, flushed after welcome
    this.droveAt = -Infinity; // when a kart snapshot last went out
    this.heardAt = this.checkedAt = this.clock(); this.askedAt = null; this.lost = false;   // see alive()
    this.cancels = [];
    this._connect(opts.transport());   // the caller handles a rejected first open
  }

  /** Browser: connect to wss://<this host>/ws, or to `url` (an app's copy, with its token in `protocols`). */
  static open({ build = '', url = null, protocols, ...rest } = {}) {
    url ||= `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    return new Conn({ transport: webSocketTransport(url, protocols), build, ...rest });
  }

  /** Estimated server clock, ms. */
  now() { return this.clock() + this.offset; }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type)?.delete(fn);
  }
  emit(type, msg) { for (const fn of this.handlers.get(type) || []) fn(msg); }

  /** Send a JSON message. Queued while reconnecting (pings are not). */
  send(obj) {
    if (this.ready) this.t.send(JSON.stringify(obj));
    else if (obj.t !== 'ping' && !this.closed) this.queue.push({ obj, at: this.clock() });
  }
  /** Send a binary frame. Dropped while the server cannot be heard: snapshots are only worth sending fresh. */
  sendBinary(buf) { if (this.ready && !(this._waited() > STALE_MS)) { this.t.send(buf); this.droveAt = this.clock(); } }

  /** How long the server has owed an answer, ms. */
  _waited() { return this.askedAt == null ? 0 : this.clock() - this.askedAt; }

  /** Asked every frame during a race: whether the server still hears this page, as far as anyone can tell. False once
      nothing has come for so long that others drive its karts. A socket can go silent without closing (the network is
      gone, or has changed), so one that stays silent is dropped here and another is tried. */
  alive() {
    const now = this.clock();
    if (now - this.checkedAt > 500) this.askedAt = null;   // this page stopped: that says nothing about the connection
    this.checkedAt = now;
    if (this.askedAt == null && (!this.ready || now - this.heardAt > ASK_MS)) { this.askedAt = now; this.ping(); }
    const waited = this._waited();
    if (this.ready && waited > GIVE_UP_MS) this._drop();
    if (waited < DRIVING_MS - ASK_MS) return true;
    if (!this.lost) { this.lost = true; this.emit('lost', {}); }   // 'found' follows with the next word from the server
    return false;
  }

  /** Ask for the clock. `drive` also says whether this page drives its karts in the race from here on (docs/online-protocol.md,
      "Ownership"); left out, the ping says nothing about that. Returns the time its pong will carry, or null while disconnected. */
  ping(drive) {
    if (drive === false) this.droveAt = -Infinity;
    if (!this.ready) return null;
    const c = this.clock();
    this.t.send(JSON.stringify({ t: 'ping', c, drive }));
    return c;
  }

  /** After an 'old' that no longer counts: this connection is kept up again, and opened again if it has gone meanwhile. */
  stay() { if (!this.closed) return; this.closed = false; if (!this.ready) this._reopen(); }
  close() { this.closed = true; this.ready = false; this._drop(); }

  _drop() {
    const t = this.t;
    t.onopen = t.onmessage = t.onclose = null;
    t.close?.();
    this._closed(t, null, { timeout: !this.closed });
  }

  _reopen() {
    // A rejected WebSocket constructor has no close event to drive another
    // attempt. Keep the queue and back off as for an unsuccessful handshake.
    let t;
    try { t = this.opts.transport(); }
    catch { this._retry(false); return; }
    this._connect(t);
  }

  _connect(t) {
    this.t = t;
    t.onopen = () => t.send(JSON.stringify({ t: 'hello', proto: PROTO, build: this.opts.build || '', race: this.opts.race || '', move: this.opts.move, to: this.opts.to, clearName: this.opts.clearName?.() || undefined, drive: this.clock() - this.droveAt < DRIVING_MS }));
    t.onmessage = data => this._message(data);
    t.onclose = (why, event) => this._closed(t, why, event);
    // a socket that neither opens nor fails (a proxy holding the upgrade) or is never welcomed is given up on, so
    // reconnecting carries on instead of waiting on it forever
    this.cancels.push(this.schedule(() => {
      if (this.t !== t || this.ready || this.closed) return;
      this._drop();
    }, this.opts.openTimeout ?? OPEN_TIMEOUT));
    if (t.open) t.onopen();   // a test transport may be open already
  }

  _message(data) {
    this.heardAt = this.clock(); this.askedAt = null;
    if (this.lost) { this.lost = false; this.emit('found', {}); }
    if (typeof data !== 'string') { this.emit('snap', data); return; }
    let m; try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'welcome') {
      this.you = m.you; this.ready = true; this.tries = 0;
      if (!this.synced) this.offset = m.now - this.clock();   // rough until the pongs come back
      const n = this.opts.pings ?? 8;
      for (let i = 0; i < n; i++) this.cancels.push(this.schedule(() => this.ping(), i * 120));
      this._pingLoop();
      this.cancels.push(() => this.cancelPing());
      const q = this.queue; this.queue = [];
      // what happened in a race a while ago is over: a shot relayed now would fly where nobody is any more
      for (const { obj, at } of q) if (obj.t !== 'ev' || this.clock() - at < DRIVING_MS) this.send(obj);
    } else if (m.t === 'pong') {
      const t1 = this.clock(), rtt = t1 - m.c, offset = m.now - (m.c + t1) / 2;
      // the sample with the smallest round trip wins: its midpoint is the best guess, at most half the round trip out.
      // One that the guess so far cannot be true for means that a clock has stopped or changed (a page's stops while its
      // device sleeps): start again from that one.
      if (rtt >= 0 && (rtt <= this.bestRtt || Math.abs(offset - this.offset) > (rtt + this.bestRtt) / 2 + CLOCK_SLACK)) { this.bestRtt = rtt; this.offset = offset; this.synced = true; this.rtt = rtt; }
    } else if (m.t === 'old') {
      // not the version the site serves now: this connection is not tried again, but it stays open if the server leaves
      // it open (the seat in a room is held for someone who is updating)
      this.closed = true;
      if (this.handlers.get('old')?.size) this.emit('old', m);
      else if (typeof location !== 'undefined') location.reload();
      return;
    }
    this.emit(m.t, m);
  }

  // Lobbies and results have no race frames to call alive(). Two unanswered pings can
  // mean a silent socket. Give a page whose timer was suspended a fresh chance to hear back.
  _pingLoop(missed = 0) {
    const every = this.opts.pingEvery ?? 5000, at = this.clock();
    this.cancelPing = this.schedule(() => {
      if (!this.ready) return;
      const quiet = this.heardAt <= at && this.clock() - at <= every + 1000 ? missed + 1 : 0;
      if (quiet >= 2 && !this.closed) { this._drop(); return; }
      this.ping(); this._pingLoop(quiet);
    }, every);
  }

  _closed(t, why, { code, wasClean, timeout = false } = {}) {
    if (t !== this.t) return;
    t.onopen = t.onmessage = t.onclose = null;
    const was = this.ready;
    this.ready = false;
    // the same player has come in on another page or device: to come back by itself would throw that one out, and so on for ever
    if (why === 'replaced' && !this.closed) { this.close(); this.emit('replaced', {}); return; }
    for (const c of this.cancels) c(); this.cancels = [];
    // Only the replacement check sees free-form text from the socket.
    if (was) this.emit('close', {
      code: Number.isInteger(code) && code >= 1000 && code < 5000 ? code : undefined,
      clean: typeof wasClean === 'boolean' ? wasClean : undefined, timeout,
    });
    this._retry(was);
  }

  _retry(was) {
    if (this.closed || this.opts.reconnect === false) return;
    // A kart has only two seconds to return still driving. Shorten the first wait in a visible race,
    // retaining jitter and the usual backoff for failed opens or another loss soon after a welcome.
    const fast = was && this.opts.racing?.() && this.clock() - this.fastAt >= FAST_COOLDOWN_MS;
    if (fast) this.fastAt = this.clock();
    const wait = fast ? FAST_RETRY_MS * Math.random() : Math.min(10000, 500 * 2 ** this.tries) * (0.8 + Math.random() * 0.4);
    this.tries++;
    const tries = this.tries;
    this.cancels.push(this.schedule(() => {
      if (this.closed) return;
      this.cancels = [];   // this retry was the only timer left after close
      this._reopen();
      this.emit('reconnect', { tries });
    }, wait));
  }
}
