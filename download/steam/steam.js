const by = id => document.getElementById(id);
const primary = by('primary'), guide = by('guide');
primary.hidden = false;

function showGuide(open) {
  guide.open = open;
  primary.setAttribute('aria-expanded', String(open));
  if (open) {
    guide.querySelector('summary').focus({ preventScroll: true });
    guide.scrollIntoView({ block: 'start' });
  } else primary.focus();
}
guide.querySelector('summary').onclick = event => {
  event.preventDefault();
  showGuide(false);
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && guide.open) showGuide(false);
});

// Only offer a local install on desktop Linux. Someone reading on a phone needs the Deck steps.
let offer, pending = false;
addEventListener('beforeinstallprompt', event => {
  if (!event.prompt || !/Linux/i.test(navigator.userAgent) || /Android/i.test(navigator.userAgent)) return;
  event.preventDefault();
  offer = event;
});
addEventListener('appinstalled', () => {
  offer = null;
  guide.open = false;
  primary.hidden = true;
  by('appNote').textContent = 'Web app installed in Chrome.';
  by('play').focus();
});
primary.onclick = async () => {
  if (pending || primary.hidden) return;
  if (guide.open || !offer) return showGuide(!guide.open);
  const event = offer;
  offer = null; // The browser accepts each offer only once.
  pending = true;
  try {
    await event.prompt();
    if ((await event.userChoice)?.outcome !== 'accepted' && !primary.hidden) showGuide(true);
  } catch {
    if (!primary.hidden) showGuide(true);
  } finally {
    pending = false;
  }
};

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
  if (!film.src) film.src = '../../assets/site/hero.mp4';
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
