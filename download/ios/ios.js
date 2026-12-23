import { chose } from '../../src/site/visits.js';

const by = id => document.getElementById(id);
const guide = by('guide');
const actions = document.querySelectorAll('[data-guide]');
let selected;

function closeGuide() {
  guide.open = false;
  selected.setAttribute('aria-expanded', 'false');
  selected.focus();
}

for (const button of actions) {
  button.hidden = false;
  button.onclick = () => {
    if (guide.open && selected === button) return closeGuide();
    selected?.setAttribute('aria-expanded', 'false');
    selected = button;
    chose(button.id);
    button.setAttribute('aria-expanded', 'true');
    by('how').textContent = button.textContent;
    for (const section of guide.querySelectorAll('section')) section.hidden = section.id !== button.dataset.guide;
    guide.open = true;
    by('how').focus({ preventScroll: true });
    guide.scrollIntoView({ block: 'start' });
  };
}
if (location.hash === '#install') by('primary').click();   // from the game's own Install with TestFlight
by('how').onclick = event => {
  event.preventDefault();
  closeGuide();
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && guide.open) closeGuide();
});

const device = by('device');
device.value = /iPad/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : 'iPhone';
function share() {
  by('shareStep').innerHTML = device.value === 'iPad'
    ? 'Tap <b>Share</b>, then <b>View More</b> if needed.'
    : 'Open the page menu, tap <b>Share</b>, and scroll down.';
  by('webAppSteps').querySelector('.game-install').hidden = device.value !== 'iPad';
}
device.onchange = share;
share();

// The poster stays under the film until the first frame is ready, and returns on failure.
const film = by('film'), motion = by('motion'), art = by('art');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const autoplay = () => !reduced.matches && !navigator.connection?.saveData;
let wanted = autoplay(), visible = false, attempt = 0;

function paint() {
  const running = wanted && visible && !document.hidden && !film.paused && film.readyState >= 2;
  film.classList.toggle('playing', running);
  motion.classList.toggle('held', !running);
  motion.setAttribute('aria-label', running ? 'Pause the film' : 'Play the film');
  motion.hidden = !!film.error || (wanted && !running);
}
function apply() {
  const current = ++attempt;
  if (!wanted || !visible || document.hidden || film.error) {
    film.pause();
    return paint();
  }
  if (!film.src) film.src = film.dataset.localFilm || '../../assets/site/hero.mp4';
  film.play().catch(() => {
    if (current !== attempt) return;
    wanted = false;
    paint();
  });
}
film.onplaying = () => film.requestVideoFrameCallback ? film.requestVideoFrameCallback(paint) : paint();
film.onpause = paint;
film.onwaiting = () => film.classList.remove('playing');
film.onerror = () => {
  film.classList.remove('playing', 'opening');
  motion.hidden = true;
};
film.ontransitionend = () => film.classList.remove('opening');
motion.onclick = () => {
  film.classList.remove('opening');
  wanted = !wanted;
  apply();
};
reduced.onchange = () => { wanted = autoplay(); apply(); };
document.addEventListener('visibilitychange', apply);
window.addEventListener('pageshow', apply);
paint();
art.decode().catch(() => {}).then(() => {
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    apply();
  }).observe(art);
});
