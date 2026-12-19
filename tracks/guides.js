import { aimToPlay, connectRaces, warm } from '../src/site/warm.js';

const find = selector => document.querySelector(selector);

const play = find('.mast .btn');
const course = play.dataset.race;
connectRaces();
const prepare = () => warm(course);
for (const link of document.querySelectorAll('a[href^="/play"]')) {
  for (const event of ['pointerenter', 'pointerdown', 'focus']) link.addEventListener(event, () => aimToPlay(course), { once: true });
}
// Give the opening picture priority. Only the selected course is needed.
if (document.visibilityState === 'visible') setTimeout(prepare, 1200);
else document.addEventListener('visibilitychange', prepare, { once: true });

const send = find('.send');
const url = find('link[rel="canonical"]').href;
let timer;
send.hidden = false;
send.addEventListener('click', async () => {
  if (navigator.share) {
    try {
      await navigator.share({ title: document.title, url });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  try { await navigator.clipboard.writeText(url); }
  catch { window.prompt('Copy this link', url); return; }
  find('.copied').textContent = 'Link copied!';
  clearTimeout(timer);
  timer = setTimeout(() => { find('.copied').textContent = ''; }, 2000);
});

// Each souvenir is local to this visit. The story itself is printed in full in the page.
const story = find('.story'), gag = find('.gag'), punch = find('.punch');
const twists = {
  report: [
    ['Rollback failed. The kart can only go forward.', 'Open a ticket'],
    ['Ticket closed as “working as intended.”', 'Escalate to a human'],
    ['Searching the org chart… No results.', 'Roll back deploy'],
  ],
  window: [
    ['He’s emptied the Recycle Bin and turned it into a shortcut.', 'Undo'],
    ['Restored 1 driver. Your printer still needs one.', 'Move to trash'],
  ],
  exchange: [
    ['You bought the dip. We found a deeper one.', 'Average down'],
    ['Congratulations, you now own 100% of a very wet pier.', 'Start a new coin'],
    ['New ticker. Same pier.', 'Buy the dip'],
  ],
  bill: [
    ['Summary ready. Half a lake saved.', 'Make it one word'],
    ['“Dry.”', 'Refill lake'],
    ['Thank you for waiting 400 years.', 'Summarize my bill'],
  ],
  filing: [
    ['The public record is now public. Please keep it to yourself.', 'Redact expenses'],
    ['We take transparency very seriously. Hold this up to the light.', 'Follow the money'],
  ],
  listing: [
    ['Good news. Your office moved closer. It’s on the Moon.', 'Ask about schools'],
    ['The nearest elementary school is only one planet away.', 'Book a viewing'],
    ['Your viewing is scheduled for the next launch window. Bring a sandwich.', 'Check the commute'],
  ],
  chat: [
    ['You’re absolutely right. I should have asked whether the kart has legs.', 'Think harder'],
    ['I checked 47 sources. They all cite my first answer.', 'Try a smaller model'],
    ['“Drive.”', 'Regenerate response'],
  ],
  summit: [
    ['Global Head of Listening', 'Promote me'],
    ['Deputy Chair of Chairs', 'Promote me'],
    ['Unelected · All access', 'Print badge'],
  ],
  postcard: [
    ['Welcome home. Your accountant has already cleared customs.', 'Amend declaration'],
    ['Under “dependents” you may list up to three yachts.', 'Declare nothing'],
  ],
  memo: [
    ['“Come in.” · 12,480 tokens', 'Make it sound human'],
    ['“Hey team! Come in.” · 82,144 tokens', 'Send to everyone'],
    ['Employee of the month! Finance has suspended your account.', 'Make this email shorter'],
  ],
  transit: [
    ['Cars coupled. Each driver can now enjoy a window seat.', 'Invent a steering wheel'],
    ['Uncoupled. Please allow an extra 45 minutes.', 'Increase capacity'],
  ],
  keynote: [
    ['Charging. Your kart will be ready to drive as soon as you stop charging it.', 'Unplug'],
    ['Battery at 1%. Good for one more thing.', 'Charge your kart'],
  ],
};

if (gag) {
  const type = Object.keys(twists).find(k => story.classList.contains(k));
  const steps = twists[type];
  let index = 0;
  gag.hidden = false;
  story.classList.add('js');
  gag.onclick = () => {
    const [message, label] = steps[index];
    index = (index + 1) % steps.length;
    story.dataset.step = index;
    story.classList.toggle('acted', index > 0);
    punch.textContent = message;
    gag.textContent = label;
    if (type === 'exchange') {
      find('.ticker strong').textContent = ['$1.00', '$0.40', '$0.01'][index];
      find('.ticker small').textContent = 'Lap ' + (index + 1);
    }
    if (type === 'bill') {
      const level = [100, 51, 2][index];
      find('.reading strong').textContent = level + '%';
      find('#lake').value = level;
    }
  };
}
if (find('.festival')) {
  story.onchange = () => {
    const packed = story.querySelectorAll(':checked').length;
    punch.textContent = ['', 'Two more things to bring.', 'One more thing to bring.', 'You forgot the ice. That’ll be $40.'][packed];
  };
}
document.documentElement.classList.add('js');

// Never fade a picture into a blank player. Pause on scroll, when the tab is
// hidden, or while the visitor watches a lap. A deliberate pause survives all three.
const frame = find('.flyby');
if (frame) {
  const tour = frame.querySelector('video'), button = frame.querySelector('button');
  const race = find('.race-video'), calm = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false, ready = false, pending = false, manual = false;
  let paused = calm.matches || !!navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType);
  const show = playing => {
    frame.classList.toggle('playing', playing);
    button.setAttribute('aria-label', playing ? 'Pause flyby' : 'Play flyby');
    button.hidden = false;
  };
  const update = () => {
    if (paused || !visible || document.hidden || (race && !race.paused)) {
      tour.pause();
      show(false);
      return;
    }
    if (!ready || pending || !tour.paused) return;
    if (!tour.src) tour.src = tour.dataset.src;
    pending = true;
    tour.play().catch(error => {
      if (error.name !== 'AbortError') paused = true;
      show(false);
    }).finally(() => { pending = false; });
  };
  tour.onplaying = () => {
    if (paused || document.hidden || !visible) { update(); return; }
    show(true);
    const reveal = () => { if (!tour.paused) frame.classList.add('started'); };
    if (tour.requestVideoFrameCallback) tour.requestVideoFrameCallback(reveal);
    else requestAnimationFrame(reveal);
  };
  tour.onpause = () => show(false);
  tour.onerror = () => {
    frame.classList.remove('started', 'playing');
    button.hidden = true;
    paused = true;
  };
  button.onclick = () => {
    paused = !tour.paused;
    manual = ready = true;
    if (!paused) race?.pause();
    update();
  };
  show(false);
  setTimeout(() => { ready = true; update(); }, 1000);
  calm.addEventListener('change', () => { if (calm.matches && !manual) { paused = true; update(); } });
  document.addEventListener('visibilitychange', update);
  race?.addEventListener('play', update);
  race?.addEventListener('pause', update);
  new IntersectionObserver(([entry]) => {
    visible = entry.intersectionRatio >= .15;
    update();
  }, { threshold: [0, .15] }).observe(frame);
}
