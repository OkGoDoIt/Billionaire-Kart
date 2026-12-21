import { t } from '../i18n/index.js';
/* The small symbols for who is driving: what a player on this screen holds, a person somewhere else,
   and a computer driver. One drawing for the page (SYMBOLS[id], which takes the text's color) and for a canvas. */
const wideSvg = inner => `<svg viewBox="0 0 30 20" aria-hidden="true">${inner}</svg>`;
/** What a player holds, drawn. */
export const KINDS = {
  phone: wideSvg('<rect x="1.8" y="1.8" width="26.4" height="16.4" rx="4" fill="none" stroke="currentColor" stroke-width="3.4"/><path d="M23.4 8v4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'),
  pad: wideSvg('<path d="M8.4 2.2h13.2c3 0 4.6 1.8 5.3 4.6l1.4 6.4c.5 2.4-.5 4.2-2.4 4.6-1.6.3-2.9-.4-3.8-2l-1.4-2.4H9.3l-1.4 2.4c-.9 1.6-2.2 2.3-3.8 2-1.9-.4-2.9-2.2-2.4-4.6l1.4-6.4c.7-2.8 2.3-4.6 5.3-4.6z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><circle cx="9.6" cy="8" r="2" fill="currentColor"/><circle cx="20.6" cy="8" r="2" fill="currentColor"/>'),
  kb: wideSvg('<rect x="1.8" y="2.8" width="26.4" height="14.4" rx="3" fill="none" stroke="currentColor" stroke-width="3"/><path d="M7.5 7.5h.1M12.5 7.5h.1M17.5 7.5h.1M22.5 7.5h.1M10 12.5h10" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>'),
};

const svg = inner => `<svg viewBox="0 0 20 20" aria-hidden="true">${inner}</svg>`;
export const SYMBOLS = {
  ...KINDS,
  person: svg('<circle cx="10" cy="5.6" r="4.4" fill="currentColor"/><path d="M1.8 18.6c0-4.7 3.4-7.3 8.2-7.3s8.2 2.6 8.2 7.3z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>'),
  robot: svg('<path d="M10 2v4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><rect x="2.1" y="6" width="15.8" height="12.2" rx="3.4" fill="none" stroke="currentColor" stroke-width="2.8"/><circle cx="7" cy="12.1" r="1.9" fill="currentColor"/><circle cx="13" cy="12.1" r="1.9" fill="currentColor"/>'),
};

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Somebody's name for a line of text, with their symbol before it when they have one (who: src/game/who.js). second: with the other name after it, small. */
export const nameHtml = (who, second = false) => `<span class="who-name">${who.symbol ? `<i class="who-sym">${SYMBOLS[who.symbol]}</i>` : ''}${esc(who.first)}</span>${second && who.second ? ` <small>${esc(who.second)}</small>` : ''}`;

// Only the game's name renderer may emit markup. Escape the translated copy
// and item separately so neither it nor a player's name can add HTML or slots.
export function feedLine(source, who, item) {
  return esc(t(source)).replace(/\{(name|item)\}/g, (_, key) =>
    key === 'name' ? '<b>' + nameHtml(who) + '</b>' : esc(t(item)));
}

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
