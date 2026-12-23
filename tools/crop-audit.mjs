/* Looks for anything cut off that should not be, on every screen another tool visits. Load it into that tool:
     node --import ./tools/crop-audit.mjs tools/bot.mjs            [CROP_OUT=dir, default /tmp/bk-crop]
   It sits in every page the tool opens, measures more than once a second, and writes each new kind of fault to <dir>/<tool>.json
   with a picture of the spot. The tool itself runs as it always does.

   It measures the ink, not the box: the real shape of the letters, plus their outline. Four kinds of fault:
   - layer: Safari gives a piece of text its own layer while it (or something around or under it) moves, and always over
     the race picture, and cuts that layer to the text's box. Outlines, accents, and anything taller than the line then
     lose their edges. The list of outlined texts in styles/main.css gives each one a clear ring that makes the layer big enough.
   - outline: an outline painted over the letters beside it, in another element of the same lettering.
   - icon: a drawn icon whose own lines pass the edge of the drawing.
   - clip: text, a border, or a ring reaches past an ancestor that hides what overflows, or past the screen. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import * as pw from 'playwright';

const OUT = process.env.CROP_OUT || '/tmp/bk-crop', TOOL = basename(process.argv[1] || 'page', '.mjs') + (process.env.CROP_TAG || '');
mkdirSync(join(OUT, TOOL), { recursive: true });
const found = new Map();

/** Runs in the page. Returns the faults on screen now: { kind, sig, by, sides, text, box } */
export function crops() {
  const W = innerWidth, H = innerHeight, faults = [], px = v => parseFloat(v) || 0;
  const pen = (window.__cropPen ||= document.createElement('canvas').getContext('2d'));
  const sig = e => { const c = e.className?.baseVal ?? e.className; return (e.id ? '#' + e.id : '') + (c ? '.' + String(c).trim().split(/\s+/).slice(0, 4).join('.') : '') || e.tagName.toLowerCase(); };
  const path = e => { const p = []; for (let a = e; a && a !== document.body && p.length < 3; a = a.parentElement) p.unshift(sig(a)); return p.join(' > '); };
  const styles = new Map(), cs = e => { let s = styles.get(e); if (!s) styles.set(e, s = getComputedStyle(e)); return s; };
  const grow = (r, l, t = l, rr = l, b = l) => ({ left: r.left - l, top: r.top - t, right: r.right + rr, bottom: r.bottom + b });
  const cut = (ink, box) => ({ left: box.left - ink.left, top: box.top - ink.top, right: ink.right - box.right, bottom: ink.bottom - box.bottom });
  // how far a box's own rings reach: the hard ones (no blur), or all of them
  const ring = (s, soft) => { let m = s.outlineStyle !== 'none' ? px(s.outlineWidth) + px(s.outlineOffset) : 0; const o = { l: m, t: m, r: m, b: m };
    if (s.boxShadow !== 'none') for (const part of s.boxShadow.split(/,(?![^(]*\))/)) { if (/inset/.test(part)) continue; const clear = /transparent|rgba\([^)]*, 0\)/.test(part); const n = part.replace(/(rgba?|color|oklab|lab)\([^)]*\)/g, '').trim().split(/\s+/).map(px); const [x = 0, y = 0, blur = 0, sp = 0] = n; if (!soft && (blur > 2 || clear)) continue; const g = sp; o.l = Math.max(o.l, g - x); o.r = Math.max(o.r, g + x); o.t = Math.max(o.t, g - y); o.b = Math.max(o.b, g + y); }
    return o; };
  const moving = new Map();   // element -> does its animation use a filter
  for (const a of document.getAnimations({ subtree: true })) { const t = a.effect?.target; if (!t || a.effect.pseudoElement) continue; let k = []; try { k = a.effect.getKeyframes(); } catch { /* none */ } moving.set(t, moving.get(t) || k.some(f => f.filter && f.filter !== 'none')); }
  const layer = e => moving.has(e) || cs(e).willChange !== 'auto' || (cs(e).transitionDuration.split(',').some(d => px(d) > 0) && /all|transform|opacity|filter/.test(cs(e).transitionProperty));
  const shown = new Map(), seen = e => { if (!e || e === document.documentElement) return true; let v = shown.get(e); if (v === undefined) { const s = cs(e); v = s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.05 && seen(e.parentElement); shown.set(e, v); } return v; };
  const say = (kind, e, by, c, text, box) => { const sides = Object.entries(c).filter(([, v]) => v > 1).map(([k, v]) => k + ' ' + v.toFixed(1)); if (sides.length) faults.push({ kind, sig: path(e), by: by && sig(by), sides, text: text.trim().slice(0, 40), box: { x: box.left, y: box.top, w: box.right - box.left, h: box.bottom - box.top }, clip: by ? (() => { const b = by.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })() : null }); };
  // everything around e that hides what sticks out, with the box it keeps
  const clips = (e, ink, text, own) => {
    let pos = cs(e).position, freeX = false, freeY = false;   // free: inside something that scrolls that way, which can bring it into view
    for (let a = own ? e : e.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const s = cs(a); if (a !== e && pos === 'fixed') { if (s.transform === 'none' && s.filter === 'none') continue; }
      if (a !== e && pos === 'absolute' && s.position === 'static' && s.transform === 'none' && s.containerType === 'normal') continue;
      const hidesX = s.overflowX !== 'visible', hidesY = s.overflowY !== 'visible', shape = s.clipPath !== 'none' && !/inset\(50%/.test(s.clipPath);
      if (a !== document.body && (hidesX || hidesY || shape)) {
        const b = a.getBoundingClientRect(), k = a.offsetWidth ? b.width / a.offsetWidth : 1, inner = grow(b, -px(s.borderLeftWidth) * k, -px(s.borderTopWidth) * k, -px(s.borderRightWidth) * k, -px(s.borderBottomWidth) * k);
        const c = cut(ink, inner);
        if (!hidesX && !shape) c.left = c.right = 0; if (!hidesY && !shape) c.top = c.bottom = 0;
        // scrolled out of view is not a fault: only the ends of the scroll are
        if (hidesY && a.scrollHeight > a.clientHeight + 1 && /auto|scroll/.test(s.overflowY)) { if (a.scrollTop > 1) c.top = 0; if (a.scrollTop < a.scrollHeight - a.clientHeight - 1) c.bottom = 0; freeY = true; } else if (freeY) c.top = c.bottom = 0;
        if (hidesX && a.scrollWidth > a.clientWidth + 1 && /auto|scroll/.test(s.overflowX)) { if (a.scrollLeft > 1) c.left = 0; if (a.scrollLeft < a.scrollWidth - a.clientWidth - 1) c.right = 0; freeX = true; } else if (freeX) c.left = c.right = 0;
        const gone = ink.right <= inner.left + 1 || ink.left >= inner.right - 1 || ink.bottom <= inner.top + 1 || ink.top >= inner.bottom - 1;
        if (!gone) say('clip', e, a, c, text, ink);
        if (gone) return false;
      }
      if (a !== e && s.position !== 'static') pos = s.position;
    }
    return freeX || freeY ? 'scrolls' : true;
  };
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange(), letters = [];
  for (let n; (n = walk.nextNode());) {
    if (!n.data.trim()) continue; const e = n.parentElement; if (e.closest('script,style,noscript,svg,.sr-only,.hud-warm') || !seen(e)) continue;
    range.selectNodeContents(n); const lines = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0); if (!lines.length) continue;
    const s = cs(e), fs = px(s.fontSize); pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const t = (s.textTransform === 'uppercase' ? n.data.toUpperCase() : n.data).trim(), m = pen.measureText(t), k = lines[0].height / ((m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) || lines[0].height);
    if (Math.abs(k - 1) > 1.5) continue;
    const st = s.webkitTextStrokeColor && !/, 0\)$/.test(s.webkitTextStrokeColor) ? px(s.webkitTextStrokeWidth) / 2 : 0;
    let ink = null; const one = lines.length === 1;
    for (const r of lines) { const base = r.top + m.fontBoundingBoxAscent * k, q = { left: r.left + (one && s.direction !== 'rtl' ? Math.min(0, -m.actualBoundingBoxLeft) * k : 0), right: one && s.direction !== 'rtl' ? Math.max(r.right - px(s.letterSpacing), 0) : r.right, top: base - m.actualBoundingBoxAscent * k, bottom: base + m.actualBoundingBoxDescent * k };
      ink = ink ? { left: Math.min(ink.left, q.left), right: Math.max(ink.right, q.right), top: Math.min(ink.top, q.top), bottom: Math.max(ink.bottom, q.bottom) } : q; }
    const drawn = grow(ink, st * k);
    // an outline that is painted over the letters beside it (one line of text each, in the same piece of lettering)
    if (one && s.direction !== 'rtl') {
      const solid = { left: lines[0].left - m.actualBoundingBoxLeft * k, right: lines[0].left + m.actualBoundingBoxRight * k * (m.width ? (lines[0].width / k) / m.width : 1), top: ink.top, bottom: ink.bottom }, near = grow(solid, st * k);
      for (const o of letters) if (o.e.parentElement === e.parentElement || o.e === e.parentElement || o.e.parentElement === e.parentElement?.parentElement) { const x = Math.min(near.right, o.solid.right) - Math.max(near.left, o.solid.left), y = Math.min(near.bottom, o.solid.bottom) - Math.max(near.top, o.solid.top); if (st && x > 1 && y > 2 && o.solid.left < solid.left) say('outline', e, o.e, { over: x }, o.t + ' | ' + t, near); }
      letters.push({ e, t, solid });
    }
    if (drawn.right < 0 || drawn.left > W || drawn.bottom < 0 || drawn.top > H) continue;
    const at = clips(e, drawn, t, true); if (!at) continue;
    if (at === true && !document.fullscreenElement && (cs(document.body).overflowY === 'hidden' || document.documentElement.scrollHeight <= H + 1)) say('screen', e, null, cut(drawn, { left: 0, top: 0, right: W, bottom: H }), t, drawn);
    // Safari's layers: the nearest filter around the text cuts to its box; without one, only what passes the line itself
    let below = null;
    for (let a = e; a && a !== document.body; a = a.parentElement) {
      const f = cs(a).filter !== 'none' || moving.get(a), o = ring(cs(a), true), b = a.getBoundingClientRect(), q = a.offsetWidth ? b.width / a.offsetWidth : k;
      const room = grow(b, o.l * q, o.t * q, o.r * q, o.b * q);
      below = below ? { left: Math.min(below.left, room.left), top: Math.min(below.top, room.top), right: Math.max(below.right, room.right), bottom: Math.max(below.bottom, room.bottom) } : room;
      if (f) { say('layer', e, a, cut(drawn, room), t, drawn); break; }
      if (layer(a)) { const line = lines.reduce((u, r) => ({ left: Math.min(u.left, r.left), right: Math.max(u.right, r.right) }), { left: 1e9, right: -1e9 }), lh = px(s.lineHeight) || (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent), mid = r => (r.top + r.bottom) / 2; const own = { left: line.left - st * k, right: line.right + st * k, top: mid(lines[0]) - lh * k / 2 - st * k, bottom: mid(lines[lines.length - 1]) + lh * k / 2 + st * k };
        say('layer', e, a, cut(drawn, { left: Math.min(below.left, own.left), top: Math.min(below.top, own.top), right: Math.max(below.right, own.right), bottom: Math.max(below.bottom, own.bottom) }), t, drawn); break; }
    }
  }
  // boxes that draw an edge of their own: borders, rings, and hard shadows
  for (const e of document.body.querySelectorAll('*')) {
    if (e.closest('svg') && e.tagName !== 'svg') continue; const s = cs(e); if (s.display === 'none' || s.display === 'contents') continue;
    const o = ring(s, false), edged = px(s.borderTopWidth) + px(s.borderLeftWidth) > 0 && s.borderTopStyle !== 'none' || o.l + o.t + o.r + o.b > 0.5, pic = /^(IMG|svg|CANVAS|VIDEO)$/.test(e.tagName);
    if (!edged && !pic) continue; if (!seen(e) || e.closest('.hud-warm')) continue;
    const b = e.getBoundingClientRect(); if (b.width < 4 || b.height < 4 || b.right < 0 || b.left > W || b.bottom < 0 || b.top > H) continue;
    const q = e.offsetWidth ? b.width / e.offsetWidth : 1, ink = edged ? grow(b, o.l * q, o.t * q, o.r * q, o.b * q) : b;
    if (clips(e, ink, `<${e.tagName.toLowerCase()}>`, false) === true && document.documentElement.scrollHeight <= H + 1) say('screen', e, null, cut(ink, { left: 0, top: 0, right: W, bottom: H }), `<${e.tagName.toLowerCase()}>`, ink);
  }
  // drawn icons: a shape, with its line width, that passes the edge of its own drawing
  for (const e of document.body.querySelectorAll('svg')) {
    if (e.ownerSVGElement || cs(e).overflow === 'visible' || !seen(e)) continue; const b = e.getBoundingClientRect(); if (b.width < 4 || b.right < 0 || b.left > W || b.bottom < 0 || b.top > H) continue;
    for (const c of e.querySelectorAll('path,circle,rect,line,polyline,polygon,ellipse')) { if (c.closest('defs,clipPath,mask,symbol')) continue; const q = c.getBoundingClientRect(); if (q.width + q.height > 0) say('icon', e, null, cut(q, grow(b, -0.5)), c.outerHTML.slice(0, 40), b); }
  }
  return faults;
}

const save = () => writeFileSync(join(OUT, TOOL + '.json'), JSON.stringify([...found.values()], null, 1));
async function watch(page) {
  let busy = false; const ask = page.evaluate.bind(page);
  if (/^(text|pad)-check/.test(TOOL)) page.evaluate = async (...a) => { const v = await ask(...a); await look(); return v; };   // these show each screen only for a moment
  async function look() {
    if (busy || page.isClosed()) return; busy = true;
    try {
      const list = await ask(`(${crops})()`), v = page.viewportSize();
      const fresh = [];
      for (const f of list) { const key = [f.kind, f.sig.replace(/\.(show|on|in|pop|up|down|out|hot|focus|active)\b/g, ''), f.by, f.sides.map(s => s.split(' ')[0]).join()].join('|'), old = found.get(key); if (old) { old.count++; const size = `${v?.width}x${v?.height}`; if (!old.sizes.includes(size) && old.sizes.length < 30) old.sizes.push(size); } else { const r = { ...f, count: 1, sizes: [`${v?.width}x${v?.height}`], url: page.url().replace(/^https?:\/\/[^/]+/, ''), pic: `${found.size}.png` }; found.set(key, r); fresh.push(r); } }
      if (fresh.length) { save(); const shot = await page.screenshot({ path: join(OUT, TOOL, `_${fresh[0].pic}`), timeout: 4000 }).catch(() => null); for (const r of fresh) r.shot = shot && `_${fresh[0].pic}`; save(); }
    } catch { /* the page went away or is loading */ }
    busy = false;
  }
  const t = setInterval(look, 700); t.unref?.(); page.on('close', () => clearInterval(t));
}
for (const name of ['chromium', 'webkit', 'firefox']) {
  const type = pw[name], proto = Object.getPrototypeOf(type); if (proto.__crop) continue; proto.__crop = true;
  for (const how of ['launch', 'launchPersistentContext']) { const was = proto[how]; proto[how] = async function (...a) { const b = await was.apply(this, a); const ctx = c => { c.pages().forEach(watch); c.on('page', watch); return c; };
    if (how !== 'launch') return ctx(b);
    const nc = b.newContext.bind(b), np = b.newPage.bind(b); b.newContext = async (...x) => ctx(await nc(...x)); b.newPage = async (...x) => { const p = await np(...x); if (!p.__w) watch(p); return p; }; return b; }; }
}
process.on('exit', save);
