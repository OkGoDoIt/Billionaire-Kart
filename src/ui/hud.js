/* In-race HUD for one player. Lives in the four corners (item top-left, coins and
   lap bottom-left, rank bottom-right, minimap right) and keeps the centre clear.
   Sized in container units so it scales to split-screen panes. */
import { t as translate, locale } from '../i18n/index.js';
import { ITEMS } from '../race/items.js';
import { TUNE } from '../race/kart.js';
import { CAP_COUNTDOWN } from '../race/race.js';
import { fmtTime, ordinalSuffix, clamp } from '../core/util.js';
import { SPEED_UNIT, speedShown } from '../core/units.js';
import { whoIs } from '../game/who.js';
import { SYMBOLS, nameHtml, feedLine } from './symbols.js';

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const hex = n => '#' + n.toString(16).padStart(6, '0');
export const itemIcon = id => { const d = ITEMS[id]; return d ? `assets/items/${d.img}.webp` : ''; };
export const ROULETTE = ['boost', 'leak', 'subpoena', 'tweet', 'star', 'pr', 'pinkslip', 'golden', 'crash', 'insider', 'smear', 'antitrust'];

/** Position a layer over a screen-fraction rect [x, y (from the bottom), w, h]. A pane edge inside the screen is not next
    to a notch or a rounded corner, so it takes no safe-area inset. inset: true (a HUD) puts the layer itself inside the
    safe area and zeroes its --safe-* values, so every lane, unit, and centre in it is measured on the part of the screen
    that can be seen; a notch beside a narrow split-screen pane then shrinks the pane's HUD instead of shoving its
    left-hand blocks into the middle. Without it (the board) the layer fills the cell and pads its own content. */
function placePane(root, rect, inset = false) {
  const [x, y, w, h] = rect, edge = { l: x < 0.001, r: x + w > 0.999, b: y < 0.001, t: y + h > 0.999 };
  const side = k => edge[k] ? `var(--inset-${k})` : '0px';
  if (inset) {
    root.style.left = `calc(${x * 100}% + ${side('l')})`; root.style.bottom = `calc(${y * 100}% + ${side('b')})`;
    root.style.width = `calc(${w * 100}% - ${side('l')} - ${side('r')})`; root.style.height = `calc(${h * 100}% - ${side('b')} - ${side('t')})`;
    for (const k of 'lrtb') root.style.setProperty('--safe-' + k, '0px');
  } else {
    root.style.left = x * 100 + '%'; root.style.bottom = y * 100 + '%'; root.style.width = w * 100 + '%'; root.style.height = h * 100 + '%';
    for (const k of 'lrtb') root.style.setProperty('--safe-' + k, edge[k] ? '' : '0px');
  }
}

/** The track drawn top-down on a size x size canvas (+x right, +z down), and the function that places a world point on it.
    k scales the line and the start mark, for a canvas shown much smaller than it is drawn. */
function mapBase(tr, size, k = 1) {
  const b = tr.bounds, pad = size * 0.05, span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
  const sc = (size - pad * 2) / span, ox = (size - (b.maxX - b.minX) * sc) / 2, oz = (size - (b.maxZ - b.minZ) * sc) / 2;
  const xy = (x, z) => [(x - b.minX) * sc + ox, (z - b.minZ) * sc + oz];
  const lines = tr.lapLines?.map(s => Math.round(s / tr.ds)) ?? [];
  const path = (start, end) => {
    const p = new Path2D(); p.moveTo(...xy(tr.px[start], tr.pz[start]));
    for (let i = start + 2; i < end; i += 2) p.lineTo(...xy(tr.px[i], tr.pz[i]));
    p.lineTo(...xy(tr.px[end % tr.N], tr.pz[end % tr.N]));
    if (end === tr.N) p.closePath();
    return p;
  };
  const ranges = lines.length ? lines.map((end, i) => [lines[i - 1] ?? 0, end]) : [[0, tr.N]];
  const paths = ranges.map(([start, end]) => path(start, end));
  const draw = active => {
    const bg = document.createElement('canvas'); bg.width = bg.height = size;
    const g = bg.getContext('2d'); g.lineJoin = g.lineCap = 'round';
    const route = active == null ? paths : [paths[active]];
    for (const p of route) { g.strokeStyle = 'rgba(10,12,30,0.75)'; g.lineWidth = 22 * k; g.stroke(p); }
    for (const p of route) { g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 12 * k; g.stroke(p); }
    const mark = active == null ? 0 : ranges[active][1];
    const [sx, sy] = xy(tr.px[mark], tr.pz[mark]);
    g.fillStyle = '#12142b'; g.beginPath(); g.arc(sx, sy, 7 * k, 0, 7); g.fill();
    g.fillStyle = '#ffd23c'; g.beginPath(); g.arc(sx, sy, 4 * k, 0, 7); g.fill();
    return bg;
  };
  return { bg: draw(), xy, sectionMaps: lines.length ? paths.map((_, i) => draw(i)) : null };
}
/* The item pictures, fetched and decoded once and kept for good. The roulette swaps the slot's picture every 70 ms:
   one that had been let go would be fetched or decoded again in the middle of the roll. */
const ICONS = new Map();
function preloadIcons() {
  for (const id of Object.keys(ITEMS)) {
    const src = itemIcon(id); if (!src || ICONS.has(src)) continue;
    const img = new Image(); img.decoding = 'async'; img.src = src; ICONS.set(src, img);
    img.decode?.().catch(() => {});
  }
}
/** Portraits for map markers, loaded once; a kart whose portrait has not arrived yet keeps its colored dot. */
function loadFaces(karts) {
  const faces = new Map();
  for (const k of karts) { const p = k?.racer?.portrait; if (p && !faces.has(p)) { const img = new Image(); img.src = p; faces.set(p, img); } }
  return faces;
}
/* A round portrait in the map: the dark ring every marker wears, an optional bright ring for the
   player, and the face clipped to the circle, framed on the top of the portrait where the face is.
   w thickens the rings for a map drawn small. */
function mapFace(g, img, x, y, r, ring, w = 1) {
  g.save();
  g.beginPath(); g.arc(x, y, r + 3 * w, 0, 7); g.fillStyle = '#12142b'; g.fill();
  if (ring) { g.beginPath(); g.arc(x, y, r + 1.5 * w, 0, 7); g.fillStyle = ring; g.fill(); }
  g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
  // the portraits are square with the head in the top two-thirds: zoom in and center on it (35% down)
  const D = 2.8 * r;
  g.drawImage(img, x - D / 2, y - 0.35 * D, D, D);
  g.restore();
}

export class Hud {
  constructor(parent, race, kart, rect = [0, 0, 1, 1], { compact = false, showMap = true, trialBest = null, who = whoIs } = {}) {
    this.who = who;   // a kart's driver, as everything here names them (src/game/who.js)
    this.race = race; this.kart = kart; this.t = 0; this.mapT = 0; this.lastRank = 0; this.lastCoins = -1; this.lastLap = -1; this.lastItem = undefined; this.rouletteI = 0; this.rouletteT = 0;
    const root = this.root = el('div', 'hud' + (compact ? ' hud-compact' : ''));
    this.setRect(rect);
    root.innerHTML = `
      <div class="hud-item"><div class="hud-item-ring"></div><img class="hud-item-img" alt=""><div class="hud-item-coin">$</div><div class="hud-item-count"></div></div>
      <div class="hud-item-info"><b></b><span></span></div>
      <div class="hud-bl"><div class="hud-pill hud-coins"><i class="ico-coin"></i><b>0</b><div class="hud-coin-pop"></div></div><div class="hud-pill hud-lap"><i class="ico-flag"></i><b>1</b><span>/${race.laps}</span></div></div>
      <div class="hud-rank"><b>1</b><span>st</span></div>
      <div class="hud-time"></div>
      <div class="hud-banner"></div>
      <div class="hud-warn"></div>
      <div class="hud-feed"></div>
      <div class="hud-talk"><img alt=""><div><b></b><span></span></div></div>
      <div class="hud-wrong">WRONG WAY</div>
      <div class="hud-ink"><i>EXCLUSIVE!</i><i>SOURCES SAY</i><i>SHOCKING!</i><i>SCANDAL</i><i>YOU WON’T BELIEVE</i></div>
      <div class="hud-speed"><b>0</b><span></span></div>
      <div class="hud-draft"></div>`;
    parent.appendChild(root);
    const q = s => root.querySelector(s);
    this.$ = { item: q('.hud-item'), img: q('.hud-item-img'), coinFallback: q('.hud-item-coin'), count: q('.hud-item-count'), info: q('.hud-item-info'), itemName: q('.hud-item-info b'), itemDesc: q('.hud-item-info span'), coins: q('.hud-coins b'), coinsPill: q('.hud-coins'), lap: q('.hud-lap b'), lapPill: q('.hud-lap'),
      rank: q('.hud-rank'), rankN: q('.hud-rank b'), rankS: q('.hud-rank span'), time: q('.hud-time'), banner: q('.hud-banner'), warn: q('.hud-warn'), feed: q('.hud-feed'), talk: q('.hud-talk'), talkImg: q('.hud-talk img'), talkName: q('.hud-talk b'), talkLine: q('.hud-talk span'), wrong: q('.hud-wrong'), ink: q('.hud-ink'), speed: q('.hud-speed'), speedN: q('.hud-speed b'), coinPop: q('.hud-coin-pop'),
    };
    if (race.mode === 'timetrial') {
      // The rank corner is free in a solo trial, including on touch where the ordinary clock is hidden.
      root.classList.add('hud-trial');
      const clock = el('div', 'trial-clock');
      this.trialLabel = el('span', 'trial-clock-label', 'Race time');
      this.trialTime = el('b', 'trial-clock-time');
      this.trialMark = el('span', 'trial-clock-mark');
      this.trialTarget = trialBest == null ? '' : translate('Best {time}', { time: fmtTime(trialBest) });
      this.trialMark.textContent = this.trialTarget;
      clock.append(this.trialLabel, this.trialTime, this.trialMark); root.append(clock);
    }
    if (showMap) this._buildMap();
    preloadIcons();
    this.update(0);
  }

  /* ---------- minimap ---------- */
  _buildMap() {
    const c = this.map = el('canvas', 'hud-map'); this.root.appendChild(c);
    const S = this.mapSize = 220; c.width = c.height = S * 2; // 2x for sharpness
    const base = mapBase(this.race.track, S * 2);
    this.mapXY = base.xy; this.mapBg = base.bg; this.sectionMaps = base.sectionMaps;
    this.mapCtx = c.getContext('2d');
    this.mapFaces = loadFaces([...this.race.order, this.kart]);
  }
  _mapFace(g, img, x, y, r, ring) { mapFace(g, img, x, y, r, ring); }
  _drawMap() {
    const g = this.mapCtx; if (!g) return;
    g.clearRect(0, 0, this.map.width, this.map.height);
    const section = this.sectionMaps && clamp((this.mapWatch || this.kart).lap, 1, this.sectionMaps.length);
    g.drawImage(section ? this.sectionMaps[section - 1] : this.mapBg, 0, 0);
    const order = this.race.order;
    for (let i = order.length - 1; i >= -1; i--) {
      const k = i < 0 ? this.mapWatch : order[i]; if (!k || k === this.kart || (i >= 0 && k === this.mapWatch)) continue;   // the watched kart is drawn last, on top
      if (section && clamp(k.lap, 1, this.sectionMaps.length) !== section) continue;
      const [x, y] = this.mapXY(k.x, k.z);
      const face = this.mapFaces?.get(k.racer.portrait), hasFace = !!(face?.complete && face.naturalWidth);
      const who = this.who(k);   // a person wears a ring in their color; after the line, the one you are watching wears gold
      if (hasFace) this._mapFace(g, face, x, y, k === this.mapWatch ? 18 : 15, k === this.mapWatch ? '#ffd23c' : who.person ? who.color : undefined);
      else { g.fillStyle = '#12142b'; g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill(); g.fillStyle = hex(k.racer.color); g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); }
      // Total Awareness (Thiel's special): what each rival is holding, beside their marker
      if (this.kart.sp.seeItems && k.item) {
        const o = hasFace ? 19 : 15;   // the badge sits a little further out over a face than over a dot
        const icons = this._icons || (this._icons = {}), img = icons[k.item] || (icons[k.item] = Object.assign(new Image(), { src: itemIcon(k.item) }));
        if (img.complete && img.naturalWidth) { g.save(); g.beginPath(); g.arc(x + o, y - o, 13, 0, 7); g.fillStyle = '#12142b'; g.fill(); g.clip(); g.drawImage(img, x + o - 12, y - o - 12, 24, 24); g.restore(); }
      }
    }
    const k = this.kart, [x, y] = this.mapXY(k.x, k.z);
    const face = this.mapFaces?.get(k.racer.portrait);
    if (face?.complete && face.naturalWidth) {
      this._mapFace(g, face, x, y, 20, '#fff');
      // a small pointer on the ring keeps the heading the arrow used to give
      g.save(); g.translate(x, y); g.rotate(Math.PI - k.yaw);   // heading is measured from +z toward +x
      g.fillStyle = '#12142b'; g.beginPath(); g.moveTo(0, -32); g.lineTo(7, -21); g.lineTo(-7, -21); g.closePath(); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -29.5); g.lineTo(4.5, -22); g.lineTo(-4.5, -22); g.closePath(); g.fill();
      g.restore();
    } else {
      g.save(); g.translate(x, y); g.rotate(Math.PI - k.yaw);   // the arrow is drawn pointing up; heading is measured from +z toward +x
      g.fillStyle = '#12142b'; g.beginPath(); g.moveTo(0, -20); g.lineTo(14, 13); g.lineTo(0, 7); g.lineTo(-14, 13); g.closePath(); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -14); g.lineTo(9, 9); g.lineTo(0, 4); g.lineTo(-9, 9); g.closePath(); g.fill();
      g.restore();
    }
  }

  /* ---------- transient messages ---------- */
  /** The big centre callout. One at a time, so they rank: a lower-priority banner never covers a higher one that is
      still up (SLIPSTREAM! cannot wipe FINAL LAP!). queue: wait for the one on screen to finish instead of being dropped
      (ROCKET START! lands on the same frame as GO!, and follows it). Priorities: 1 small callouts, 2 laps, hits, and
      the rocket start, 3 the countdown and the final lap, 4 the finish. */
  banner(text, cls = '', ms = 1400, prio = 1, queue = false) {
    const now = performance.now();
    if (now < (this._bUntil || 0) && prio < (this._bPrio || 0)) { if (queue) this._bNext = { text, cls, ms, prio, at: now }; return; }
    // A launch event can arrive immediately before GO in the same frame.
    // Remember the interrupted callout just as we would if GO had arrived first.
    if (this._bReplay && now - this._bReplay.at < 100 && prio > this._bReplay.prio) this._bNext = this._bReplay;
    this._bReplay = queue ? { text, cls, ms, prio, at: now } : null;
    const b = this.$.banner; b.className = 'hud-banner ' + cls; b.textContent = translate(text);
    // Longer starts (e.g. XUẤT PHÁT!) must stay on one line between the
    // two HUD columns. Size relative to the pane so split screens still fit.
    if (locale !== 'en') {
      b.style.removeProperty('--start-fit');
      if (cls === 'go' && b.scrollWidth > b.clientWidth && b.clientWidth)
        b.style.setProperty('--start-fit', .96 * b.clientWidth / b.scrollWidth);
    }
    // A shared screen stacks its name or controls above the feed. Keep the whole callout below
    // that stack, including when a long name wraps or a second hit arrives during the callout.
    const heading = this.$.feed.closest('.ol-screen-heading');
    if (heading && !this._bannerSize) {
      this._bannerSize = new ResizeObserver(() => {
        b.style.setProperty('--below-heading', (heading.offsetTop + heading.offsetHeight + b.offsetHeight * 0.65) + 'px');
      });
      this._bannerSize.observe(heading);
      this._bannerSize.observe(b);
    }
    void b.offsetWidth; b.classList.add('show'); clearTimeout(this._bt);
    this._bPrio = prio; this._bUntil = now + ms;
    this._bt = setTimeout(() => {
      b.classList.remove('show'); b.classList.add('out'); this._bPrio = 0;
      const next = this._bNext; this._bNext = null;
      if (next && performance.now() - next.at < 2500) this._bt = setTimeout(() => this.banner(next.text, next.cls, next.ms, next.prio), 120);   // a queued line that waited too long is old news
    }, ms);
  }
  feed(html, ms = 2600) {
    const f = el('div', 'hud-feed-row', html); this.$.feed.prepend(f);
    while (this.$.feed.children.length > 2) this.$.feed.lastChild.remove();   // two lines at most: a third reaches down into the banners
    setTimeout(() => { f.classList.add('out'); setTimeout(() => f.remove(), 350); }, ms);
    return f;
  }
  /** A rival has something to say: their racer's face, their name, and the line in a speech bubble. Returns false if one is already up. */
  talk(racer, line, ms = 3000, who = { first: translate(racer.name) }) {
    if (!line || this.quiet || this.kart.finished || this.t < (this._talkUntil || 0)) return false;   // nothing talks over the finish
    const $ = this.$; $.talkImg.src = racer.portrait; $.talkName.innerHTML = nameHtml(who, true); $.talkLine.textContent = translate(line);
    $.talk.style.setProperty('--rc', hex(racer.color)); $.talk.classList.remove('show');
    // a name of very wide letters is set a little smaller, so that it keeps to one line
    $.talkName.style.setProperty('--fit', 1);
    const width = $.talkName.clientWidth, full = $.talkName.firstChild.offsetWidth;
    if (width && full > width) $.talkName.style.setProperty('--fit', width / full);
    void $.talk.offsetWidth; $.talk.classList.add('show');
    this._talkUntil = this.t + ms / 1000 + 0.6; clearTimeout(this._kt); this._kt = setTimeout(() => $.talk.classList.remove('show'), ms);
    return true;
  }
  warn(id) { const w = this.$.warn; w.innerHTML = `<img src="${itemIcon(id)}" alt="">`; w.classList.add('show'); clearTimeout(this._wt); this._wt = setTimeout(() => w.classList.remove('show'), 1800); }
  pop(node) { node.classList.remove('pop'); void node.offsetWidth; node.classList.add('pop'); }
  /** A one-line tick at the coin pill saying what the last coin change did to top speed:
      gold and bigger for the coin that maxes the bonus, red for coins a hit shook loose. */
  coinPop(text, cls, ms) {
    const p = this.$.coinPop;
    clearTimeout(this._ct); p.classList.remove('show');
    // Touch puts the item card below the coins. Use a free feed line without evicting a race alert.
    if (this.kart.item && this.root.classList.contains('hud-touch')) {
      if (this.$.feed.childElementCount < 2) this.feed(`<b class="${cls}">${text}</b>`, ms);
      return;
    }
    p.textContent = text; p.className = 'hud-coin-pop ' + cls;
    void p.offsetWidth; p.classList.add('show');
    this._ct = setTimeout(() => p.classList.remove('show'), ms);
  }

  /** Kart events the HUD reacts to. */
  onKartEvent(e) {
    switch (e.type) {
      case 'lap': if (e.data > 1 && e.data <= this.race.laps) { if (e.data === this.race.laps) this.banner('FINAL LAP!', 'final', 2200, 3); else this.banner(translate('LAP {lap}', { lap: e.data }), 'lap', 1300, 2); } break;
      case 'finish': {
        // Online a close finish can still change order until the server sends results.
        const win = !this.race.net && e.data === 1 && this.race.mode !== 'timetrial';
        this.banner(win ? 'WINNER!' : 'FINISH!', win ? 'finish win' : 'finish', 3000, 4);
        this.$.talk.classList.remove('show');
        if (this.race.net) this.$.rank.hidden = true;
        else { this.$.rank.classList.remove('up', 'down'); this.$.rank.classList.add('done'); this.pop(this.$.rank); }
        break;
      }
      case 'incoming': this.warningShot = e.data; this.warn(e.data.type); break;
      case 'itemReady': this.pop(this.$.item); break;
      case 'miniTurbo': break;
      case 'hit':
        if (e.data.kind === 'zap') this.banner(ITEMS.crash.hit, 'bad small', 1500, 2, true);
        break;
      case 'burnout': this.banner('ENGINE STALLED!', 'bad small', 1000, 2, true); break;
      case 'rocketStart': this.banner(e.data >= 1 ? 'ROCKET START!' : 'NICE START!', 'good', 1100, 2, true); break;
      case 'trickLand': this.banner('TRICK!', 'good small', 700); break;
      case 'draft': this.banner('SLIPSTREAM!', 'good small', 800); break;
      case 'absorbed': this.banner('COVERED!', 'good small', 1100); break;        // Bill's special took the hit
      case 'sputter': this.banner('POWER LOSS!', 'bad small', 900); break;       // Holmes's special
      case 'robbed': this.banner(ITEMS.insider.hit, 'bad small', 1300, 2); this.feed(feedLine('{name} stole your item', this.who(e.data))); break;
      case 'itemUse': { const line = ITEMS[e.data]?.use; if (line) this.banner(line, 'good small', 1000); break; }
      case 'inked': this.banner(ITEMS.smear.hit, 'bad small', 1200, 2); break;
      case 'dodged': if (e.data === 'antitrust') this.banner('CASE DISMISSED!', 'good small', 1200, 2); break;
      case 'shieldBlock': this.banner('BLOCKED!', 'good small', 700); break;
    }
  }
  countdown(n) { this.banner(n === 0 ? 'GO!' : String(n), n === 0 ? 'go' : 'count', n === 0 ? 900 : 850, 3); }

  /* The HUD's glows and blurs are CSS filters, and Chrome's compositor builds a shader for each the first time it
     draws one (for a glow that grows, one for each size it passes through). On a busy or slow machine that held
     up the whole picture, WebGL included: a tenth of a second the first time a player changed place mid-race,
     with the page itself idle. So early in the countdown, copies of the parts that glow, blur, or cast a soft
     shadow run once where the real ones are, all but transparent, and the shaders are built before the lights
     go out. Not on the HUD's very first frame: the race has just been built and that frame can run long, and a
     glow that grows and fades while nothing is being drawn warms nothing. */
  _warm() {
    this._warmed = true;
    const icon = itemIcon('boost');
    const box = el('div', 'hud-warm', `
      <div class="hud-rank up"><b>1</b><span>st</span></div><div class="hud-rank down"><b>2</b><span>nd</span></div><div class="hud-rank done"><b>1</b><span>st</span></div>
      <div class="hud-banner final show">FINAL LAP</div><div class="hud-banner finish win show">WINNER!</div>
      <div class="hud-item has rolling"><div class="hud-item-ring"></div><img class="hud-item-img" alt="" src="${icon}"></div>
      <div class="hud-item has golden"><img class="hud-item-img" alt="" src="${icon}"></div>
      <div class="hud-item-info show"><b>Boost</b><span>Go.</span></div>
      <div class="hud-feed"><div class="hud-feed-row">Go.</div></div>
      <div class="hud-talk show"><img alt="" src="${icon}"><div><b>Go</b><span>Go.</span></div></div>
      <div class="hud-warn show"><img src="${icon}" alt=""></div>
      <div class="hud-wrong show">WRONG WAY</div>
      <div class="hud-pill hud-coins glow"><i class="ico-coin"></i><b>0</b><div class="hud-coin-pop show">+1</div></div>`);
    box.setAttribute('aria-hidden', 'true');
    this.root.append(box);
    this._warmT = setTimeout(() => box.remove(), 1500);   // long enough for each glow to grow and fade once
  }

  update(dt) {
    const k = this.kart, $ = this.$, race = this.race;
    if (!this._warmed && !this.root.classList.contains('hidden') && (this._shownFor = (this._shownFor || 0) + dt) > 0.4) this._warm();
    this.t += dt;
    if (this.warningShot?.dead) { $.warn.classList.remove('show'); this.warningShot = null; }
    if (this.suitNotice && (this.suitNotice.shot.dead || this.suitNotice.shot.hoverTarget !== k)) {
      this.suitNotice.row.remove(); this.suitNotice = null;
    }
    // rank
    if (race.net && k.finished) {
      // Joining or catching up can skip the finish event, including on a shared screen.
      if (!$.rank.hidden) $.rank.hidden = true;
    } else if (k.rank !== this.lastRank) {
      const up = this.lastRank && k.rank < this.lastRank, down = this.lastRank && k.rank > this.lastRank;
      this.lastRank = k.rank; $.rankN.textContent = k.rank; $.rankS.textContent = locale === 'en' ? ordinalSuffix(k.rank) : '';
      $.rank.dataset.r = Math.min(k.rank, 4);
      // passing someone bounces the number up with a flash; being passed knocks it down and back
      $.rank.classList.remove('pop', 'up', 'down'); void $.rank.offsetWidth; $.rank.classList.add(up ? 'up' : down ? 'down' : 'pop');
    }
    if (k.coins !== this.lastCoins) {
      const prev = this.lastCoins;
      if (prev >= 0) {
        if (k.coins > prev) {
          this.pop($.coinsPill);
          $.coinsPill.classList.remove('glow'); void $.coinsPill.offsetWidth; $.coinsPill.classList.add('glow');
          if (k.coins >= TUNE.coinMax && prev < TUNE.coinMax) this.coinPop('+SPEED MAX', 'max', 1700);   // the coin that caps the bonus, taught in the moment it lands
        } else this.coinPop('-SPEED', 'down', 1100);   // a hit or a rescue just shook coins loose, and top speed with them
      }
      this.lastCoins = k.coins; $.coins.textContent = k.coins; $.coinsPill.classList.toggle('max', k.coins >= TUNE.coinMax);
    }
    const lap = clamp(k.lap, 1, race.laps);
    if (lap !== this.lastLap) { if (this.lastLap >= 0) this.pop($.lapPill); this.lastLap = lap; $.lap.textContent = lap; }
    // item slot
    let shown = k.item;
    if (!k.item && k.rouletteT > 0) {
      this.rouletteT -= dt;
      if (this.rouletteT <= 0) { this.rouletteT = 0.07; this.rouletteI = (this.rouletteI + 1 + Math.floor(Math.random() * 3)) % ROULETTE.length; }
      shown = ROULETTE[this.rouletteI];
    }
    const key = shown ? shown + ':' + (k.item ? k.itemUses : 'r') : '';
    if (key !== this.lastItem) {
      this.lastItem = key;
      $.item.classList.toggle('has', !!shown); $.item.classList.toggle('rolling', !k.item && !!shown);
      if (shown) {
        const def = ITEMS[shown], isCoin = false;
        $.img.style.display = isCoin ? 'none' : ''; $.coinFallback.style.display = isCoin ? '' : 'none';
        if (!isCoin) $.img.src = itemIcon(shown);
        $.count.textContent = k.item && k.itemUses > 1 ? '×' + k.itemUses : '';
        // what you are holding: its name AND its full description, for as long as you hold it (issue #132).
        // Nothing may fold the description away while the item is held — no timer, no feed/banner state,
        // no HUD variant. There is deliberately no code path from here to a name-only card.
        if (k.item && def.id !== this._infoId) {
          this._infoId = def.id; $.itemName.textContent = def.name; $.itemDesc.textContent = def.desc || '';
        }
        if (!k.item) this._infoId = null;
        $.info.classList.toggle('show', !!k.item);
      } else { $.count.textContent = ''; $.info.classList.remove('show'); this._infoId = null; }
    }
    $.item.classList.toggle('golden', k.goldenActive === true && k.goldenT > 0);
    // timer
    const time = k.finished ? k.finishTime : race.time;
    if (Math.round(time * 10) !== this._tt || k.finished !== this._clockDone) {
      this._tt = Math.round(time * 10); this._clockDone = k.finished;
      (this.trialTime || $.time).textContent = fmtTime(time);
      if (this.trialMark) {
        const laps = k.lapTimes, split = laps.length && time - k.lapStart < 4;
        const mark = split ? translate('Lap {lap} · {time}', { lap: laps.length, time: fmtTime(laps[laps.length - 1]) }) : this.trialTarget;
        if (mark !== this.trialMark.textContent) this.trialMark.textContent = mark;
      }
    }
    $.wrong.classList.toggle('show', k.wrongWayT > 1 && !k.finished);
    // split screen: another player has finished and time is running out to follow them (race.capT, #357)
    const capN = race.state === 'racing' && race.capT > 0 && race.capT <= CAP_COUNTDOWN && !k.finished ? Math.ceil(race.capT) : 0;
    if (capN !== this._capN) { this._capN = capN; if (capN) this.banner(String(capN), 'count cap', 900, 3); }   // the start countdown's look, in this pane's own callout slot
    $.ink.classList.toggle('show', k.inkT > 0);
    // Display settings can change while a race is paused. Refresh every pane on resume.
    if (this.lastSpeedUnit !== SPEED_UNIT) $.speed.lastElementChild.textContent = this.lastSpeedUnit = SPEED_UNIT;
    const speed = speedShown(k.speed); if (speed !== this.lastSpeed) $.speedN.textContent = this.lastSpeed = speed;   // each write makes a new piece of text and lays the page out again
    this.mapT -= dt; if (this.mapT <= 0 && !this.root.classList.contains('hud-nomap')) { this.mapT = 0.05; this._drawMap(); }
  }

  /** Place the HUD over its pane: rect is [x, y (from the bottom), w, h] in screen fractions. A pane edge inside the
      screen is not next to a notch or a rounded corner, so it drops that safe-area inset. */
  setRect(rect) {
    placePane(this.root, rect, true);
    this.root.classList.toggle('hud-solo', rect[2] === 1 && rect[3] === 1);
  }
  /** The shared field map's clearance at each corner, in CSS px (splitlayout.js hubClearance): that corner's readouts
      move along the seam to make way for it. Null or zeros when the hub is elsewhere. A pane that keeps its own
      minimap (Thiel's) keeps it in the corner, dropped below the hub with the speed under it: moved along the seam,
      the map would reach into the centre lane. down: the way below the hub, for the speed in a narrow pane. */
  setHub(c, keepsMap = false) {
    const v = { tl: c?.tl, tr: c?.tr, bl: c?.bl, br: c?.br, ty: 0, down: c?.tr && c.ty };
    if (keepsMap && v.tr) { v.ty = c.ty; v.tr = 0; }
    for (const k in v) this.root.style.setProperty('--hub-' + k, Math.round(v[k] || 0) + 'px');
  }
  setVisible(v) { this.root.classList.toggle('hidden', !v); }
  dispose() { this._bannerSize?.disconnect(); this.root.remove(); clearTimeout(this._bt); this._bNext = null; clearTimeout(this._wt); clearTimeout(this._kt); clearTimeout(this._ct); clearTimeout(this._warmT); }
}

/* The field for three or four players: one map of every kart, each player ringed in their color, and the race clock.
   Shared by everyone, so it sits outside any pane. In a split screen's empty cell (three players on a two-by-two grid)
   it is the board, with the running order beside the map. With no empty cell it is the hub: just the map and the
   clock, small, where the panes meet (splitlayout.js fieldHub), as Mario Kart puts its one map mid-screen. */
export class FieldBoard {
  constructor(parent, race, who = whoIs, panes = race.players) {
    this.panes = panes;
    this.race = race; this.t = 0; this.order = ''; this.clockT = -1; this.size = 0;
    const root = this.root = el('div', 'board hidden');
    const canvas = this.canvas = el('canvas', 'board-map');
    this.g = canvas.getContext('2d');
    this.faces = loadFaces(race.karts);
    this.clock = el('div', 'board-clock');
    const wrap = el('div', 'board-mapwrap'); wrap.append(canvas, this.clock);
    const list = el('ol', 'board-list');
    this.who = who;
    this.rows = new Map(race.karts.map(k => {
      const li = el('li'), rank = el('b'), img = el('img'), name = el('span');
      li.style.setProperty('--rc', hex(k.racer.color));
      img.src = k.racer.portrait; img.alt = '';
      li.append(rank, img, name); list.append(li);
      const row = { li, rank, name };
      this._label(row, k, who(k));
      return [k, row];
    }));
    const inner = el('div', 'board-in'); inner.append(wrap, list); root.append(inner); parent.appendChild(root);
    this._canvas(640, 1);
    this.update(0);
  }
  /** A local seat has a number and a controller. Friends sharing a screen use their room names and colors. */
  _label(row, k, driver) {
    row.driver = driver;
    const { li, name } = row;
    li.classList.toggle('me', driver.person);
    li.style.setProperty('--pc', driver.color);
    if (k.isPlayer && !k.human) {
      name.classList.toggle('board-local', driver.first.length > 15);
      const pn = `P${k.playerIndex + 1}`;
      name.textContent = driver.first === pn ? translate(k.racer.name) : driver.first;
      name.append(el('em', '', (driver.symbol ? `<i class="who-sym">${SYMBOLS[driver.symbol]}</i>` : '') + pn));
    } else {
      name.classList.toggle('board-friend', driver.person);
      name.innerHTML = nameHtml(driver, true);
    }
  }
  /** Draw the map at S x S; k thickens the line for a map shown small. */
  _canvas(S, k) {
    if (S === this.size) return;
    this.size = S; this.canvas.width = this.canvas.height = S;
    const base = mapBase(this.race.track, S, k); this.xy = base.xy; this.bg = base.bg; this.t = 0;
  }
  /** rect: the empty cell, or null when this layout has none. hub: where the panes meet (splitlayout.js fieldHub),
      used when there is no cell. */
  setRect(rect, hub = null) {
    this.rect = rect; this.hub = rect ? null : hub;
    const s = this.root.style, h = this.hub;
    this.root.classList.toggle('board-hub', !!h);
    for (const p of ['left', 'right', 'top', 'bottom', 'width', 'height']) s[p] = '';
    if (rect) { placePane(this.root, rect); this._canvas(640, 1); }
    else if (h) {
      const [l, t, r, b] = h.box, { W, H } = h;
      // a hub on a screen edge stays inside that edge's safe-area inset, as the HUD blocks it was measured against do
      if (h.kind === 'rows') s.right = `calc(var(--inset-r) + ${(W - r).toFixed(1)}px)`; else s.left = l.toFixed(1) + 'px';
      if (h.kind === 'columns') s.bottom = `calc(var(--inset-b) + ${(H - b).toFixed(1)}px)`; else s.top = t.toFixed(1) + 'px';
      s.width = (r - l).toFixed(1) + 'px'; s.height = (b - t).toFixed(1) + 'px';
      s.setProperty('--d', h.d + 'px'); s.setProperty('--clock', h.clock + 'px'); s.setProperty('--pill', h.pill + 'px');
      const S = Math.min(512, Math.round(h.d * Math.min(2, Math.max(1, devicePixelRatio || 1))));
      this._canvas(S, 1.6 * S / 640);
    }
    this._show();
  }
  setVisible(v) { this.visible = v; this._show(); }
  _show() { this.root.classList.toggle('hidden', !(this.rect || this.hub) || this.visible === false); }
  update(dt) {
    this.t -= dt; if (this.t > 0 || !(this.rect || this.hub)) return; this.t = 0.05;
    const race = this.race, order = race.order;
    // the race clock; once every player on this screen is home it stops on the last of their times
    const done = this.panes.length && this.panes.every(k => k.finished);
    const time = done ? Math.max(...this.panes.map(k => k.finishTime)) : race.time, tt = Math.round(time * 10);
    if (tt !== this.clockT) { this.clockT = tt; this.clock.textContent = fmtTime(time); }
    const sig = order.map(k => race.net && k.finished ? k.id + 'f' : k.id).join();
    if (sig !== this.order) { this.order = sig; order.forEach((k, i) => { const r = this.rows.get(k); if (r) { r.li.style.order = i; r.rank.textContent = race.net && k.finished ? '–' : i + 1; } }); }
    const S = this.size, g = this.g; g.clearRect(0, 0, S, S); g.drawImage(this.bg, 0, 0);
    // A local name can change with Screen Time as well.
    for (const k of race.humans || race.players) {
      const row = this.rows.get(k), driver = this.who(k);
      if (row.driver !== driver) this._label(row, k, driver);
    }
    // Rivals first, then players on top, leader last so the front of the race is never hidden.
    const marks = [...order].reverse().sort((a, b) => this.rows.get(a).driver.person - this.rows.get(b).driver.person);
    // the hub is small: rivals are dots in their color, players their face in a thick ring of their color (a dot when too small for a face)
    const hub = !!this.hub, px = hub ? S / this.hub.d : 1;
    for (const k of marks) {
      const [x, y] = this.xy(k.x, k.z), face = this.faces.get(k.racer.portrait), { person, color } = this.rows.get(k).driver;
      const hasFace = face?.complete && face.naturalWidth;
      if (hub) {
        const r = (person ? 0.055 : 0.034) * this.hub.d * px;
        if (person && hasFace && r >= 6.5 * px) { mapFace(g, face, x, y, r, color, 1.4 * px); continue; }
        g.fillStyle = '#12142b'; g.beginPath(); g.arc(x, y, r + 1.3 * px, 0, 7); g.fill();
        g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
        continue;
      }
      const r = person ? 24 : 17;
      if (hasFace) mapFace(g, face, x, y, r, person ? color : null);
      else { g.fillStyle = '#12142b'; g.beginPath(); g.arc(x, y, r * 0.75, 0, 7); g.fill(); g.fillStyle = color; g.beginPath(); g.arc(x, y, r * 0.55, 0, 7); g.fill(); }
    }
  }
  dispose() { this.root.remove(); }
}

