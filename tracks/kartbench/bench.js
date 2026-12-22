import '../../src/site/public.js';
import { t } from '../../src/i18n/index.js';

const $ = selector => document.querySelector(selector);
const lane = $('#lane'), length = lane.getTotalLength(), run = $('#run');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const reviews = [
  ['100% · Ready for the road!', 'Now let’s try a road it hasn’t seen before.'],
  ['100% · A new world record!', 'We checked. It’s the same world record.'],
  ['100% · Promoted to senior driver.', 'Still hasn’t met a second road.'],
];
const crashes = [
  ['0% · It memorized the road.', 'It hit the cone. The cone has requested a human driver.'],
  ['0% · Same cone. Same crash.', 'The cone is now our most experienced employee.'],
  ['0% · The cone saw this coming.', 'We’re putting the cone in charge of safety.'],
];
const reports = [
  ['100%* · Perfect again!', '*We left out the run where it hit the cone.'],
  ['100%* · Peer reviewed.', '*Our other kart agreed to leave out the crash.'],
  ['100%* · Three cheers!', '*The cone voted against publication.'],
];
let step = 0, round = 0;

function pose(x, y, angle) {
  return 'translate(' + x + ' ' + y + ') rotate(' + angle + ')';
}

function draw(t, moved) {
  // The kart always follows its memorized line, even with a cone across it.
  const impact = length - 205;
  const d = Math.min(t * length, moved ? impact : length);
  const p = lane.getPointAtLength(d), q = lane.getPointAtLength((d + 1) % length);
  const hit = Math.max(0, (t * length - impact) / 205);
  const bounce = Math.sin(hit * Math.PI);
  const angle = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI;
  $('#kart').setAttribute('transform', pose(p.x + (moved ? 16 * hit : 0), p.y, angle + (moved ? 15 * bounce : 0)));
  $('#cone').setAttribute('transform', moved
    ? pose(536 - 78 * hit, 215 + 83 * Math.min(1, t * 7) - 23 * bounce, -105 * hit)
    : pose(536, 215, 0));
}

function verdict([title, note], score, next) {
  $('.score strong').textContent = score;
  $('.verdict h2').textContent = title;
  $('.verdict p').textContent = note;
  run.textContent = next;
  run.removeAttribute('aria-disabled');
}

run.addEventListener('click', () => {
  if (run.hasAttribute('aria-disabled')) return;
  if (step === 2) {
    verdict(reports[round], '100%*', 'Run again');
    round = (round + 1) % reviews.length;
    step = 0;
    return;
  }
  const moved = step === 1;
  run.setAttribute('aria-disabled', 'true');
  run.textContent = 'Testing…';
  $('.score strong').textContent = '…';
  const start = performance.now();
  function frame(now) {
    const t = reduced.matches ? 1 : Math.min(1, Math.max(0, now - start) / 1900);
    draw(t, moved);
    if (t < 1) return requestAnimationFrame(frame);
    if (moved) verdict(crashes[round], '0%', 'Exclude failed run');
    else verdict(reviews[round], '100%', 'Move one cone');
    step++;
  }
  frame(start);
});
$('.controls').hidden = false;

$('#share').addEventListener('click', async () => {
  const url = $('meta[property="og:url"]').content;
  $('.receipt').textContent = '';
  if (navigator.share) {
    try { await navigator.share({ title: t('Billionaire Kart · KartBench'), url }); return; }
    catch (error) { if (error.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(url);
    $('.receipt').textContent = 'Test link copied!';
  } catch { window.prompt(t('Copy this test link'), url); }
});
