import { t } from '../src/i18n/index.js';
import { shared } from '../src/site/visits.js';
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
let timer;
send.hidden = false;
send.addEventListener('click', async () => {
  const url = find('meta[property="og:url"]').content;
  if (navigator.share) {
    try {
      const title = course === 'apple-park' ? find('meta[property="og:title"]').content : document.title;
      await navigator.share({ title, url });
      shared(course, 'shared');
      return;
    } catch (error) {
      if (error.name === 'AbortError') return shared(course, 'cancelled');
    }
  }
  try { await navigator.clipboard.writeText(url); }
  catch { window.prompt(t('Copy this link'), url); return shared(course, 'manual'); }
  shared(course, 'copied');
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
    ['Charging. Your kart will be ready to drive as soon as you stop charging it.', 'Ask Siri to unplug it'],
    ['Siri unplugged your refrigerator.', 'Unplug the kart yourself'],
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
      find('.ticker small').textContent = t('Lap {number}', { number: index + 1 });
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
  const thrifty = !!navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType);
  let visible = false, choice = null, picture = null, attempt = 0;
  const wanted = () => (choice ?? !(calm.matches || thrifty)) && visible && !document.hidden && (!race || race.paused);
  const show = playing => {
    frame.classList.toggle('playing', playing);
    button.setAttribute('aria-label', playing ? 'Pause flyby' : 'Play flyby');
    button.hidden = false;
  };
  // Like the homepage, Safari can display a silent MP4 as an animated image
  // when video autoplay is unavailable. Keep the still until it actually loads.
  function removePicture() {
    if (!picture) return;
    picture.remove();
    picture = null;
    frame.classList.remove('started');
  }
  function asPicture() {
    if (picture || !/^Apple/.test(navigator.vendor)) return;
    const img = picture = new Image();
    img.alt = '';
    img.className = 'moving';
    img.onload = () => {
      if (img !== picture || !wanted() || !tour.paused) return;
      tour.after(img);
      frame.classList.add('started');
      show(true);
    };
    img.onerror = () => { if (img === picture) removePicture(); };
    img.src = tour.dataset.src;
  }
  function update() {
    if (!wanted()) {
      attempt++;
      tour.pause();
      removePicture();
      show(false);
      return;
    }
    if (!tour.paused || picture?.isConnected) return;
    const id = ++attempt;
    tour.muted = true;
    if (!tour.src) tour.src = tour.dataset.src;
    tour.play().catch(error => {
      if (id !== attempt || !wanted()) return;
      show(false);
      if (error.name === 'NotAllowedError') asPicture();
    });
  }
  tour.onplaying = () => {
    if (!wanted()) return update();
    if (tour.paused) return;
    removePicture();
    frame.classList.add('started');
    show(true);
  };
  tour.onpause = () => { if (tour.paused && !picture?.isConnected) show(false); };
  tour.onerror = () => {
    removePicture();
    frame.classList.remove('started');
    show(false);
  };
  // The whole picture is a tap target. Keep the button for keyboard and VoiceOver.
  frame.onclick = () => {
    choice = !frame.classList.contains('playing');
    if (choice) {
      if (tour.error) tour.load();
      race?.pause();
    }
    update();
  };
  show(false);
  calm.addEventListener('change', () => { if (choice !== false) choice = null; update(); });
  document.addEventListener('visibilitychange', update);
  window.addEventListener('pageshow', update);
  race?.addEventListener('play', update);
  race?.addEventListener('pause', update);
  // Retry synchronously on a user gesture. A refusal isn't a deliberate pause.
  for (const type of ['touchend', 'click', 'keydown']) {
    document.addEventListener(type, e => {
      if (!frame.contains(e.target) && !race?.contains(e.target) && tour.paused && wanted()) update();
    }, { passive: true });
  }
  new IntersectionObserver(entries => {
    visible = entries.at(-1).intersectionRatio >= .15;
    update();
  }, { threshold: [0, .15] }).observe(frame);
}
