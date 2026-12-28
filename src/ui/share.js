import { lettering } from '../i18n/thumbnails.js';
/* Sharing a result. What a friend receives is one link, billionaire-kart.okgodoit.com/s/<id>, whose preview is the
   card: the race as a poster (the track behind, a huge place number, the racer's portrait, the trophy) with a
   business-news headline from content/snark.js. The preview's title is the challenge ("Beat my 1:57.7 on Silicon
   Valley Circuit"), and opening the link races that track against that time (src/ui/challenge.js). The server side
   is server/src/BillionaireKart.Server/Web/Shares.cs. Loaded on demand from the results screens.

   prepareShare(result) picks the words, makes the link's id, and draws the card straight away. A browser shares
   the link at once (Safari refuses navigator.share() once a tap's moment has passed) and uploads the card beside it;
   the server holds a previewer's request until the upload lands. The guided finish confirms a playable challenge
   first and can ask for a second tap if user activation expired. Without the race server (a plain file server, or
   offline) the tap shares the picture itself. An app can wait briefly for the upload and fall back to the picture
   if the server goes away. Save picture (savePrepared) is a separate action.
   result: { racer, rank, fieldSize, track: {id, name}, time, estimated, stats, cc, mode: 'race'|'gp'|'trial'|'cup',
             trial: 'best'|'first'|'slower'|'matched', delta, cup, points, moment?: { image, gap, from, air, target } } */
import { t, locale, points, fmtGap, canvasFont, prepareLettering, trackInSentence } from '../i18n/index.js';
import { coded } from '../core/links.js';
import { HEADLINES, headline, bucketFor } from '../content/snark.js';
import { fmtTime, ordinal } from '../core/util.js';
import P from '../platform/platform.js';
import { api, openSession } from '../core/server.js';
import { qrSvg } from './qr.js';

const W = 1200, H = 630;                            // the link-preview shape every app shows uncropped
const INK = '#12142b', GOLD = '#ffd23c', HOT = '#ff4d6d', SKY = '#38b6ff', MINT = '#2ee6a6';
const PLACE_COLOR = { 1: GOLD, 2: '#dfe6f2', 3: '#f0a865' };
const TROPHY = { 1: 'gold', 2: 'silver', 3: 'bronze' };
const hex = n => '#' + n.toString(16).padStart(6, '0');
const LOGO = '"Luckiest Guy", "Arial Black", Impact, sans-serif', COPY = '"Fredoka", "Trebuchet MS", sans-serif';

/** Where people go to play: the game's home (src/moved.js forwards the old GitHub address there). */
export const gameAddress = () => 'https://billionaire-kart.okgodoit.com/';
const shortAddress = () => gameAddress().replace(/^https?:\/\//, '').replace(/\/$/, '');

const loadImage = src => new Promise(res => { if (!src) return res(null); const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });

function splitWords(text) {
  return typeof Intl.Segmenter === 'function' && ['zh-Hans','zh-Hant','ja','th'].includes(locale)
    ? Array.from(new Intl.Segmenter(locale, { granularity: 'word' }).segment(text), w => w.segment)
    : text.split(/(?<= )/);
}

/** Word-wrap text into at most maxLines lines of maxW, shrinking from size down to min until it fits. */
function fitLines(ctx, text, font, maxW, maxLines, size, min, maxHeight = Infinity, words = splitWords(text)) {
  for (let s = size; s >= (locale === 'en' ? min : 10); s -= 2) {
    ctx.font = font(s);
    const lines = [];
    let line = '';
    for (const w of words) {
      const next = (line + w).trimStart();
      if (ctx.measureText(next.trimEnd()).width <= maxW || !line) line = next; else { lines.push(line.trimEnd()); line = w; }
    }
    lines.push(line.trimEnd());
    if (lines.length > maxLines || !lines.every(l => ctx.measureText(l).width <= maxW)) continue;
    if (locale !== 'en' && maxHeight < Infinity) {
      const height = lines.reduce((sum, line) => {
        const m = ctx.measureText(line);
        return sum + m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + s * .27;
      }, 0);
      if (height > maxHeight) continue;
    }
    return { size:s, lines };
  }
  ctx.font = font(min);
  return { size: min, lines: [text] };
}

function cover(ctx, img, x, y, w, h, fy = 0.5) {
  const s = Math.max(w / img.width, h / img.height), iw = img.width * s, ih = img.height * s;
  ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) * fy, iw, ih);
}

function roundRect(ctx, x, y, w, h, r, tip, sideways = false) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  if (sideways) {
    ctx.lineTo(x + w, y + h * .43); ctx.lineTo(x + w + 35, y + h * .68); ctx.lineTo(x + w, y + h * .71);
  }
  ctx.arcTo(x + w, y + h, x, y + h, r);
  if (tip && !sideways) {
    const tail = x + w * .58;
    ctx.lineTo(tail + 20, y + h); ctx.lineTo(tail + 18, tip); ctx.lineTo(tail - 21, y + h);
  }
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Outlined display text, the way the game's logo and banners draw it. */
function stroked(ctx, text, x, y, fill, stroke = INK, width = 0.14, px = parseFloat(ctx.font)) {
  ctx.lineJoin = 'round'; ctx.miterLimit = 2;
  ctx.lineWidth = px * width * 2; ctx.strokeStyle = stroke; ctx.strokeText(text, x, y);
  ctx.fillStyle = fill; ctx.fillText(text, x, y);
}


/** The preview's title: the challenge, in the sharer's voice. */
export function challengeTitle(r) {
  if (r.mode === 'cup') return t('Beat my {points} in the {cup}', { points: points(r.points), cup: t(r.cup.name) });
  if (r.estimated) return t('Can you finish {track}?', { track: trackInSentence(r.track.name) });
  return t('Beat my {time} on {track}', { time: fmtTime(r.time), track: trackInSentence(r.track.name) });
}

/** Choose the words for a result. Exported for the review sheet and tests. */
export function cardWords(r, rng = Math.random) {
  const vars = { name: t(r.racer.name), track: t(r.track?.name) || '', place: r.rank, n: r.fieldSize, cup: t(r.cup?.name) || '', delta: r.delta || '' };
  const bucket = bucketFor({ mode: r.mode, rank: r.rank, fieldSize: r.fieldSize, estimated: r.estimated, trial: r.trial });
  const head = headline(bucket, { ...vars, track:trackInSentence(r.track?.name) || '' }, rng);
  const quote = r.mode === 'trial' ? null : t(r.rank === 1 ? r.racer.barks?.win : r.racer.barks?.lose);
  const where = r.mode === 'cup' ? vars.cup : vars.track;
  const timeBit = r.mode === 'cup' ? points(r.points) : r.estimated ? t('Did not finish') : fmtTime(r.time);
  const facts = [where, timeBit, r.cc ? `${r.cc}cc` : null].filter(Boolean).join('  ·  ');
  const words = { bucket, head, quote, facts, title: challengeTitle(r) };
  if (racePhoto(r)) photoWords(r, words, vars.name, where);
  return words;
}

function racePhoto(r) {
  const image = r.moment?.image;
  return !r.estimated && r.mode !== 'cup' && image?.width > 1 && image.height > 1 ? image : null;
}

// The joke and its answer travel together. Keep the ordinary headline and bark
// unless this racer earned the pair pictured in the photograph.
function photoWords(r, words, name, where) {
  const { target, gap, from, air } = r.moment, trial = r.mode === 'trial';
  const margin = Math.round(target * 1000) - Math.round(r.time * 1000);
  const reply = Number.isFinite(margin) && margin > 0;
  const photo = !trial && r.rank === 1 && Number.isFinite(gap) && gap > 0 && gap <= .30;
  const late = !trial && Number.isInteger(from) && from > r.rank && from <= r.fieldSize;
  const seconds = (value, digits) => value < .001 ? fmtGap(value) : locale === 'en'
    ? value.toFixed(digits) + 's' : t('{time} s', { time: value.toFixed(digits) });
  if (trial) words.facts = [where, r.cc && `${r.cc}cc`].filter(Boolean).join('  ·  ');
  if (reply) {
    // If the normal clocks would look tied, show both at the precision of the verdict.
    const clock = fmtTime(target) !== fmtTime(r.time) ? fmtTime : time => {
      const ms = Math.round(time * 1000);
      return `${Math.floor(ms / 60000)}:${(ms % 60000 / 1000).toFixed(3).padStart(6, '0')}`;
    };
    words.reply = [t('You {time}', { time: clock(target) }), t('Me {time}', { time: clock(r.time) })];
    words.facts = words.reply.join('   ·   ');
  } else if (photo) words.detail = t('by {gap}', { gap: seconds(gap, 3) });
  else if (late) words.detail = t('from {place}', { place: locale === 'en' ? ordinal(from) : from });
  if (r.racer.id !== 'zuck') return;
  const pair = (head, quote) => Object.assign(words, { head, quote, punchline: true });
  if (reply) pair(t('{name} beat your time by {gap}.', { name, gap: margin >= 1000 ? seconds(margin / 1000, 1) : fmtGap(margin / 1000) }), t('Poke back.'));
  else if (photo && gap < .15) {
    pair(t('{name} wins by {gap}.', { name, gap: seconds(gap, 3) }), t('You blinked. I don’t.'));
    delete words.detail;
  } else if (late && from - r.rank === 2) pair(t('{name} gains two followers.', { name }), t('They used to be ahead.'));
  else if (trial && Number.isFinite(air) && air >= 1.5) pair(t('{name} suspends gravity for {gap}.', { name, gap: seconds(air, 2) }), t('It violated our terms.'));
}

// The link preview and the vertical movie's closing frame use the same shot,
// words and lettering. Fit each language to the available space in each layout.
function drawPhoto(ctx, r, words, image, face, trophy, display, body) {
  const paired = words.punchline, white = '#fffdf5';
  const tall = ctx.canvas.height > ctx.canvas.width;
  const [width, height] = tall ? [900, 1600] : [W, H];
  const [x, y, w] = tall ? [481, 1111, 349] : paired ? [812, 258, 350] : [782, 183, 374];
  const title = s => `${s}px ${display}`, copy = s => `650 ${s}px ${body}`;
  if (tall) ctx.scale(ctx.canvas.width / width, ctx.canvas.height / height);
  ctx.imageSmoothingQuality = 'high';
  const tint = (x1, x2, y2, stops, y1 = 0) => {
    const gradient = ctx.createLinearGradient(x1, y1, x2, y2);
    for (const [p, a] of stops) gradient.addColorStop(p, `rgba(14,16,40,${a})`);
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
  };
  if (tall) {
    // The camera (render/reel.js) puts the driver's center at (495, 190).
    // Crop about that point, keeping the kart just above the headline.
    const scale = 2;
    ctx.drawImage(image, width / 2 - 495 * scale, 140, W * scale, H * scale);
    tint(0, 0, 480, [[0,1], [.5,.22], [1,0]], 140);
    tint(0, 0, 1400, [[0,0], [.42,.86], [1,1]], 680);
  } else {
    ctx.drawImage(image, 0, 0, W, H);
    tint(0, 0, H, [[0,.07], [.38,0], [.52,.18], [.64,.85], [.86,.99], [1,1]]);
    tint(0, 420, 0, [[0,.69], [.62,.22], [1,0]]);
    tint(700, 953, 0, [[0,0], [1,.33]]);
  }
  ctx.save();
  roundRect(ctx, x, y, w, height - y + 70, 36);
  ctx.fillStyle = hex(r.racer.color); ctx.fill();
  ctx.clip(); if (face) cover(ctx, face, x, y, w, height - y, 0); ctx.restore();
  ctx.lineWidth = 10; ctx.strokeStyle = INK; ctx.stroke();

  ctx.textAlign = 'left';
  if (locale === 'ar') ctx.direction = 'rtl';
  const word = (s, x, y, size, color = white, max = Infinity, font = title, border = .09) => {
    ctx.font = font(size);
    size = Math.min(size, size * max / ctx.measureText(s).width);
    ctx.font = font(size);
    ctx.shadowColor = INK; ctx.shadowOffsetY = size * .048;
    stroked(ctx, s, x, y, color, INK, border, size);
    ctx.shadowOffsetY = 0; ctx.shadowColor = 'transparent';
    return ctx.measureText(s).width;
  };
  // Prefer two balanced lines. Long translations can use a third, including
  // enough space for marks above and below the baseline in fallback fonts.
  const wrap = (text, font, size, width, height, spacing) => {
    const parts = splitWords(text);
    // Segmenter treats Japanese and Chinese punctuation as separate words.
    for (let i = parts.length - 1; i > 0; i--) {
      if (/^[。，、！？）」”]/.test(parts[i]) || /[（「“]$/.test(parts[i - 1])) parts[i - 1] += parts.splice(i, 1)[0];
    }
    const rows = n => fitLines(ctx, text, font, width, n, size, 10, Infinity, parts);
    let fit = rows(2);
    if (fit.size < size * .65) fit = rows(3);
    const { lines } = fit, length = s => ctx.measureText(s).width;
    if (lines.length === 2) {
      let first = '', best = length(lines[0]) * .95;
      for (const part of parts) {
        first += part;
        if (length(first.trimEnd()) > best) break;
        const next = text.slice(first.length).trimStart();
        if (length(next) < best) {
          lines[0] = first.trimEnd(); lines[1] = next;
          best = Math.max(length(lines[0]), length(next));
        }
      }
    }
    const metrics = lines.map(s => ctx.measureText(s));
    const up = Math.max(...metrics.map(m => m.actualBoundingBoxAscent));
    const down = Math.max(...metrics.map(m => m.actualBoundingBoxDescent));
    const step = Math.max(fit.size * spacing, up + down + fit.size * .2);
    const scale = Math.min(1, height / (up + down + step * (lines.length - 1)), width / Math.max(...lines.map(length)));
    ctx.font = font(fit.size * scale);
    return { lines, size: fit.size * scale, step: step * scale, up: up * scale, down: down * scale };
  };
  if (words.quote) {
    const [center, tip, px, max] = tall ? [241, 1276, 43, 334] : paired ? [968, 262, 48, 379] : [969, 183, 36, 335];
    const { lines, size, step, up, down } = wrap(`“${words.quote}”`, copy, px, max, tall ? 113 : tip - 82, 1.11);
    const width = Math.max(...lines.map(s => ctx.measureText(s).width)) + size * 1.24;
    const height = Math.max(lines.length * step + size * .89, up + down + (lines.length - 1) * step + size * .8);
    const left = center - width / 2, top = tip - 29 - height;
    ctx.save();
    roundRect(ctx, left, top, width, height, 24, tip, tall);
    ctx.lineJoin = 'round';
    ctx.fillStyle = white; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillStyle = INK;
    const baseline = top + (height + up - down - (lines.length - 1) * step) / 2;
    lines.forEach((s, i) => ctx.fillText(s, center, baseline + i * step));
    ctx.restore();
  }

  if (r.mode === 'trial' && !tall) {
    word(t(r.trial === 'best' ? 'RECORD' : 'TIME'), 48, 119, 95, white, 242);
    word(fmtTime(r.time), 47, 205, 73, GOLD, 242);
  } else if (r.mode !== 'trial') {
    const [left, baseline, size] = tall ? [300, 188, 117] : paired ? [45, 166, 158] : [46, 174, 171];
    ctx.save(); ctx.translate(left, baseline); ctx.rotate(-.05);
    const color = PLACE_COLOR[r.rank] || white;
    const offset = word(String(r.rank), 0, 0, size, color, Infinity, title, .066);
    if (locale === 'en') word(ordinal(r.rank).slice(String(r.rank).length), offset + 6, -size * .37, size * .49, color);
    if (words.detail) word(words.detail, 0, 50, 41, white, 202, copy);
    ctx.restore();
  }
  const [left, top, tilt, px, maxW, maxH] = tall ? [450, 865, -.033, 86, 800, 184]
    : paired ? [45, 351, -.025, 89, 720, 167] : [45, 357, -.018, 69, 690, 159];
  ctx.save(); ctx.translate(left, top); ctx.rotate(tilt);
  if (tall) ctx.textAlign = 'center';
  const { lines, size, step, up } = wrap(words.head, title, px, maxW, maxH, 1.03);
  lines.forEach((s, i) => word(s, 0, Math.max(up, size * .79) + i * step, size, white, Infinity, title, .093));
  ctx.restore();

  const [logoX, logoY, zoom] = tall ? [60, 138, 1.38] : [47, 554, 1.05];
  ctx.save(); ctx.translate(logoX, logoY); ctx.rotate(-.055); ctx.scale(zoom, zoom);
  word('BILLIONAIRE', 0, 0, 26, white, Infinity, title, .13);
  let dx = -2;
  for (const [i, c] of Array.from('KART').entries()) dx += word(c, dx, 44, 52, [GOLD, HOT, SKY, MINT][i]);
  ctx.restore();
  if (tall) {
    ctx.textAlign = 'right';
    word(t(r.track.name), 820, 139, 49, white, r.mode === 'trial' ? 520 : 355);
    if (r.cc) word(`${r.cc}cc`, 820, 200, 46, MINT, 520, copy);
    ctx.textAlign = 'left';
    const baseline = words.quote ? 1326 : 1220;
    word(words.reply?.[0] || t('Beat that'), 56, baseline, 50, white, 365);
    word(words.reply?.[1] || fmtTime(r.time), 52, baseline + 108, 112, GOLD, 375);
    return;
  }
  const cupX = paired ? 732 : 695;
  word(words.facts, 220, 579, 33, MINT, (trophy ? cupX : x) - 235, copy, .045);
  if (trophy) ctx.drawImage(trophy, cupX, 491, 124, 124 * trophy.height / trophy.width);
}

/** Closing frame of a vertical highlight. The caller releases this canvas. */
export async function verticalCard(p) {
  const { canvas } = await renderCard(p.result, p.words, true);
  return canvas;
}

/** Draw the card with the given words (cardWords). Returns a canvas of W x H. */
export async function drawCard(r, words = cardWords(r)) {
  return renderCard(r, words, false);
}

async function renderCard(r, words, tall) {
  const DISPLAY = canvasFont(LOGO), BODY = canvasFont(COPY);
  const photo = racePhoto(r);
  if (tall && !photo) throw new Error('The card could not be drawn');
  await Promise.all([prepareLettering(), document.fonts.load(`80px ${LOGO}`), document.fonts.load(`600 30px ${BODY}`)]).catch(() => {});
  const [bg, face, trophy] = await Promise.all([
    loadImage(!photo && r.track?.id ? `assets/tracks/${r.track.id}.webp` : null),
    loadImage(r.racer.portrait),
    loadImage(!tall && TROPHY[r.rank] && r.mode !== 'trial' ? `assets/ui/trophy-${TROPHY[r.rank]}.webp` : null),
  ]);
  // Leaving results can release the optional shot while the fonts load.
  if (photo && !racePhoto(r)) {
    if (tall) throw new Error('The card could not be drawn');
    return drawCard({ ...r, moment: null });
  }
  const cv = document.createElement('canvas'); cv.width = tall ? 720 : W; cv.height = tall ? 1280 : H;
  const ctx = cv.getContext('2d');
  if (!ctx) { cv.width = cv.height = 1; throw new Error('The card could not be drawn'); }
  if (photo) {
    drawPhoto(ctx, r, words, photo, face, trophy, DISPLAY, BODY);
    return { canvas: cv, words };
  }

  // the track, darkened on the left and along the bottom so the words read
  ctx.fillStyle = '#1b2350'; ctx.fillRect(0, 0, W, H);
  if (bg) {
    cover(ctx, bg, 0, 0, W, H);
    const overlay = lettering(r.track.id).image;
    if (overlay) cover(ctx, overlay, 0, 0, W, H);
  }
  let g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(18,20,43,0.94)'); g.addColorStop(0.5, 'rgba(18,20,43,0.62)'); g.addColorStop(0.78, 'rgba(18,20,43,0.05)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  g = ctx.createLinearGradient(0, H, 0, H * 0.55); g.addColorStop(0, 'rgba(18,20,43,0.9)'); g.addColorStop(1, 'rgba(18,20,43,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // the portrait, standing on the bottom edge in the racer's color
  const pw = 400, ph = 450, px = W - pw - 56, py = H - ph;
  ctx.save(); roundRect(ctx, px, py, pw, ph + 40, 34); ctx.fillStyle = hex(r.racer.color); ctx.fill();
  ctx.clip(); if (face) cover(ctx, face, px, py, pw, ph, 0.18); ctx.restore();
  ctx.save(); roundRect(ctx, px, py, pw, ph + 40, 34); ctx.lineWidth = 8; ctx.strokeStyle = INK; ctx.stroke(); ctx.restore();

  // the racer's own line, in a speech bubble over the portrait
  if (words.quote) {
    ctx.font = `600 26px ${BODY}`;
    const fit = fitLines(ctx, `“${words.quote}”`, s => `600 ${s}px ${BODY}`, 330, 2, 26, 18);
    const bw = Math.max(...fit.lines.map(l => ctx.measureText(l).width)) + 40, bh = fit.lines.length * fit.size * 1.25 + 26;
    const bx = Math.min(W - bw - 24, px + pw - bw + 10), by = py - bh - 26;
    ctx.save(); roundRect(ctx, bx, by, bw, bh, 18); ctx.fillStyle = '#fffdf5'; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = INK; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx + bw * 0.62, by + bh - 2); ctx.lineTo(bx + bw * 0.62 + 30, by + bh + 26); ctx.lineTo(bx + bw * 0.62 + 34, by + bh - 2); ctx.closePath();
    ctx.fill(); ctx.stroke(); ctx.fillRect(bx + bw * 0.62 + 3, by + bh - 6, 28, 6); ctx.restore();
    ctx.fillStyle = INK; ctx.textBaseline = 'top'; ctx.font = `600 ${fit.size}px ${BODY}`;
    fit.lines.forEach((l, i) => ctx.fillText(l, bx + 20, by + 14 + i * fit.size * 1.25));
  }
  // the trophy stands in front of the portrait's corner, clear of the words on the left
  if (trophy) ctx.drawImage(trophy, px - 66, H - 160, 120, 120 * trophy.height / trophy.width);

  // the place, huge and tilted, like the podium headline
  const L = 60, colW = px - L - 40;
  ctx.save(); ctx.translate(L, 34); ctx.rotate(-0.06); ctx.textBaseline = 'top';
  const place = (text, size, color, outline) => {
    ctx.font = `${size}px ${DISPLAY}`;
    if (locale !== 'en') {
      const w = ctx.measureText(text).width + 2 * size * outline;
      if (w > colW) ctx.font = `${Math.floor(size * colW / w)}px ${DISPLAY}`;
    }
    let offset = 0;
    if (locale !== 'en') {
      let m = ctx.measureText(text);
      const height = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + 2 * outline * parseFloat(ctx.font) + m.width * .06;
      if (height > 211) {
        ctx.font = `${Math.floor(parseFloat(ctx.font) * 211 / height)}px ${DISPLAY}`;
        m = ctx.measureText(text);
      }
      // The top edge rises with the tilt. Keep accents and the outline
      // on the card even when a result spans the full width of the column.
      offset = Math.max(0, m.actualBoundingBoxAscent + outline * parseFloat(ctx.font) + m.width * .06 - 16);
    }
    stroked(ctx, text, 0, offset, color, INK, outline);
  };
  if (r.mode === 'trial') {
    place(t(r.trial === 'best' ? 'RECORD' : 'TIME'), 150, r.trial === 'best' ? GOLD : '#fff', 0.07);
  } else {
    const ord = r.estimated ? t('DNF') : String(r.rank);
    place(ord, 210, PLACE_COLOR[r.rank] || '#fff', 0.06);
    if (!r.estimated && locale === 'en') { const w = ctx.measureText(ord).width; ctx.font = `92px ${DISPLAY}`; stroked(ctx, ordinal(r.rank).slice(String(r.rank).length).toUpperCase(), w + 8, 18, PLACE_COLOR[r.rank] || '#fff', INK, 0.08); }
  }
  ctx.restore();

  // the headline, then the facts and two numbers
  ctx.textBaseline = 'top';
  const hl = fitLines(ctx, words.head, s => `${s}px ${DISPLAY}`, colW, 3, 60, 36, 205);
  let y = 250;
  ctx.font = `${hl.size}px ${DISPLAY}`;
  for (const l of hl.lines) {
    if (locale !== 'en') {
      const metrics = ctx.measureText(l);
      const baseline = y + metrics.actualBoundingBoxAscent;
      stroked(ctx, l, L, baseline, '#fff', INK, .10);
      y = baseline + metrics.actualBoundingBoxDescent + hl.size * .27;
    } else { stroked(ctx, l, L, y, '#fff', INK, .12); y += hl.size * 1.08; }
  }
  y += 14;
  ctx.font = `600 26px ${BODY}`; ctx.fillStyle = MINT;
  ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 8;
  ctx.fillText(words.facts, L, y, colW);
  ctx.shadowBlur = 0;

  // the game's mark and where to play
  const fy = H - 74;
  ctx.save(); ctx.translate(L, fy); ctx.rotate(-0.05);
  ctx.font = `22px ${LOGO}`; stroked(ctx, 'BILLIONAIRE', 0, 0, '#fff', INK, 0.16);
  ctx.font = `44px ${LOGO}`; let kx = -2;
  [['K', GOLD], ['A', HOT], ['R', SKY], ['T', MINT]].forEach(([c, col]) => { stroked(ctx, c, kx, 18, col, INK, 0.1); kx += ctx.measureText(c).width + 1; });
  ctx.restore();
  ctx.font = `600 22px ${BODY}`; ctx.fillStyle = 'rgba(255,253,245,0.88)'; ctx.textBaseline = 'middle';
  ctx.fillText(P.edition === 'store' ? t('Beat that') : t('Beat that at {url}', { url: shortAddress() }), L + 150, fy + 34);   // the App Store's edition does not send players to the website's game
  return { canvas: cv, words };
}

/** A link id: twelve letters and digits, made here so the link exists before the upload does. */
function newId() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, b => abc[b % abc.length]).join('');
}

/** Only the export canvas is ours. Keep the shot available for Copy picture or a retry. */
async function encode(r, words, type) {
  const { canvas } = await drawCard(r, words);
  try {
    const blob = await new Promise(res => canvas.toBlob(res, type, 0.84));
    if (!blob?.size) throw new Error('The card could not be drawn');
    return blob;
  } finally { canvas.width = canvas.height = 1; }  // Safari caps total canvas memory
}

async function pack(r, words) {
  const blob = await encode(r, words, 'image/jpeg');
  const name = `billionaire-kart-${(r.track?.id || r.cup?.id || 'race')}.jpg`;
  return { blob, file: new File([blob], name, { type: 'image/jpeg' }) };
}

/** The card, drawn once; a failed drawing is tried again on the next ask. */
function card(p) {
  if (!p.card) {
    p.card = pack(p.result, p.words).then(c => { p.failed = false; return (p.ready = c); });
    p.card.catch(() => { p.card = null; p.failed = true; });
  }
  return p.card;
}

/** Start sharing a result: the words, the link (when base, the race server's origin, is given), and the card.
    Call it when the results open, so the tap that shares has everything to hand. */
export function prepareShare(result, { base = null } = {}) {
  const words = cardWords(result), id = newId();
  const p = { result, words, id, url: base ? `${base.replace(/\/$/, '')}/s/${id}?hl=${locale}` : null, card: null, ready: null, failed: false, upload: null };
  card(p).catch(() => {});
  return p;
}

/** Send the card and its words to the race server (once; a failure is tried again on the next tap). */
function upload(p) {
  if (!p.upload) {
    p.upload = (async () => {
      const { blob } = await card(p), r = p.result;
      await openSession();   // the player the upload is checked against
      const f = new FormData(), put = (k, v) => { if (v != null && v !== '') f.set(k, String(v)); };
      put('id', p.id); put('mode', r.mode); put('racer', r.racer.id); put('cc', r.cc);
      if (r.mode === 'cup') { put('cup', r.cup?.id); put('points', r.points); } else put('track', r.track?.id);
      put('rank', r.rank); put('fieldSize', r.fieldSize);
      if (r.mode !== 'cup' && !r.estimated && isFinite(r.time)) put('timeMs', Math.round(r.time * 1000));
      put('title', p.words.title); put('description', p.words.head);
      f.set('image', blob, 'card.jpg');
      const res = await api('/api/shares', { method: 'POST', body: f, signal: AbortSignal.timeout(30000) });   // a stalled upload gives way to the next tap's
      if (!res.ok && res.status !== 409) throw new Error(`The share upload failed (${res.status})`);
      p.uploaded = true;
    })();
    p.upload.catch(() => { p.upload = null; });
  }
  return p.upload;
}

/** Share a prepared result. Call it straight from the tap. Returns 'shared', 'cancelled', 'copied' (the link is on the
    clipboard), 'saved' (the picture was downloaded), 'preparing' (the picture is not drawn yet: tap again in a
    moment), 'again' (the browser wants a fresh tap), or 'failed'. The guided podium also uses 'blocked'
    (a fresh tap cannot open the sheet) and 'pictureOnly' (no working link). */
export async function sharePrepared(p, anchor, code = null, guided = null) {
  // each tap's link carries a code of its own, so it is known which of them a friend opened
  const url = p.url && guided !== 'picture' && guided !== 'save' && coded(p.url, code);
  if (P.has('share')) {
    if (p.sharing) return 'preparing';   // another tap while the upload is pending must not open a second sheet
    p.sharing = true;
    try { return await shareInApp(p, anchor, url); } finally { p.sharing = false; }
  }
  if (url) {
    const waited = guided && !p.uploaded;
    if (waited) {
      // The poster was drawn locally. Only an explicit request may publish it.
      // Never send a friend a challenge we couldn't make playable.
      const ready = await Promise.race([upload(p).then(() => true, () => false), new Promise(resolve => setTimeout(() => resolve(false), 4000))]);
      if (!anchor.isConnected) return 'cancelled';
      if (!ready) return 'pictureOnly';
    } else if (!guided) upload(p).catch(() => {});
    if (navigator.share && guided !== 'copy') {
      try { await navigator.share({ url }); return 'shared'; }
      catch (e) {
        if (e?.name === 'AbortError') return 'cancelled';
        if (guided && e?.name === 'NotAllowedError') return waited ? 'again' : 'blocked';
      }
    }
    // a computer without a share sheet: the link goes on the clipboard, where a chat app will unfurl it
    try { await navigator.clipboard.writeText(url); return 'copied'; }
    catch { return !guided ? 'failed' : waited ? 'again' : 'pictureOnly'; }
  }
  // no race server to hold the link: the picture itself (a drawing that failed is tried again now, and says so if it fails again)
  if (!p.ready && p.failed) { try { await card(p); } catch { return 'failed'; } }
  if (!p.ready) { card(p).catch(() => {}); return 'preparing'; }
  const data = { files: [p.ready.file] };
  if (guided !== 'save' && navigator.canShare?.(data)) {
    try { await navigator.share(data); return 'shared'; }
    catch (e) { if (e?.name === 'AbortError') return 'cancelled'; if (e?.name === 'NotAllowedError') return guided ? 'blocked' : 'again'; }
  }
  /* no file sharing at all (a computer, or a phone browser without it): save the picture. An app's 'saveImage' is
     not used here: every app that offers it also offers 'share' (handled above), and has its own Save picture button */
  const a = document.createElement('a');
  a.href = URL.createObjectURL(p.ready.blob); a.download = p.ready.file.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return 'saved';
}

/** For a screen that can send nothing itself: the link as a QR code (an SVG), for a phone to take. */
export async function codePrepared(p, code = null) {
  upload(p).catch(() => {});   // (the server holds whoever opens it until the card is there)
  return qrSvg(coded(p.url, code));
}
/** Put the card on the clipboard as a picture. Call it straight from the tap: Safari takes a promise of the picture, and nothing later. 'picture' or 'failed'. */
export async function copyPrepared(p) {
  const png = encode(p.result, p.words, 'image/png');
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); return 'picture'; } catch { return 'failed'; }
}

/** Messages turns a file, a caption, and a link into three separate bubbles. Send just the challenge link
    (the title labels the sheet). Unlike a browser, an app can check that the card reached the server first. */
async function shareInApp(p, anchor, url) {
  if (url) {
    // On a poor connection offer the poster on its own. A later tap can use the finished upload or retry it.
    const ready = await Promise.race([
      upload(p).then(() => true, () => false),
      new Promise(resolve => setTimeout(() => resolve(false), 3000)),
    ]);
    if (!ready) url = null;
  }
  if (!p.ready) { try { await card(p); } catch { return 'failed'; } }
  if (anchor?.isConnected === false) return 'cancelled';   // the player has already left the results
  const item = url ? { url } : { image: p.ready.file };
  const how = await P.share({ ...item, title: p.words.title, anchor });
  return how === 'unavailable' ? 'failed' : how;
}

/** Save a prepared result's picture to the player's photos (an app with 'saveImage'). 'photos' (saved), 'denied'
    (the player said no to photos), or 'failed'. */
export async function savePrepared(p) {
  try { await card(p); } catch { return 'failed'; }
  const how = await P.saveImage(p.ready.blob, p.ready.file.name);
  return how === 'saved' ? 'photos' : how === 'denied' ? 'denied' : 'failed';
}

export { HEADLINES };
