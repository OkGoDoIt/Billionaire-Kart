/* The admin's charts, as custom elements. Each one is given its data as a property (or as JSON in a
   <script type="application/json"> child, which is how a server-rendered page hands it over) and draws itself as
   SVG at whatever width it has. No library.

   <bk-trend>  figures over time: one line with a soft fill, or several lines; a gray line for the period before;
               a crosshair that reads every series at the pointer; and the same figures as a table underneath.
   <bk-spark>  a small line for a stat tile: values="3,5,4,8".
   <bk-stack>  a few series stacked into one column per period (who played each week: new, still here, back again),
               with the same tooltip and table.

   Anything on the page with a data-tip attribute ("Heading|12 visits|34% raced") gets the same tooltip on hover or tap.

   Colors come from the page's tokens (--accent, --s1 to --s6, --other, --grid, --muted, --panel), so light and
   dark are the page's own. */

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, ...kids) => {
  const e = tag === 'svg' || tag === 'path' || tag === 'line' || tag === 'circle' || tag === 'text' || tag === 'g' || tag === 'rect' ? document.createElementNS(NS, tag) : document.createElement(tag);
  for (const k in attrs) if (attrs[k] != null && attrs[k] !== false) e.setAttribute(k, attrs[k]);
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
  return e;
};
const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];
/** Round up to a number that reads well on an axis. */
function nice(max) {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max)), m = max / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}
export const fmt = {
  count: v => (v == null ? '—' : v >= 10000 ? (v / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : Math.round(v).toLocaleString('en-US')),
  percent: v => (v == null ? '—' : Math.round(v * 100) + '%'),
  place: v => (v == null ? '—' : v.toFixed(1)),
  duration: v => { if (v == null) return '—'; const s = Math.round(v); return s < 60 ? s + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : Math.floor(s / 3600) + ' h ' + Math.round(s % 3600 / 60) + ' min'; },
  clock: v => (v == null ? '—' : Math.floor(v / 60) + ':' + (v % 60).toFixed(2).padStart(5, '0')),
  one: v => (v == null ? '—' : v.toFixed(1)),
};

/* One tooltip for the page, moved to wherever a chart asks. */
let tip = null;
function showTip(x, y, build) {
  if (!tip) { tip = el('div', { class: 'bk-tip', role: 'status' }); document.body.append(tip); }
  tip.replaceChildren(...build()); tip.hidden = false;
  const r = tip.getBoundingClientRect(), pad = 12;
  let left = x + pad, top = y - r.height - pad;
  if (left + r.width > innerWidth - 4) left = x - r.width - pad;
  if (top < 4) top = y + pad;
  tip.style.left = Math.max(4, left) + 'px'; tip.style.top = top + 'px';
}
const hideTip = () => { if (tip) tip.hidden = true; };

/** Draws a chart again when there is another width to draw it for. Opening the table under it changes only its height. */
function onWidth(host) {
  let was = host.clientWidth;
  const watch = new ResizeObserver(() => { if (host.clientWidth !== was) { was = host.clientWidth; requestAnimationFrame(() => host.isConnected && host.draw()); } });
  watch.observe(host);
  return watch;
}
/** Puts a chart in its place. The table under it stays what it is for as long as the figures do: open, scrolled, and with the
    keyboard on it. A page that gets a scroll bar when the table opens is narrower, too. */
function place(host, data, picture, table) {
  if (host._tableOf === data && host._table.parentNode === host) {
    while (host.firstChild !== host._table) host.firstChild.remove();
    host._table.before(...picture);
    return;
  }
  host._tableOf = data; host._table = table();
  host.replaceChildren(...picture, host._table);
}

class Trend extends HTMLElement {
  connectedCallback() {
    if (!this._data) { const json = this.querySelector('script[type="application/json"]'); if (json) { try { this._data = JSON.parse(json.textContent); } catch { /* drawn empty */ } } }
    this.draw();
    this._ro = onWidth(this);
  }
  disconnectedCallback() { this._ro?.disconnect(); hideTip(); }
  /** { labels: [...], series: [{ name, values, muted? }], format: 'count' | 'percent' | 'duration' | 'place' } */
  set data(d) { this._data = d; if (this.isConnected) this.draw(); }
  get data() { return this._data; }

  draw() {
    const d = this._data; if (!d || !d.labels?.length) { this.replaceChildren(); return; }
    const f = fmt[d.format || 'count'], W = Math.max(260, this.clientWidth || 600), H = +this.getAttribute('height') || 220;
    const lines = d.series.filter(s => !s.muted), single = lines.length === 1, named = lines.length > 1 && lines.length <= 4;
    const endRoom = named ? Math.min(150, Math.max(70, ...lines.map(s => s.name.length * 6.6 + 18))) : 14;
    const m = { l: 40, r: endRoom, t: 10, b: 22 }, w = W - m.l - m.r, h = H - m.t - m.b, n = d.labels.length;
    const all = d.series.flatMap(s => s.values.filter(v => v != null));
    let top = d.format === 'percent' ? 1 : nice(Math.max(1, ...all));
    if ((d.format || 'count') === 'count' && top < 10 && top % 2) top++;   // whole things: the halfway mark is a whole number too
    const x = i => m.l + (n === 1 ? w / 2 : i / (n - 1) * w), y = v => m.t + h - v / top * h;
    const path = values => { let p = '', pen = false; values.forEach((v, i) => { if (v == null) { pen = false; return; } p += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; }); return p; };
    const color = (s, i) => (s.muted ? 'var(--other)' : single ? 'var(--accent)' : s.color || SERIES[i % SERIES.length]);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': d.title || 'Chart' });
    // grid and the axis's own figures: quiet, so the line is the loud thing
    for (const t of [0, 0.5, 1]) {
      svg.append(el('line', { x1: m.l, x2: m.l + w, y1: y(top * t), y2: y(top * t), class: t ? 'grid' : 'base' }));
      svg.append(el('text', { x: m.l - 8, y: y(top * t) + 4, class: 'tick', 'text-anchor': 'end' }, f(top * t)));
    }
    const marks = n <= 2 ? [0, n - 1] : [0, Math.floor((n - 1) / 2), n - 1];
    for (const i of new Set(marks)) svg.append(el('text', { x: x(i), y: H - 5, class: 'tick', 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, d.labels[i]));
    let li = 0;
    const ends = [];
    for (const s of d.series) {
      const c = color(s, s.muted ? 0 : li);
      if (single && !s.muted) svg.append(el('path', { d: `${path(s.values)}L${x(n - 1)} ${y(0)}L${x(0)} ${y(0)}Z`, fill: c, opacity: 0.1 }));
      svg.append(el('path', { d: path(s.values), fill: 'none', stroke: c, 'stroke-width': s.muted ? 1.5 : 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': s.muted ? '5 4' : null }));
      if (!s.muted) {
        const last = s.values.findLast?.(v => v != null) ?? s.values[n - 1];
        svg.append(el('circle', { cx: x(n - 1), cy: y(last ?? 0), r: 4, fill: c, stroke: 'var(--panel)', 'stroke-width': 2 }));
        ends.push({ name: s.name, y: y(last ?? 0), c });
        li++;
      }
    }
    // a few series are named where their lines end; labels that would sit on each other are spread apart
    if (named) {
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
      for (const e of ends) svg.append(el('text', { x: x(n - 1) + 10, y: e.y + 4, class: 'end' }, e.name));
    }
    const hair = el('line', { y1: m.t, y2: m.t + h, class: 'hair', visibility: 'hidden' }), dots = el('g');
    svg.append(hair, dots);
    const at = i => {
      hair.setAttribute('x1', x(i)); hair.setAttribute('x2', x(i)); hair.setAttribute('visibility', 'visible');
      dots.replaceChildren(...d.series.filter(s => s.values[i] != null).map((s, k) => el('circle', { cx: x(i), cy: y(s.values[i]), r: 4, fill: color(s, d.series.filter(z => !z.muted).indexOf(s)), stroke: 'var(--panel)', 'stroke-width': 2 })));
    };
    const read = i => [el('div', { class: 'bk-tip-head' }, d.labels[i]), ...[...d.series].sort((a, b) => (b.values[i] ?? -1) - (a.values[i] ?? -1)).map(s =>
      el('div', { class: 'bk-tip-row' }, el('i', { style: `background:${color(s, d.series.filter(z => !z.muted).indexOf(s))}` }), el('b', {}, f(s.values[i])), el('span', {}, s.name)))];
    const move = ev => {
      const box = svg.getBoundingClientRect(), px = (ev.clientX - box.left) / box.width * W;
      const i = Math.max(0, Math.min(n - 1, Math.round((px - m.l) / (w || 1) * (n - 1))));
      this._i = i; at(i); showTip(ev.clientX, ev.clientY, () => read(i));
    };
    // a finger lifting is not the reader leaving: what was tapped stays up until the page is tapped elsewhere or scrolled
    const leave = ev => { if (ev?.pointerType === 'touch') return; hair.setAttribute('visibility', 'hidden'); dots.replaceChildren(); hideTip(); };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move); svg.addEventListener('pointerleave', leave);
    // the keyboard reads the same figures: arrows walk the days
    svg.setAttribute('tabindex', '0');
    svg.addEventListener('keydown', ev => {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
      ev.preventDefault();
      const i = this._i = Math.max(0, Math.min(n - 1, (this._i ?? n - 1) + (ev.key === 'ArrowLeft' ? -1 : 1))), box = svg.getBoundingClientRect();
      at(i); showTip(box.left + x(i) / W * box.width, box.top + m.t, () => read(i));
    });
    svg.addEventListener('blur', leave);

    const legend = lines.length > 1 || d.series.some(s => s.muted) ? el('div', { class: 'bk-legend' }, d.series.map(s =>
      el('span', {}, el('i', { class: s.muted ? 'dash' : '', style: `background:${color(s, lines.indexOf(s))}` }), s.name))) : null;
    const table = () => el('details', { class: 'bk-table' }, el('summary', {}, 'Show as a table'),
      el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, ''), d.series.map(s => el('th', { class: 'num' }, s.name)))),
        el('tbody', {}, d.labels.map((label, i) => el('tr', {}, el('td', {}, label), d.series.map(s => el('td', { class: 'num' }, f(s.values[i])))))))));
    place(this, d, [legend, svg].filter(Boolean), table);
  }
}

class Spark extends HTMLElement {
  static observedAttributes = ['values'];
  connectedCallback() { this.draw(); }
  attributeChangedCallback() { if (this.isConnected) this.draw(); }
  draw() {
    const v = (this.getAttribute('values') || '').split(',').map(Number).filter(Number.isFinite);
    if (v.length < 2) { this.replaceChildren(); return; }
    const W = 120, H = 32, top = Math.max(1e-9, ...v), x = i => 3 + i / (v.length - 1) * (W - 8), y = a => H - 4 - a / top * (H - 9);
    const p = v.map((a, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(a).toFixed(1)}`).join('');
    this.replaceChildren(el('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
      el('path', { d: `${p}L${x(v.length - 1)} ${H}L${x(0)} ${H}Z`, fill: 'var(--accent)', opacity: 0.1 }),
      el('path', { d: p, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 1.75, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' })));
  }
}

class Stack extends HTMLElement {
  connectedCallback() {
    if (!this._data) { const json = this.querySelector('script[type="application/json"]'); if (json) { try { this._data = JSON.parse(json.textContent); } catch { /* drawn empty */ } } }
    this.draw();
    this._ro = onWidth(this);
  }
  disconnectedCallback() { this._ro?.disconnect(); hideTip(); }
  /** { labels: [...], series: [{ name, values }] }: counts, stacked in the order given, bottom first */
  set data(d) { this._data = d; if (this.isConnected) this.draw(); }

  draw() {
    const d = this._data; if (!d || !d.labels?.length) { this.replaceChildren(); return; }
    const W = Math.max(260, this.clientWidth || 600), H = +this.getAttribute('height') || 220, n = d.labels.length;
    const m = { l: 40, r: 8, t: 10, b: 22 }, w = W - m.l - m.r, h = H - m.t - m.b;
    const totals = d.labels.map((_, i) => d.series.reduce((a, s) => a + (s.values[i] || 0), 0));
    let top = nice(Math.max(1, ...totals)); if (top < 10 && top % 2) top++;
    const slot = w / n, bar = Math.max(4, Math.min(44, slot * 0.7)), x = i => m.l + slot * i + (slot - bar) / 2, y = v => m.t + h - v / top * h;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': d.title || 'Chart' });
    for (const t of [0, 0.5, 1]) {
      svg.append(el('line', { x1: m.l, x2: m.l + w, y1: y(top * t), y2: y(top * t), class: t ? 'grid' : 'base' }));
      svg.append(el('text', { x: m.l - 8, y: y(top * t) + 4, class: 'tick', 'text-anchor': 'end' }, fmt.count(top * t)));
    }
    // the axis names a few columns by their date alone; the tooltip has each one's full name
    const short = s => String(s).replace(/^Week of /, ''), room = Math.max(2, Math.floor(w / 70));
    const marks = n <= room ? d.labels.map((_, i) => i) : n <= 2 || room < 3 ? [0, n - 1] : [0, Math.floor((n - 1) / 2), n - 1];
    for (const i of new Set(marks)) svg.append(el('text', { x: x(i) + bar / 2, y: H - 5, class: 'tick', 'text-anchor': 'middle' }, short(d.labels[i])));
    const cols = [];
    d.labels.forEach((label, i) => {
      const g = el('g'); let base = 0;
      const live = d.series.map((s, k) => ({ k, v: s.values[i] || 0 })).filter(p => p.v > 0);
      live.forEach((p, j) => {
        // a 2px gap of the surface between segments; the top one's outer corners are rounded
        const y1 = y(base + p.v), y0 = y(base) - (j ? 2 : 0), hh = Math.max(1, y0 - y1), r = j === live.length - 1 ? Math.min(4, hh, bar / 2) : 0;
        g.append(el('path', { d: `M${x(i)} ${y0}V${y1 + r}q0 ${-r} ${r} ${-r}H${x(i) + bar - r}q${r} 0 ${r} ${r}V${y0}Z`, fill: SERIES[p.k % SERIES.length] }));
        base += p.v;
      });
      const hit = el('rect', { x: m.l + slot * i, y: m.t, width: slot, height: h, fill: 'transparent' });
      const read = () => [el('div', { class: 'bk-tip-head' }, label), ...d.series.map((s, k) => el('div', { class: 'bk-tip-row' }, el('i', { style: `background:${SERIES[k % SERIES.length]};height:10px;border-radius:2px` }), el('b', {}, fmt.count(s.values[i] || 0)), el('span', {}, s.name))),
        el('div', { class: 'bk-tip-row' }, el('i', {}), el('b', {}, fmt.count(totals[i])), el('span', {}, 'In all'))];
      const show = ev => { g.setAttribute('opacity', '0.82'); showTip(ev.clientX, ev.clientY, read); };
      hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show);
      hit.addEventListener('pointerleave', ev => { g.removeAttribute('opacity'); if (ev.pointerType !== 'touch') hideTip(); });
      cols.push(g, hit);
    });
    svg.append(...cols.filter(c => c.tagName === 'g'), ...cols.filter(c => c.tagName === 'rect'));
    const legend = el('div', { class: 'bk-legend' }, d.series.map((s, k) => el('span', {}, el('i', { class: 'box', style: `background:${SERIES[k % SERIES.length]}` }), s.name)));
    const table = () => el('details', { class: 'bk-table' }, el('summary', {}, 'Show as a table'),
      el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, ''), d.series.map(s => el('th', { class: 'num' }, s.name)), el('th', { class: 'num' }, 'In all'))),
        el('tbody', {}, d.labels.map((label, i) => el('tr', {}, el('td', {}, label), d.series.map(s => el('td', { class: 'num' }, fmt.count(s.values[i] || 0))), el('td', { class: 'num' }, fmt.count(totals[i]))))))));
    place(this, d, [legend, svg], table);
  }
}

/* The page's own marks (a cohort's cell, an hour's square, a bar) say what they are on hover or tap. */
const tipOf = ev => ev.target instanceof Element ? ev.target.closest('[data-tip]') : null;
let marked = false;   // the tooltip is up for one of these marks (a chart's own tooltip is the chart's to take down)
const tipFrom = ev => {
  const t = tipOf(ev);
  if (!t) { if (marked) { hideTip(); marked = false; } return; }
  const [head, ...rows] = t.dataset.tip.split('|');
  marked = true;
  showTip(ev.clientX, ev.clientY, () => [el('div', { class: 'bk-tip-head' }, head), ...rows.map(r => el('div', {}, r))]);
};
document.addEventListener('pointermove', ev => { if (ev.pointerType === 'mouse') tipFrom(ev); });
document.addEventListener('pointerdown', ev => { tipFrom(ev); if (!tipOf(ev) && !(ev.target instanceof Element && ev.target.closest('bk-trend, bk-stack'))) hideTip(); });
document.addEventListener('scroll', () => { hideTip(); marked = false; }, true);

/* On a narrow screen the sections scroll sideways: begin with the open one in sight. */
for (const row of document.querySelectorAll('.views, .tabs')) { const on = row.querySelector('.on'); if (on && row.scrollWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2; }

/* A form of choices that shows its answer as soon as one is changed (its button is for a page without scripts). */
for (const form of document.querySelectorAll('form[data-submit]')) {
  form.classList.add('live');
  form.addEventListener('change', () => {
    for (const field of form.elements) if (field.type !== 'hidden' && field.name && !field.value) field.disabled = true;   // an empty choice stays out of the address
    form.requestSubmit();
  });
}

customElements.define('bk-stack', Stack);
customElements.define('bk-trend', Trend);
customElements.define('bk-spark', Spark);

// Ticking people in the People list: from the second on, a bar offers to combine them.
const ticked = form => { const n = form.querySelectorAll('input[name=who]:checked').length, bar = form.querySelector('.combine-bar'); bar.hidden = n < 2; bar.querySelector('button').textContent = `Combine these ${n}`; };
for (const form of document.querySelectorAll('form.combine')) { form.addEventListener('change', () => ticked(form)); ticked(form); }   // a page gone back to may have kept its ticks
addEventListener('pageshow', () => document.querySelectorAll('form.combine').forEach(ticked));

// Choosing the opposite axis swaps the two instead of comparing a field to itself.
for (const form of document.querySelectorAll('form[data-pivot]')) {
  const { rows, cols } = form.elements;
  for (const [axis, other] of [[rows, cols], [cols, rows]]) {
    axis.addEventListener('change', () => {
      if (axis.value === other.value) other.value = axis.dataset.previous;
      other.dataset.previous = other.value;
      axis.dataset.previous = axis.value;
    });
    axis.dataset.previous = axis.value;
  }
}
