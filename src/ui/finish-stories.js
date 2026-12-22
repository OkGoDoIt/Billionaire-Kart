import { t, locale, fmtGap } from '../i18n/index.js';
import { extraLines, encore, asides, callbacks, rivalLines } from '../content/finish-lines.js';
import { fmtTime } from '../core/util.js';
import { SPEED_UNIT, speedShown } from '../core/units.js';

export const measures = [
  ['hitsGiven', 'Hostile takeovers'], ['hitsTaken', 'Lawsuits weathered'], ['drifts', 'Drifts'],
  ['boosts', 'Boosts'], ['overtakes', 'Overtakes'], ['topSpeed', 'Top speed'], ['coins', 'Coins banked'],
  ['airtime', 'Air time'], ['items', 'Items used'],
];
const valueOfStat = (key, n) => key === 'topSpeed' ? `${speedShown(n)} ${SPEED_UNIT}` :
  key === 'airtime' ? t('{time} s', { time:n.toFixed(1) }) : String(n);

export function photoFinish(rows) {
  const timed = rows.filter(r => !r.estimated && Number.isFinite(r.time));
  let photo;
  for (let i = 1; i < timed.length; i++) {
    const ahead = timed[i - 1], behind = timed[i], gap = behind.time - ahead.time;
    if ((ahead.isPlayer || behind.isPlayer || i === 1) && gap >= 0 && gap <= 0.30 && (!photo || gap < photo.gap))
      photo = { ahead, behind, gap };
  }
  return photo;
}

// Keep each local player's best story near the front, even if one driver swept every category.
export function highlights(rows, { final, trialCc, online }) {
  const facts = [];
  if (final) {
    for (const r of rows) {
      const wins = r.places?.filter(p => p === 1).length;
      if (wins) facts.push([r.name, wins === r.places.length ? 'Won every race!' : t(wins === 1 ? '{count} win' : '{count} wins', { count:wins })]);
      else if (r.places?.length && r.places.every(p => p <= 3)) facts.push([r.name, 'On every podium']);
    }
    if (rows[1]) facts.push(rows[0].points === rows[1].points ? ['Tied on points', 'Decided on countback'] :
      ['Winning margin', t('{count} pts', { count:rows[0].points - rows[1].points })]);
    return facts;
  }
  const timed = rows.filter(r => !r.estimated && Number.isFinite(r.time));
  if (online) {
    const spread = n => fmtGap(timed[n - 1].time - timed[0].time);
    if (timed.length >= 3) facts.push(['Top three', t('{gap} apart', { gap:spread(3) })]);
    if (timed.length > 3) facts.push(['First to last finisher', spread(timed.length)]);
    if (timed.length === 2) facts.push(['Winning margin', spread(2)]);
    return facts;
  }
  const local = rows.filter(r => r.isPlayer && r.stats);
  const queues = local.map(r => {
    const peers = r.estimated ? [] : timed.filter(p => p !== r);
    return measures.flatMap(([key, label]) => {
      const n = r.stats[key];
      if (!n || key === 'hitsTaken' || (key === 'airtime' && n < .1)) return [];
      const values = peers.map(p => p.stats?.[key]).filter(Number.isFinite);
      const avg = values.length && values.reduce((a,b) => a+b, 0) / values.length;
      const score = values.length ? (n - avg) / Math.max(avg, 1) : key === 'topSpeed' ? 1 : 0;
      const lead = values.length && n > Math.max(...values);
      const unit = key === 'items' ? 'items' : key === 'coins' ? 'coins' : label.toLowerCase();
      const fact = locale !== 'en' ? t('{stat} · {value}', { stat:t(label), value:valueOfStat(key, n) }) : valueOfStat(key, n) + ' ' + (n === 1 ? unit.replace(/s$/, '') : unit);
      const line = local.length > 1 ? [r.tag + ' · ' + r.name, fact] :
        lead && values.length === peers.length ? [fact, key === 'topSpeed' ? 'Fastest among finishers' : 'Most among finishers'] : [label, valueOfStat(key, n)];
      return [{ score, line }];
    }).sort((a, b) => b.score - a.score);
  });
  for (let i = 0; queues.some(q => q[i]); i++)
    facts.push(...queues.map(q => q[i]).filter(Boolean).sort((a,b) => b.score - a.score).map(f => f.line));
  if (!trialCc) {
    const lap = timed.filter(r => Number.isFinite(r.bestLap)).sort((a,b) => a.bestLap - b.bestLap)[0];
    if (lap) facts.splice(2, 0, ['Fastest lap', lap.name + ' · ' + fmtTime(lap.bestLap)]);
  }
  return facts;
}

// Draw without replacement. A bigger weight makes an early turn more likely.
// Treat rival banter as one turn so the reply always follows its setup.
export function dialogue(rows, { trialCc, trialBest, final, online, waiting, phones, track }, recent = [], opener, random = Math.random) {
  const [first, second] = rows, turns = [], lines = [];
  const id = r => r?.racer?.id;
  const add = (row, text, weight, answer) => {
    if (!text) return;
    const order = -Math.log(1 - random()) / weight;
    turns.push({ row, text, order, answer });
  };
  const duel = !first?.estimated && !second?.estimated && rivalLines.find(([a,b]) => a === id(first) && b === id(second));
  if (duel) add(first, duel[2], 18, duel[3]);
  const gap = !final && second && !first.estimated && !second.estimated ? Math.round((second.time - first.time) * 1000) : Infinity;
  for (const row of rows) {
    const key = id(row), stats = row.stats || {}, classic = row.racer?.barks;
    const win = trialCc ? trialBest == null || row.time <= trialBest : row.rank === 1 && !row.estimated;
    const outcome = row.estimated ? 2 : win ? 0 : 1;
    const options = [classic?.[win ? 'win' : 'lose'], extraLines[key]?.[outcome], encore[key]?.[outcome]].filter(Boolean);
    const cues = {
      close:row === first && gap <= 300, near:row === second && gap === 25, second:row === second && gap <= 300,
      trial:trialCc, ghost:trialCc && trialBest != null, pb:trialCc && trialBest != null && row.time < trialBest,
      cup:final && win, tie:final && row.rank <= 2 && first.points === second?.points, lossCup:final && !win,
      coins:stats.coins >= 10, air:stats.airtime >= 1, boosts:stats.boosts >= 5, pass:stats.overtakes === 11,
      drift:stats.drifts === 7, hit:stats.hitsGiven === 5, zeroDrifts:stats.drifts === 0 && !row.estimated,
      dnf:row.estimated, samAd:row.estimated, waiting, third:row.rank === 3, guest:online && !win,
      last:!trialCc && row.rank === rows.length, silver:row.rank === 2, atSea:track?.id === 'international-waters',
      phone:phones, cash:row.after > row.before,
    };
    const relevant = row.isPlayer || row === first || (row === second && gap <= 300);
    for (const [cue, [who, text]] of Object.entries(callbacks))
      if (who === key && cues[cue]) add(row, text, relevant ? 8 : 5);
    for (const text of options) add(row, text, relevant ? 4 : 2);
    for (const text of [extraLines[key]?.[3], asides[key]]) add(row, text, 1);
  }
  turns.sort((a, b) => a.order - b.order);
  let [previous, last, lastText] = recent;
  while (turns.length) {
    // Give other racers a turn, including across shuffles. Smaller fields
    // can run out of alternatives near the end of a pass.
    const fresh = t => lines.length || (t.text !== opener && t.text !== lastText);
    let i = turns.findIndex(t => fresh(t) && t.row !== last && t.row !== previous);
    if (i < 0) i = turns.findIndex(t => fresh(t) && t.row !== last);
    if (i < 0) i = turns.findIndex(fresh);
    const { row, text, answer } = turns.splice(Math.max(0, i), 1)[0];
    lines.push({ row, text, setup:!!answer });
    if (answer) lines.push({ row:second, text:answer, reply:true });
    previous = answer ? row : last;
    last = answer ? second : row;
  }
  return lines;
}

let lastOpener;
export function speechRotation(rows, options, random = Math.random) {
  let deck = [], previous, last, lastText;
  return {
    draw() {
      if (!deck.length) {
        deck = dialogue(rows, options, [previous, last, lastText], lastOpener, random);
        lastOpener = deck[0]?.text;
      }
      const line = deck.shift();
      previous = last;
      last = line?.row;
      lastText = line?.text;
      return line;
    },
    interrupt() { if (deck[0]?.reply) deck.shift(); },
  };
}
