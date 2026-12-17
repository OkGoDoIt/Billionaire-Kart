/* The small symbols for who is driving: what a player on this screen holds (drawn in join.js), a person somewhere else,
   and a computer driver. One drawing for the page (SYMBOLS[id], which takes the text's color) and for a canvas. */
import { KINDS } from './join.js';

const svg = inner => `<svg viewBox="0 0 20 20" aria-hidden="true">${inner}</svg>`;
export const SYMBOLS = {
  ...KINDS,
  person: svg('<circle cx="10" cy="5.6" r="4.4" fill="currentColor"/><path d="M1.8 18.6c0-4.7 3.4-7.3 8.2-7.3s8.2 2.6 8.2 7.3z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>'),
  robot: svg('<path d="M10 2v4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><rect x="2.1" y="6" width="15.8" height="12.2" rx="3.4" fill="none" stroke="currentColor" stroke-width="2.8"/><circle cx="7" cy="12.1" r="1.9" fill="currentColor"/><circle cx="13" cy="12.1" r="1.9" fill="currentColor"/>'),
};

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Somebody's name for a line of text, with their symbol before it when they have one (who: src/game/who.js). second: with the other name after it, small. */
export const nameHtml = (who, second = false) => `<span class="who-name">${who.symbol ? `<i class="who-sym">${SYMBOLS[who.symbol]}</i>` : ''}${esc(who.first)}</span>${second && who.second ? ` <small>${esc(who.second)}</small>` : ''}`;

const read = new Map();   // a symbol's shapes as canvas paths, read from its drawing once
function shapes(id) {
  if (read.has(id)) return read.get(id);
  const t = document.createElement('template'); t.innerHTML = SYMBOLS[id];
  const el = t.content.firstElementChild, n = (e, k) => +e.getAttribute(k), [, , w, h] = el.getAttribute('viewBox').split(' ').map(Number);
  const list = [...el.children].map(e => {
    const path = new Path2D(e.tagName === 'path' ? e.getAttribute('d') : undefined);
    if (e.tagName === 'rect') path.roundRect(n(e, 'x'), n(e, 'y'), n(e, 'width'), n(e, 'height'), n(e, 'rx'));
    if (e.tagName === 'circle') path.arc(n(e, 'cx'), n(e, 'cy'), n(e, 'r'), 0, 7);
    return { path, fill: e.getAttribute('fill') === 'currentColor', line: n(e, 'stroke-width') };
  });
  read.set(id, { w, h, list }); return read.get(id);
}
/** How wide a symbol is at height h. */
export const symbolWidth = (id, h) => { const s = shapes(id); return h * s.w / s.h; };
/** Draw one with its left top corner at x, y. edge: a line of that color and width around it, to stand on any picture. */
export function drawSymbol(g, id, x, y, h, color, edge = null, width = 0) {
  const s = shapes(id), k = h / s.h;
  g.save(); g.translate(x, y); g.scale(k, k); g.lineCap = g.lineJoin = 'round';
  for (const under of edge ? [true, false] : [false]) {
    g.strokeStyle = g.fillStyle = under ? edge : color;
    for (const { path, fill, line } of s.list) {
      const w = line + (under ? 2 * width / k : 0);
      if (fill) g.fill(path);
      if (w) { g.lineWidth = w; g.stroke(path); }
    }
  }
  g.restore();
}
