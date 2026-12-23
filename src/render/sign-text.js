/* Presentation only. Translate each whole inscription before measuring or
   breaking it. No localized label ever replaces a track or scenery ID. */
import { t, canvasFont, locale } from '../i18n/index.js';

let segmenter;
function breaks(text) {
  // English spaces alone would shrink a Chinese or Thai headline into one tiny
  // line. Browser word boundaries keep combining marks and Thai words together.
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(text) && typeof Intl.Segmenter === 'function') {
    segmenter ||= new Intl.Segmenter(undefined, { granularity: 'word' });
    return Array.from(segmenter.segment(text), part => part.index).slice(1);
  }
  return Array.from(text.matchAll(/ /g), m => m.index);
}

// The English sign kits have their own art direction. Use the existing painter
// unchanged on an English or missing entry. Return the translated size for
// decorations (e.g. a strikethrough) that follow the painted glyphs.
export function translatedSign(g, source, cx, cy, maxW, maxH, size, font, lines, fill, stroke, lw, gap = 1.05) {
  const text = t(source);
  if (text === source) return null;
  // Detached canvases don't inherit the page's direction. Set the paragraph
  // direction before measuring so suffixes (٪, a funding round's B) stay put.
  const direction = g.direction;
  if (locale === 'ar') g.direction = 'rtl';
  font = canvasFont(font);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.font = `${size}px ${font}`;
  const layouts = [[text]];
  if (lines > 1 && g.measureText(text).width > maxW) {
    for (const at of breaks(text)) {
      const a = text.slice(0, at).trimEnd(), b = text.slice(at).trimStart();
      if (a && b && !/^[、。，！？：；）»]/u.test(b) && !/[（«]$/u.test(a)) layouts.push([a, b]);
    }
  }
  let best;
  for (const rows of layouts) {
    const metrics = rows.map(row => g.measureText(row));
    const width = Math.max(...metrics.map(m => Math.max(m.width, (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) || 0)));
    const pitch = Math.max(gap * size, ...metrics.map(m => (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) || 0));
    const scale = Math.min(1, maxW / (width + lw), (maxH || Infinity) / (pitch * rows.length + lw));
    if (!best || scale > best.scale) best = { rows, scale, pitch };
  }
  const { rows, pitch } = best;
  // Stacked accents stand taller than the English capitals a sign was laid out for: keep every line on its board.
  const at = g.getTransform(), upright = Math.abs(at.b) < 1e-6 && at.d > 0, edge = 3 / (at.d || 1);
  const top = -at.f / at.d + edge, bottom = (g.canvas.height - at.f) / at.d - edge, tall = pitch * rows.length + lw;
  const scale = upright && bottom > top ? Math.min(best.scale, (bottom - top) / tall) : best.scale;
  if (upright && cy > top && cy < bottom) {
    const half = tall * scale / 2;
    cy = Math.min(Math.max(cy, top + half), bottom - half);
  }
  const px = Math.max(1, Math.floor(size * scale));
  g.font = `${px}px ${font}`;
  rows.forEach((row, i) => {
    const y = cy + (i - (rows.length - 1) / 2) * pitch * px / size;
    const m = g.measureText(row);
    const baseline = y + ((m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) || 0) / 2;
    if (stroke) { g.lineWidth = lw * px / size; g.strokeStyle = stroke; g.strokeText(row, cx, baseline); }
    g.fillStyle = fill; g.fillText(row, cx, baseline);
  });
  if (locale === 'ar') g.direction = direction;
  return px;
}

// Live LED counters and some prop labels use an existing font, alignment and
// baseline. Shrink the type proportionally and restore it before the next cell.
export function paintLabel(g, key, x, y, width, values) {
  const text = t(key, values), font = g.font;
  const direction = g.direction, align = g.textAlign;
  if (locale === 'ar' && direction !== 'rtl') {
    // Keep the physical anchor of the existing counter or grid cell.
    if (align === 'start') g.textAlign = 'left';
    if (align === 'end') g.textAlign = 'right';
    g.direction = 'rtl';
  }
  g.font = canvasFont(font);
  const w = g.measureText(text).width;
  if (w > width) {
    g.font = g.font.replace(/([.\d]+)px/, (_, px) => Math.max(1, Math.floor(px * width / w)) + 'px');
    g.fillText(text, x, y);
  } else g.fillText(text, x, y);
  g.font = font;
  if (locale === 'ar') { g.direction = direction; g.textAlign = align; }
}
