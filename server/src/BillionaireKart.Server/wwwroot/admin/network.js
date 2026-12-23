/* The admin's pictures of people, as custom elements. Each is handed its data as JSON in a <script> child.

   <bk-network>  who knows whom: a dot for each person, a line for each tie, close people near each other. A slider
                 (and Play) goes back to how it looked on any day. A tap on a person says who they are and dims the rest.
   <bk-chains>   who told whom: each person on the day they first came, joined to whoever brought them, so a chain of
                 friends telling friends reads from left to right.

   Data: { people: [{ id, name, code, url, group, size, first, last, sub, root? }], ties: [{ a, b, close, kind, at, why }], groups: n }
   Colors are the page's tokens. Everything shown here is also in the tables beside it. */

const NS = 'http://www.w3.org/2000/svg', SVG = new Set(['svg', 'path', 'line', 'circle', 'text', 'g', 'rect', 'defs', 'marker']);
const el = (tag, attrs = {}, ...kids) => {
  const e = SVG.has(tag) ? document.createElementNS(NS, tag) : document.createElement(tag);
  for (const k in attrs) if (attrs[k] != null && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
  return e;
};
const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];   // the six biggest groups; everyone else is gray
const colorOf = p => (p.group >= 0 && p.group < COLORS.length ? COLORS[p.group] : 'var(--other)');
const DAY = 86400000, ZONE = document.documentElement.dataset.zone;   // the owner's clock, as in every date the server writes
const dateOf = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: ZONE });
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pen = document.createElement('canvas').getContext('2d');
const widthOf = (text, px) => { pen.font = `600 ${px}px ${getComputedStyle(document.body).fontFamily}`; return pen.measureText(text).width; };
const read = host => { try { return JSON.parse(host.querySelector('script[type="application/json"]').textContent); } catch { return null; } };

class NetworkMap extends HTMLElement {
  connectedCallback() {
    this.data ||= read(this); if (!this.data?.people.length) return;
    this.byId = new Map(this.data.people.map(p => [p.id, p]));
    this.ties = this.data.ties.filter(t => this.byId.has(t.a) && this.byId.has(t.b)).map(t => ({ ...t, A: this.byId.get(t.a), B: this.byId.get(t.b) }));
    for (const p of this.data.people) p.near = new Set([p.id]);
    for (const t of this.ties) { t.A.near.add(t.b); t.B.near.add(t.a); }
    // drawn at its real size, so names and dots are as large on a phone as on a desk
    this._ro = new ResizeObserver(() => {
      const w = Math.round(this.clientWidth); if (!w || w === this.W) return;
      const full = +this.getAttribute('height') || 620; this.W = w; this.H = Math.round(Math.min(full, Math.max(340, w * 0.95)));
      clearInterval(this.timer); this.chosen = this.lit = null; this.settle(); this.build();
    });
    this._ro.observe(this);
  }
  disconnectedCallback() { this._ro?.disconnect(); clearInterval(this.timer); }

  /** Where everybody stands: ties pull, people push each other away, groups keep together. Worked out once, the same way every time. */
  settle() {
    const P = this.data.people, n = P.length, { W, H } = this, k0 = Math.sqrt(W * H / 620000), small = Math.max(0.55, Math.min(1, k0)), gold = Math.PI * (3 - Math.sqrt(5));
    const groups = new Map(); P.forEach(p => { const g = p.group < 0 ? 'x' : p.group; groups.set(g, (groups.get(g) || 0) + 1); });
    const centers = new Map([...groups.keys()].map((g, i) => { const r = Math.sqrt((i + 0.5) / groups.size) * 0.4, a = i * gold; return [g, [W / 2 + Math.cos(a) * r * W, H / 2 + Math.sin(a) * r * H]]; }));
    P.forEach((p, i) => { const [cx, cy] = centers.get(p.group < 0 ? 'x' : p.group), r = 12 * k0 * Math.sqrt(i % 40), a = i * gold; p.x = cx + Math.cos(a) * r; p.y = cy + Math.sin(a) * r; p.r = (5 + 13 * Math.sqrt(p.size || 0)) * small; p.vx = p.vy = 0; });
    const space = Math.sqrt(W * H / Math.max(1, n)), rounds = n > 180 ? 260 : 420;
    for (let k = 0; k < rounds; k++) {
      const heat = 1 - k / rounds;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = P[i], b = P[j]; let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy || 0.01; if (d2 > 90000 * k0 * k0) continue;
        const d = Math.sqrt(d2), push = Math.min(6, space * space * 0.055 / d2 * (a.group === b.group ? 1 : 1.7)) + (d < a.r + b.r + 5 ? 1.6 : 0);
        dx = dx / d * push; dy = dy / d * push; a.vx += dx; a.vy += dy; b.vx -= dx; b.vy -= dy;
      }
      for (const t of this.ties) { const dx = t.B.x - t.A.x, dy = t.B.y - t.A.y, d = Math.hypot(dx, dy) || 1, want = (46 + (100 - t.close) * 0.75) * k0, f = (d - want) / d * (0.025 + t.close * 0.0007); t.A.vx += dx * f; t.A.vy += dy * f; t.B.vx -= dx * f; t.B.vy -= dy * f; }
      for (const p of P) { p.vx += (W / 2 - p.x) * 0.0035; p.vy += (H / 2 - p.y) * 0.0055; const v = Math.hypot(p.vx, p.vy), most = (3 + 22 * heat) * k0; if (v > most) { p.vx *= most / v; p.vy *= most / v; } p.x += p.vx; p.y += p.vy; p.vx *= 0.62; p.vy *= 0.62; }
    }
    // fill the frame, whatever shape it came out
    const m = Math.min(34, W * 0.06), xs = P.map(p => p.x), ys = P.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), fx = (W - 2 * m) / Math.max(1, x1 - x0), fy = (H - 2 * m) / Math.max(1, y1 - y0), s = Math.min(fx, fy, 2.2), sx = Math.min(fx, s * 1.5), sy = Math.min(fy, s * 1.5);
    for (const p of P) { p.x = W / 2 + (p.x - (x0 + x1) / 2) * sx; p.y = H / 2 + (p.y - (y0 + y1) / 2) * sy; }
  }

  build() {
    const { W, H } = this, P = this.data.people;
    const lines = el('g', { class: 'ties' }), dots = el('g', { class: 'people' }), names = el('g', { class: 'names' });
    for (const t of this.ties) {
      t.el = el('line', { x1: t.A.x, y1: t.A.y, x2: t.B.x, y2: t.B.y, class: 'tie ' + t.kind, 'stroke-width': (0.8 + t.close / 100 * 6).toFixed(2), style: t.A.group === t.B.group && t.A.group >= 0 ? `stroke:${colorOf(t.A)}` : null });
      lines.append(t.el);
    }
    for (const p of P) {
      p.el = el('circle', { cx: p.x, cy: p.y, r: p.r, fill: colorOf(p), class: 'person', tabindex: 0, role: 'button', 'aria-label': p.name });
      p.el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.pick(p); } });
      p.el.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && !this.chosen) this.light(p); });
      p.el.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !this.chosen) this.light(null); });
      dots.append(p.el);
      p.wide = widthOf(p.name, 14); p.label = el('text', { 'text-anchor': 'middle', class: 'name' }, p.name);
      names.append(p.label);
    }
    this.svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': this.getAttribute('label') || 'Who knows whom' }, el('g', { class: 'all' }, lines, dots, names));
    this.names = names; this.k = 1;
    // a tap takes whoever is nearest, as the dots are smaller than a finger
    this.svg.addEventListener('click', e => {
      if (this.dragged) { this.dragged = false; return; }
      const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(this.svg.querySelector('.all').getScreenCTM().inverse());
      let best = null, near = 22 / this.k; for (const p of P) { if (p.here === false) continue; const d = Math.hypot(p.x - at.x, p.y - at.y) - p.r; if (d < near) { near = d; best = p; } }
      this.pick(best);
    });
    this.card = el('div', { class: 'net-card', hidden: true, 'aria-live': 'polite' });
    const kids = [el('div', { class: 'net-stage' }, this.svg, this.zoom(), this.card)];
    const from = Math.min(...P.map(p => p.first)), to = Math.max(...P.map(p => p.last), ...this.ties.map(t => t.at)), days = Math.max(1, Math.ceil((to - from) / DAY));
    if (!this.hasAttribute('still') && days > 2) kids.push(this.timeline(from, days));
    this.replaceChildren(...kids); this.say();
  }

  /** The names that show: the person picked and whoever they know, or else those who matter most. Each goes under, over, or beside
      its dot, wherever it covers no other name; one with no room is left out, and a tap on its dot still says it. */
  say() {
    const p = this.lit, here = q => q.here !== false, k = this.k, size = 14 / k, high = 16 / k;
    const order = p ? [p, ...this.ties.filter(t => t.A === p || t.B === p).sort((a, b) => b.close - a.close).map(t => (t.A === p ? t.B : t.A))].filter(here) : [...this.data.people].filter(here).sort((a, b) => !!b.mine - !!a.mine || (b.size || 0) - (a.size || 0)).slice(0, this.W < 620 ? 6 : 14);
    this.names.style.fontSize = size + 'px'; this.names.style.strokeWidth = 4 / k + 'px';
    const taken = k > 1 ? [] : [{ x: this.W - 46, y: this.H - 92, w: 46, h: 92 }], shown = new Set(), hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const dots = order.slice(0, p ? 1 : 8).map(q => ({ q, x: q.x - q.r, y: q.y - q.r, w: 2 * q.r, h: 2 * q.r }));
    for (const q of new Set(order)) {
      const w = q.wide / k + 4 / k, gap = q.r + 3 / k;
      const spots = [[q.x - w / 2, q.y + gap], [q.x - w / 2, q.y - gap - high], [q.x + gap, q.y - high / 2], [q.x - gap - w, q.y - high / 2]].map(([x, y]) => ({ x: Math.max(2, Math.min(this.W - w - 2, x)), y, w, h: high }));
      const spot = spots.find(b => b.y > 0 && b.y + b.h < this.H && !taken.some(t => hits(t, b)) && !dots.some(d => d.q !== q && hits(d, b))) || (q === p ? spots[0] : null);
      if (!spot) continue;
      taken.push(spot); shown.add(q); q.label.setAttribute('x', spot.x + w / 2); q.label.setAttribute('y', spot.y + high * 0.8);
    }
    for (const q of this.data.people) q.label.classList.toggle('on', shown.has(q));
  }

  /** Closer and back, and dragging while close. */
  zoom() {
    let k = 1, x = 0, y = 0, drag = null; const all = this.svg.querySelector('.all'), { W, H } = this;
    const set = () => { x = Math.min(0, Math.max(W - W * k, x)); y = Math.min(0, Math.max(H - H * k, y)); all.setAttribute('transform', `translate(${x} ${y}) scale(${k})`); this.svg.classList.toggle('close', k > 1); out.disabled = k <= 1; into.disabled = k >= 5; if (this.k !== k) { this.k = k; this.say(); } };
    const by = f => { const to = Math.max(1, Math.min(5, k * f)), c = this.chosen, cx = c ? c.x : (W / 2 - x) / k, cy = c ? c.y : (H / 2 - y) / k; k = to; x = W / 2 - cx * k; y = H / 2 - cy * k; set(); };
    const into = el('button', { type: 'button', class: 'quiet', 'aria-label': 'Closer' }, '+'), out = el('button', { type: 'button', class: 'quiet', 'aria-label': 'Farther', disabled: true }, '−');
    into.onclick = () => by(1.6); out.onclick = () => by(1 / 1.6);
    this.svg.addEventListener('pointerdown', e => { this.dragged = false; if (k > 1) drag = { px: e.clientX, py: e.clientY, x, y, id: e.pointerId }; });
    this.svg.addEventListener('pointermove', e => { if (!drag) return; const s = W / this.svg.getBoundingClientRect().width; if (Math.hypot(e.clientX - drag.px, e.clientY - drag.py) > 4 && !this.svg.hasPointerCapture(drag.id)) { this.svg.setPointerCapture(drag.id); this.dragged = true; } x = drag.x + (e.clientX - drag.px) * s; y = drag.y + (e.clientY - drag.py) * s; set(); });
    for (const ev of ['pointerup', 'pointercancel']) this.svg.addEventListener(ev, () => { drag = null; });
    return el('div', { class: 'net-zoom' }, into, out);
  }

  timeline(from, days) {
    const range = el('input', { type: 'range', min: 0, max: days, value: days, 'aria-label': 'Day' }), say = el('output', {}), play = el('button', { type: 'button', class: 'quiet' }, 'Watch it grow');
    const show = () => {
      const day = from + range.value * DAY, all = +range.value >= days; let here = 0, knots = 0;
      for (const p of this.data.people) { p.here = all || p.first <= day; here += p.here; p.el.classList.toggle('gone', !p.here); }
      for (const t of this.ties) { t.here = all || (t.at <= day && t.A.here && t.B.here); knots += t.here; t.el.classList.toggle('gone', !t.here); }
      say.textContent = `${dateOf(Math.min(day, Date.now()))}: ${here} ${here === 1 ? 'person' : 'people'}, ${knots} ${knots === 1 ? 'tie' : 'ties'}`;
      if (this.chosen?.here === false) this.pick(null); else if (this.isConnected && this.names) this.say();
    };
    const stop = () => { clearInterval(this.timer); this.timer = 0; play.textContent = 'Watch it grow'; };
    play.onclick = () => {
      if (this.timer) return stop();
      if (+range.value >= days) range.value = 0;
      play.textContent = 'Pause'; const step = Math.max(1, days / 160);
      this.timer = setInterval(() => { range.value = Math.min(days, +range.value + Math.ceil(step)); show(); if (+range.value >= days) stop(); }, calm ? 250 : 70);
      show();
    };
    range.addEventListener('input', () => { stop(); show(); });
    show();
    return el('div', { class: 'net-time' }, play, range, say);
  }

  light(p) {
    this.lit = p; this.svg.classList.toggle('lit', !!p);
    for (const q of this.data.people) { const on = !!p && p.near.has(q.id); q.el.classList.toggle('on', on); }
    for (const t of this.ties) t.el.classList.toggle('on', !!p && (t.A === p || t.B === p));
    this.say();
  }
  pick(p) {
    this.chosen = p && p !== this.chosen ? p : null; p = this.chosen; this.light(p); this.card.hidden = !p;
    if (!p) return;
    const mine = this.ties.filter(t => t.A === p || t.B === p).sort((a, b) => b.close - a.close);
    this.card.replaceChildren(el('button', { type: 'button', class: 'net-x', 'aria-label': 'Close' }, '✕'), el('h3', {}, el('i', { style: `background:${colorOf(p)}` }), p.name), el('p', { class: 'sub' }, p.sub),
      mine.length ? el('ul', {}, mine.slice(0, 5).map(t => { const o = t.A === p ? t.B : t.A, b = el('button', { type: 'button' }, o.name); b.onclick = () => this.pick(o); return el('li', {}, b, el('span', { class: 'meter', title: t.why }, el('i', { style: `width:${Math.max(3, t.close)}%` }))); })) : null,
      mine.length > 5 ? el('p', { class: 'sub' }, `And ${mine.length - 5} more.`) : null, el('a', { href: p.url }, 'Open their page'));
    this.card.firstChild.onclick = () => this.pick(p);
  }
}

class Chains extends HTMLElement {
  connectedCallback() {
    this.data ||= read(this); if (!this.data?.people.length) return;
    this._ro = new ResizeObserver(() => { const w = this.clientWidth; if (w && w !== this._w) { this._w = w; this.draw(); } }); this._ro.observe(this);
  }
  disconnectedCallback() { this._ro?.disconnect(); }

  draw() {
    const P = this.data.people, byId = new Map(P.map(p => [p.id, p])), kids = new Map(), W = this._w, ROW = 25, narrow = W < 620;
    for (const p of P) if (p.by && byId.has(p.by)) { if (!kids.has(p.by)) kids.set(p.by, []); kids.get(p.by).push(p); }
    const roots = P.filter(p => !p.by || !byId.has(p.by)), rows = [];
    // each person has a row of their own, under whoever brought them, so no name ever sits on another
    const place = (p, depth) => { p.row = rows.length; p.depth = depth; rows.push(p); for (const k of (kids.get(p.id) || []).sort((a, b) => a.first - b.first)) place(k, depth + 1); };
    roots.forEach((r, i) => { if (i) rows.push(null); place(r, 0); });
    const names = 14 + Math.max(...P.map(p => widthOf(p.name, 13))), from = Math.min(...P.map(p => p.first)), to = Math.max(...P.map(p => p.first)), marks = narrow ? 2 : 5, span = Math.max(DAY * (marks - 1), to - from);
    const left = 12, right = W - names - 10, x = t => left + (t - from) / span * (right - left), y = r => 34 + r * ROW, H = 34 + rows.length * ROW;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'group', 'aria-label': 'Who told whom, from left to right' });
    for (let i = 0; i < marks; i++) {
      const t = from + span * i / (marks - 1);
      svg.append(el('line', { x1: x(t), x2: x(t), y1: 24, y2: H, class: 'grid' }), el('text', { x: x(t), y: 14, class: 'tick', 'text-anchor': i === 0 ? 'start' : i === marks - 1 ? 'end' : 'middle' }, new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: ZONE })));
    }
    const paths = el('g'), dots = el('g');
    for (const p of rows) {
      if (!p) continue;
      const c = colorOf(p), px = x(p.first), py = y(p.row), parent = p.by && byId.get(p.by);
      if (parent) {
        const qx = x(parent.first), qy = y(parent.row), bend = Math.max(10, Math.min(60, (px - qx) * 0.6));
        paths.append(el('path', { d: `M${qx} ${qy}C${qx} ${py} ${px - bend} ${py} ${px} ${py}`, class: 'told ' + p.how, style: `stroke:${c}` }));
      }
      const r = p.reach ? Math.min(11, 5 + Math.sqrt(p.reach) * 1.4) : 5;
      const link = document.createElementNS(NS, 'a'); link.setAttribute('href', p.url); link.setAttribute('class', 'leaf'); link.dataset.tip = `${p.name}|First came ${dateOf(p.first)}|${p.sub}`;
      link.append(el('rect', { x: px - 12, y: py - ROW / 2, width: W - px + 12, height: ROW, fill: 'transparent' }), el('line', { x1: px + r + 4, x2: right + 6, y1: py, y2: py, class: 'lead' }),
        el('circle', { cx: px, cy: py, r, fill: p.stayed ? c : 'var(--panel)', stroke: c, 'stroke-width': 2.5 }), el('text', { x: right + 10, y: py + 4.5, class: 'who' + (p.reach ? ' big' : '') }, p.name));
      dots.append(link);
    }
    svg.append(paths, dots);
    this.replaceChildren(svg);
  }
}

customElements.define('bk-network', NetworkMap);
customElements.define('bk-chains', Chains);
