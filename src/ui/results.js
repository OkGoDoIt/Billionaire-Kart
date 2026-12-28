import { lettering } from '../i18n/thumbnails.js';
/* One finish screen for the race, the cup and the time trial. The menu that owns
   the race supplies its own buttons and continues to update them while we wait. */
import { t, locale, fmtGap } from '../i18n/index.js';
import { h, hex } from './menus.js';
import { PLAYER_COLORS } from '../game/who.js';
import { SPEED_UNIT, speedShown } from '../core/units.js';
import { CLASSES } from '../race/kart.js';
import { fmtTime, ordinal } from '../core/util.js';
import { speechRotation, highlights, photoFinish, measures } from './finish-stories.js';

function statsCover(M, players, pause) {
  M.cover?.close();
  const previous = M.focusEl;
  const stat = (key, n) => key === 'topSpeed' ? speedShown(n) : key === 'airtime' ? n.toFixed(1) : n;
  const close = M.btn('Back', () => cover.close(), { cls: 'go' });
  const sheet = h('div', { class:'finish-detail', role:'dialog', 'aria-modal':true, 'aria-label':'Race stats' },
    h('div', { class:'panel' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Race stats'), players.map(r =>
        h('th', { scope:'col', style:'color:' + r.color }, players.length > 1 ? 'P' + (r.playerIndex + 1) : r.tag)))),
      h('tbody', {}, measures.map(([key,label]) => h('tr', {}, h('th', { scope:'row' }, key === 'topSpeed' ? t(label) + ' (' + SPEED_UNIT + ')' : key === 'airtime' ? 'Air time (s)' : label),
        players.map(r => h('td', {}, stat(key, r.stats?.[key] || 0))))))), close));
  const cover = M.cover = { close() {
    M.cover = null;
    sheet.remove();
    M.screen.el.inert = false;
    const target = M.focusEl || previous;
    if (target?.isConnected && !target.hidden) target.focus({ preventScroll:true });
    pause(false);
  }};
  sheet.onclick = e => { if (e.target === sheet) cover.close(); };
  pause(true);
  M.screen.el.inert = true;
  M.layer.append(sheet);
  close.focus({ preventScroll:true });
}

function outcome(rows, opt) {
  const { final, trialCc, trialBest, gp, watching } = opt;
  const locals = rows.filter(r => r.isPlayer);
  const solo = locals.length === 1 && !watching, winner = rows[0], hero = solo ? locals[0] : winner;
  const rank = hero.rank, photo = !final && photoFinish(rows);
  let title = solo ? rank === 1 ? final ? 'Champion!' : 'You win!' : t('{rank} place', { rank:locale === 'en' ? ordinal(rank) : rank }) : t('{name} wins!', { name:hero.name });
  let recap = null, kicker = null;
  if (trialCc) {
    const diff = trialBest == null ? null : hero.time - trialBest;
    title = fmtTime(hero.time);
    kicker = diff == null ? 'First finish' : diff < 0 ? 'New personal best' : diff === 0 ? 'Matched your best' : 'Finish time';
    recap = diff ? [fmtGap(Math.abs(diff)), diff < 0 ? t('faster') : t('off your best')] : ['Time Trial', CLASSES[trialCc].label];
  } else if (hero.estimated) {
    title = 'DNF';
    recap = [locale === 'en' ? ordinal(rank) : rank, 'Didn’t finish'];
  } else if (final) {
    recap = opt.ended || ['Final standings', t('{count} pts', { count:hero.points })];
  } else if (photo) {
    const values = { winner:photo.ahead.name, loser:photo.behind.name, gap:fmtGap(photo.gap) };
    recap = ['Photo finish', solo && photo.ahead.isPlayer ? t('You beat {loser} by {gap}', values) :
      solo && photo.behind.isPlayer ? t('{winner} beat you by {gap}', values) : t('{winner} beat {loser} by {gap}', values)];
  } else if (gp && opt.cup) {
    recap = [opt.cup.name, t('{count} pts', { count:gp.totals?.[hero.racer?.id] ?? hero.points })];
  } else if (watching) {
    recap = ['Watching', 'Stay for the next race'];
  } else if (solo && rank > 1) {
    recap = [t('{name} wins!', { name:winner.name }), Number.isFinite(winner.time) && fmtTime(winner.time)];
  } else if (winner && rows[1] && !rows[1].estimated) {
    recap = ['Winning margin', fmtGap(rows[1].time - winner.time)];
  }
  return { hero, title, recap, kicker, solo };
}

function podium(rows, { hero, title, recap, kicker, solo }, opt) {
  const { trialCc, badges, vsLine, stars, card } = opt;
  const single = trialCc || hero.estimated || (solo && hero.rank > 3) || rows.length === 1;
  const medals = ['gold','silver','bronze'];
  const trophy = !trialCc && !hero.estimated && medals[hero.rank - 1];
  const karts = single ? [hero] : [rows[1],rows[0],rows[2]].filter(r => r && !r.estimated);
  return h('section', { class:'finish-stage' },
    h('div', { class:'finish-heading' },
      h('div', { class:'finish-title' }, trophy && h('img', { src:'assets/ui/trophy-' + trophy + '.webp', alt:'' }),
        h('h1', { class:'fit-result' }, title)),
      stars, badges, kicker && h('b', { class:'badge fit-result' }, kicker)),
    h('div', { class:'finish-karts', 'aria-hidden':true }, karts.map(r =>
      h('div', { class:'kart-' + (single ? 1 : r.rank) },
        r.racer && h('img', { src:'assets/ui/kart-' + r.racer.id + '.webp', alt:'' })))),
    card, vsLine || (!card && recap && h('div', { class:'finish-recap fit-result' }, h('b', {}, recap[0]), recap[1] && '  ' + recap[1])));
}

function standings(rows, { online, gp, final, pub, trialCc, trialBest, track, records }) {
  if (trialCc) {
    const laps = rows[0].kart.lapTimes, fastest = track.lapNames ? -1 : laps.indexOf(Math.min(...laps));
    return h('div', { class:'finish-laps' },
      h('div', {}, t('Time Trial · {engine}', { engine:CLASSES[trialCc].label }), trialBest != null && h('b', {}, t(rows[0].time < trialBest ? 'Previous best' : 'Personal best') + ' ' + fmtTime(trialBest))),
      laps.map((lap,i) => h('div', { class:i === fastest ? 'fastest' : '' }, track.lapNames?.[i] || t('Lap {lap}', {lap:i+1}),
        i === fastest && h('small', {}, records?.newBestLap && trialBest != null ? 'New best lap' : 'Fastest lap'), h('b', {}, fmtTime(lap)))));
  }
  const best = !online && !final && !gp;
  const columns = final ? ['Points'] : gp ? ['Finish', 'Pts', 'Total'] : pub ? ['Finish', 'Change'] : best ? ['Finish', 'Best lap'] : ['Finish'];
  return [
    h('div', { class:'finish-cols' }, h('span', {}, 'Racer'), columns.map(c => h('span', {}, c))),
    h('div', { class:'res-table' + (online ? ' ol-table' : '') + (final ? ' final' : '') + (gp ? ' gp' : '') },
      rows.map(r => {
        const laps = r.kart?.lapTimes?.length;
        const dnf = r.estimated && laps != null ? (laps ? t(laps === 1 ? '{count} lap' : '{count} laps', { count:laps }) : t('On lap 1')) : '';
        return h('div', { class:'res-row' + (r.isPlayer ? ' me' : '') + (r.estimated ? ' dnf' : ''),
          style:'--rc:' + hex(r.racer?.color ?? 0xffffff) + ';--pc:' + r.color },
          h('b', { class:'res-rank' }, r.rank), r.racer ? h('img', { src:r.racer.portrait, alt:'' }) : h('span'),
          h('div', { class:'res-name', translate:'no' },
            h('span', { class:'fit-result', translate:'no' }, r.name), r.alias && h('small', { class:'fit-result', translate:'no' }, r.alias),
            r.tag && h('em', { class:'fit-result' }, r.tag)),
          !final && h('span', { class:'res-time' }, r.estimated ? h('span', { class:'fit-result' }, 'DNF') : fmtTime(r.time),
            gp && dnf && h('small', { class:'fit-result' }, dnf)),
          best && h('span', { class:'finish-lap' }, r.estimated ? h('span',{ class:'fit-result' },dnf) : Number.isFinite(r.bestLap) ? fmtTime(r.bestLap) : '–'),
          gp && h('span', { class:'res-pts' }, '+' + r.points),
          (gp || final) && h('span', { class:'res-total' }, final ? r.points : gp.totals?.[r.racer?.id] ?? r.points),
          pub && !gp && h('span', { class:'ol-delta fit-result' + (r.delta > 0 ? ' up' : r.delta < 0 ? ' down' : '') }, r.change));
      })),
  ];
}

const jitter = (min, max) => min + Math.random() * (max - min);

// Both timers are owned by the screen. A change of orientation can move the
// conversation from the foot of the board back to individual racers.
function stories(board, strip, rows, opt) {
  const facts = highlights(rows, opt), seats = board.querySelectorAll('.res-row');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const { draw, interrupt } = speechRotation(rows, opt);
  let bubble, timer, factTimer, mode, paused = false, index = 0, quoteNext = false;
  function pop() {
    const line = draw();
    if (!line) return;
    const seat = seats[rows.indexOf(line.row)];
    // Keep the tail next to the speaker. Long punchlines may borrow the time
    // columns and the space above and below, without reflowing a single row.
    bubble = h('span', { class:'finish-speech' }, t(line.text));
    seat.append(bubble);
    seat.classList.add('speaking');
    positionBubble();
    timer = setTimeout(() => {
      bubble.classList.add('away');
      timer = setTimeout(() => {
        clearBubble();
        timer = setTimeout(pop, line.setup ? jitter(510, 1150) : jitter(2100, 5200));
      }, 180);
    }, jitter(3950, 5750) + t(line.text).length * 65);
  }
  function positionBubble() {
    if (!bubble) return;
    const seat = bubble.parentElement, name = seat.querySelector('.res-name');
    const left = Math.min(seat.clientWidth * .57, name.offsetLeft + name.offsetWidth + seat.clientWidth * .035);
    bubble.style.setProperty('--at', left + 'px');
  }
  function clearBubble() {
    bubble?.parentElement?.classList.remove('speaking');
    bubble?.remove();
    bubble = null;
  }
  function cycle() {
    const line = mode === 'compact' && (quoteNext || !facts.length) && draw();
    const pair = line ? [t(line.row.racer.name), '“' + t(line.text) + '”'] : facts.length && facts[index++ % facts.length];
    if (!pair) return;
    quoteNext = !line || line.setup;
    strip.replaceChildren(h('b', {}, pair[0]), h(line ? 'i' : 'span', {}, pair[1]));
    if (!motion.matches && (mode === 'compact' || facts.length > 1))
      factTimer = setTimeout(cycle, line ? jitter(4500, 6500) + t(line.text).length * 32 : 5400);
  }
  function stop() {
    clearTimeout(timer);
    clearTimeout(factTimer);
    clearBubble();
    interrupt();  // Don't resume with an orphaned punchline.
    mode = null;
  }
  function update() {
    const canSpeak = seats.length && board.clientWidth >= 280 && !motion.matches;
    const next = document.hidden || paused ? 'off' : canSpeak ? 'speech' : 'compact';
    const list = board.querySelector('.res-table');
    // Reserve the same amount whether the highlight is currently visible or not.
    const available = list && list.clientHeight + strip.offsetHeight + (strip.hidden ? 0 : parseFloat(getComputedStyle(strip).marginTop));
    const space = !list || available / (seats.length + 1) >= Math.max(28, board.clientWidth * .071);
    const hide = !space || (!facts.length && (canSpeak || motion.matches));
    if (next === mode && strip.hidden === hide) return positionBubble();
    stop();
    mode = next;
    strip.hidden = hide;
    if (mode === 'off') return;
    if (!hide) cycle();
    if (canSpeak) timer = setTimeout(pop, jitter(1100, 2700));
  }
  const visibility = () => { stop(); update(); };
  motion.addEventListener('change', visibility);
  document.addEventListener('visibilitychange', visibility);
  return { update, pause(value) { paused = value; update(); }, close() {
    stop();
    document.removeEventListener('visibilitychange', visibility);
    motion.removeEventListener('change', visibility);
  }};
}

export function finishScreen(M, opt) {
  const { results, buttons, track, cup, online, final, gp, pub, trialCc } = opt;
  const shared = results.filter(r => r.isPlayer).length > 1;
  const rows = results.map(r => ({
    ...r, name:r.name || r.racer?.name,
    color:r.color || PLAYER_COLORS[r.playerIndex] || PLAYER_COLORS[0],
    alias:r.alias || (!online && shared && r.isPlayer && M.app.playerName(r.playerIndex)),
    tag:online ? r.tag : r.isPlayer && (shared ? 'P' + (r.playerIndex + 1) : 'You'),
  }));
  if (!rows.length) {
    // A disconnected spectator can receive the room before its results.
    const panel = h('div', { class:'panel results' }, h('h1', {}, track?.name || 'Results'), h('div', { class:'foot' }, buttons));
    return { panel, el:h('div', { class:'screen-results' }, panel), onClose() {} };
  }
  const players = rows.filter(r => !final && r.isPlayer && r.stats).sort((a,b) => a.playerIndex - b.playerIndex);
  const strip = h('div', { class:'finish-highlight', hidden:true });
  let play;
  const stats = !!players.length && h('button', { class:'finish-stats', 'data-f':true,
    onclick:() => statsCover(M, players, value => play.pause(value)) },
    h('i', { 'aria-hidden':true }), 'Race stats');
  const columns = gp ? 'points' : final || (online && !pub) ? 'one' : 'two';
  const small = !trialCc && rows.length < 6;
  const board = h('section', { class:'finish-board ' + columns + (small ? ' small-field' : ''), style:small && '--field:' + rows.length },
    h('header', {}, h('div', {}, gp && h('small', {}, t('Race {race} of {total}', { race: gp.index + 1, total: gp.count })),
      h('h2', { class:'fit-result' }, (final ? cup : track)?.name || 'Results')), stats),
    standings(rows, opt), strip);
  const foot = h('div', { class:opt.guide ? 'foot guide-actions' : 'foot' }, buttons);
  const panel = h('div', { class:'panel results finish-grid' + (final ? ' cupres' : '') + (online ? ' ol-res' : '') + (trialCc ? ' trial-results' : '') },
    podium(rows, outcome(rows, opt), opt), board, foot);
  // The tunnel's panorama has painted casino names. Outside the race, use
  // the same translated photograph and overlay as the track chooser.
  const scene = track?.id === 'boring-tunnel' && locale !== 'en' ? track.thumb : track?.backdrop?.img || track?.thumb;
  const el = h('div', { class:'finish screen-results', style:scene ? `--scene:url("${new URL(scene, document.baseURI).href}");--scene-text:${scene === track.thumb && lettering(track.id).css || 'none'}` : '' },
    h('div', { class:'finish-paper', 'aria-hidden':true }, Array.from({ length:30 }, () =>
      h('i', { style:`left:${jitter(0,100)}%;top:${jitter(0,100)}%;transform:rotate(${jitter(0,360)}deg)` }))), panel);

  function layout() {
    const visible = [...foot.querySelectorAll('.btn')].filter(b => !b.hidden);
    // Another screen can join while a driver has Replay or Change racer focused.
    if (foot.contains(M.focusEl) && M.focusEl?.hidden) M.focus(visible.find(b => !b.disabled), false);
    const compact = matchMedia('(orientation:portrait), (max-height:500px)').matches;
    const timed = opt.guide && visible[1]?.classList.contains('timed-challenge');
    const cols = timed ? (visible.length === 5 ? 3 : 2) : compact || visible.length > 7 ? 3 : 2;
    const share = compact && visible.length === 8 && visible.find(b => b.classList.contains('share'));
    if (share) visible.splice(visible.indexOf(share), 1);
    foot.classList.toggle('share-beside', !!share);
    const main = timed ? 2 : visible[0]?.classList.contains('go') ? 1 : 0;
    // Leave the primary action full-width, then balance any short final row.
    const count = visible.length - main, last = count % cols;
    const pair = cols === 3 && last === 1 && count > 1;
    visible.forEach((button,i) => {
      const across = pair && i >= visible.length - 4 ? 2 : i >= visible.length - last ? last : cols;
      button.style.gridColumn = 'span ' + (i < main ? (share ? 4 : 6) : 6 / across);
      button.style.gridRow = '';
    });
    if (share) { share.style.gridColumn = '5 / 7'; share.style.gridRow = '1'; }
    // An end-aligned or centered label can overflow past the origin,
    // where scrollWidth misses it. Measure from the logical start in
    // either writing direction, then restore alignment before painting.
    const fit = [...panel.querySelectorAll('.fit-result, .btn-label, .badge, .finish-cols span')];
    panel.classList.add('measuring');
    for (const node of fit) node.style.fontSize = '';
    // The offer can name a device, which is long in some languages. Give it
    // one line or two, whichever leaves the larger letters.
    const offer = foot.querySelector('.finish-install:not([hidden])');
    if (offer) {
      offer.classList.remove('two-lines');
      const label = offer.querySelector('.btn-label'), size = parseFloat(getComputedStyle(label).fontSize);
      const two = Math.min(size, offer.clientHeight * .37);
      label.style.setProperty('--two', two + 'px');
      offer.classList.toggle('two-lines', two > size * label.clientWidth / label.scrollWidth);
    }
    // Optical sizing and flex layout can change advance widths when the
    // font shrinks. Recheck only the adjusted labels, with reads batched.
    let candidates = fit;
    for (let pass = 0; pass < 3 && candidates.length; pass++) {
      const sizes = candidates.map(node => node.scrollWidth > node.clientWidth && node.clientWidth ?
        parseFloat(getComputedStyle(node).fontSize) * (node.clientWidth - 1) / node.scrollWidth * .95 : null);
      candidates = candidates.filter((node,i) => {
        if (!sizes[i]) return false;
        node.style.fontSize = sizes[i] + 'px';
        return true;
      });
    }
    panel.classList.remove('measuring');
    play?.update();
  }
  const resize = new ResizeObserver(layout);
  const changes = new MutationObserver(records => {
    if (records.some(m => !m.target.classList.contains('btn-sub'))) layout();
  });
  return { el, panel, stillBackdrop:true, onOpen() {
    play = stories(board, strip, rows, opt);
    resize.observe(panel);
    changes.observe(foot, { childList:true, attributes:true, subtree:true, attributeFilter:['hidden'] });
    document.fonts.ready.then(() => { if (el.isConnected) layout(); });
  }, onLayout:layout, pauseStories: value => play?.pause(value), onClose() { resize.disconnect(); changes.disconnect(); play?.close(); }};
}
