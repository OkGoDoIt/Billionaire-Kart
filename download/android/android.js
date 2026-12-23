import { certificate, validRelease } from './release.js';
import { chose } from '../../src/site/visits.js';

const by = id => document.getElementById(id);
const primary = by('primary'), guide = by('guide');
// The web game's own install sheet knows which browser prompt is available.
const webAction=by('homeAction');
const platformID=navigator.userAgentData?.platform;
const androidBrowser=platformID?/^android$/i.test(platformID):/Android/i.test(navigator.userAgent);
webAction.hidden=!androidBrowser||!matchMedia('(any-pointer: coarse)').matches||matchMedia('(display-mode: standalone)').matches;
webAction.classList.replace('sky', 'gold');
webAction.parentElement.classList.toggle('withHome',!webAction.hidden);
function showGuide(open) {
  guide.open = open;
  primary.setAttribute('aria-expanded', String(open));
  if (open) {
    chose(primary.id);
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

// Only offer an installer with a complete release record. Browser play works independently.
async function prepareDownload() {
  const response = await fetch('../android.json', { cache: 'no-cache' });
  if (!response.ok) return;
  const release = await response.json();
  if (!validRelease(release)) return;
  const file = await fetch('../' + release.name, {method: 'HEAD', cache: 'no-cache'});
  const length = file.headers.get('Content-Length');
  if (!file.ok || file.redirected || /text\/html/i.test(file.headers.get('Content-Type')) ||
      (length !== null && !file.headers.get('Content-Encoding') && Number(length) !== release.size)) return;
  const { setupGuide } = await import('./guide.js');
  const link = by('apkFile');
  link.href = '../' + release.name;
  link.download = release.name;
  link.onclick = () => chose(primary.id, link.id);
  for (const label of guide.querySelectorAll('[data-filename]')) label.textContent = release.name;
  by('mb').textContent = (release.size / 1e6).toFixed(1);
  by('appVersion').textContent = release.version;
  by('build').textContent = release.build;
  by('apkHash').textContent = release.sha256;
  by('certificateHash').textContent = certificate;
  setupGuide(by, guide, primary, step => chose(primary.id, step));
  primary.onclick = () => showGuide(!guide.open);
  primary.hidden = false;
  webAction.classList.replace('gold', 'sky');
  if (location.hash === '#install') showGuide(true);   // from the game's own Download for Android
}
prepareDownload().catch(() => { /* Offline or incomplete release. Keep web play available. */ });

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
