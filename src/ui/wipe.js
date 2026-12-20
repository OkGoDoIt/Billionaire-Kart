/* Screen wipe: a checkerboard of tiles in the start line's black and off-white
   that flip in to cover the screen, the scene swaps while it is covered, and
   the tiles flip away again. It replaces the old fade-to-dark curtain: same
   call sites, same job, more flag.
   Safety, in order: the tiles never take pointer events, so input is never
   trapped; a swap queued behind another still runs, so a scene change is
   never lost; a second wipe requested mid-flight folds into the running one
   instead of stacking; and a watchdog forces the board away if anything
   stalls, so the screen is never left covered. */

const HELD_MS = 15000;   // a race is built in a second or two; a slow phone takes several
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');

export class Wipe {
  constructor(parent = document.body) {
    this.el = document.createElement('div');
    this.el.className = 'wipe'; this.el.setAttribute('aria-hidden', 'true');
    parent.appendChild(this.el);
    this.diagonals = []; this.cols = 0; this.rows = 0;
    this.anims = [];
    this.state = 'idle';           // idle | covering | covered | revealing
    this.gen = 0;                  // bumped whenever a cycle is superseded or cancelled
    this.pendingFn = null;         // the swap to run at full cover
    this.held = 0;                 // swaps that are still at work: the reveal waits for them
    this.waiters = [];             // promise resolvers waiting for the reveal
    this.timers = new Set();
    this.onSound = null;           // (kind) => void, set by the app: 'cover' as the tiles flip in, 'reveal' as they flip away
    this.sound = null;
  }

  get active() { return this.state !== 'idle'; }

  _later(fn, ms) { const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms); this.timers.add(t); return t; }
  _clearTimers() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }

  // Aim for seven checks across a phone and about 76px elsewhere.
  // Limit the long edge to 24 checks even on a large display.
  _build() {
    const short = Math.min(innerWidth, innerHeight), long = Math.max(innerWidth, innerHeight);
    const size = Math.max(long / 24, Math.min(76, short / 7));
    const cols = Math.ceil(innerWidth / size), rows = Math.ceil(innerHeight / size);
    // One side length for both axes. Keep covering the viewport even if it
    // rotates mid-wipe, and crop the surplus equally on opposite edges.
    this.el.style.setProperty('--check-size', `max(100vw / ${cols}, 100vh / ${rows})`);
    if (cols === this.cols && rows === this.rows) return;
    this.cols = cols; this.rows = rows;
    this.el.replaceChildren();
    // Tiles on a diagonal share a clock and an angle, but each turns about its own center.
    // Keep their original grid order and perspective with boxless groups.
    this.diagonals = Array.from({ length: rows + cols - 1 }, () => {
      const group = document.createElement('div');
      group.style.display = 'contents';
      return this.el.appendChild(group);
    });
    this.el.style.gridTemplateColumns = `repeat(${cols}, var(--check-size))`;
    this.el.style.gridTemplateRows = `repeat(${rows}, var(--check-size))`;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const cell = document.createElement('div');
      cell.className = 'wipe-cell ' + ((r + c) % 2 ? 'b' : 'a');
      cell.style.order = r * cols + c;
      this.diagonals[r + c].appendChild(cell);
    }
  }

  _animate(cover, total) {
    const duration = total / 2, last = this.diagonals.length - 1, step = duration / last;
    const angles = cover ? ['90deg', '0deg'] : ['0deg', '-90deg'];
    for (let d = 0; d <= last; d++) {
      const group = this.diagonals[cover ? d : last - d];
      const timing = { duration, delay: d * step, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' };
      if (CSS.registerProperty) this.anims.push(group.animate({ '--wipe-angle': angles }, timing));
      else {   // older browsers would jump between untyped values
        const transform = angles.map(angle => 'rotateX(' + angle + ')');
        for (const cell of group.children) this.anims.push(cell.animate({ transform }, timing));
      }
    }
  }
  // Even finished animations still hold their last frame until cancelled.
  _cancelAnims() { for (const a of this.anims) a.cancel(); this.anims.length = 0; }
  _snapCovered() { this._cancelAnims(); this.el.classList.add('covered'); }
  _hide() { this._cancelAnims(); this.el.classList.remove('on', 'covered'); }
  _settle() { const w = this.waiters; this.waiters = []; for (const r of w) r(); }

  /**
   * Cover the screen, run fn() at full cover, then reveal. Returns a promise
   * that resolves once the board is away. If a wipe is already running, fn
   * folds into it: queued swaps run in order at the same cover, and a wipe
   * requested while the board is flipping away snaps back to covered, swaps,
   * and flips away again. fn never runs twice and never gets dropped.
   */
  through(fn, { cover = 300, reveal = 340, sound = false } = {}) {
    if (REDUCED.matches) { let work; try { work = fn?.(); } catch (e) { console.error(e); } return Promise.resolve(work).catch(e => console.error(e)); }
    return new Promise(resolve => {
      this.waiters.push(resolve);
      if (this.state === 'covered') {           // re-entrant call from inside a swap: the board is up, swap now
        this._swap(fn);
        return;
      }
      if (this.state === 'covering') {          // fold into the running cover, in order
        const prev = this.pendingFn;
        this.pendingFn = () => { this._swap(prev); this._swap(fn); };
        return;
      }
      if (this.state === 'revealing') {         // snap back to covered and go again
        const gen = ++this.gen; this._clearTimers(); this._snapCovered();
        this.state = 'covered'; this.pendingFn = fn;
        this._swapAndReveal(reveal);
        this._watch(gen, reveal + 2500);
        return;
      }
      // idle: a fresh cycle
      const gen = ++this.gen;
      this.sound = sound ? this.onSound : null;   // scene changes get a whoosh; menu flourishes stay quiet
      this.sound?.('cover');
      this._build();
      this.el.classList.add('on');
      this.state = 'covering'; this.pendingFn = fn;
      this._animate(true, cover);
      this._later(() => { if (gen === this.gen && this.state === 'covering') { this._snapCovered(); this.state = 'covered'; this._swapAndReveal(reveal); } }, cover + 30);
      // watchdog: whatever went wrong, the board comes down
      this._watch(gen, cover + reveal + 2500);
    });
  }

  /** Run a swap. One that returns a promise has more to do, and the board stays up until it is done. */
  _swap(fn) {
    let work; try { work = fn?.(); } catch (e) { console.error(e); }   // a failed swap must not strand the board
    if (typeof work?.then !== 'function') return;
    const gen = this.gen, done = () => { if (gen === this.gen && !--this.held) this._reveal(); };
    this.held++;
    work.then(done, e => { console.error(e); done(); });
  }
  /** Take the board down after `ms` whatever happens; a swap that is still at work gets up to HELD_MS more. */
  _watch(gen, ms, until = performance.now() + ms + HELD_MS) {
    this._later(() => {
      if (gen !== this.gen || this.state === 'idle') return;
      if ((this.held || this.state === 'revealing') && performance.now() < until) this._watch(gen, 1000, until); else this.cancel();
    }, ms);
  }

  _swapAndReveal(reveal) {
    const gen = this.gen, fn = this.pendingFn; this.pendingFn = null;
    this.revealMs = reveal;
    this._swap(fn);
    if (gen !== this.gen || this.held) return;        // the swap itself started a new cycle, or is still at work
    this._reveal();
  }
  _reveal() {
    const gen = this.gen, reveal = this.revealMs;
    this.state = 'revealing';
    this.sound?.('reveal');
    this._animate(false, reveal);
    this._later(() => { if (gen === this.gen && this.state === 'revealing') { this._hide(); this.state = 'idle'; this._settle(); } }, reveal + 30);
  }

  /** Force the board away now. Any queued swap runs first, so nothing is lost. */
  cancel() {
    this.gen++; this.held = 0; this._clearTimers();
    const fn = this.pendingFn; this.pendingFn = null;
    if (fn) try { fn(); } catch (e) { console.error(e); }
    this._hide(); this.state = 'idle'; this._settle();
  }
}
