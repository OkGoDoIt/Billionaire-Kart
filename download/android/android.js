const by = id => document.getElementById(id);
// The game's install sheet shows the steps for this browser.
const webAction = by('homeAction');
const platform = navigator.userAgentData?.platform;
const android = platform ? /^android$/i.test(platform) : /Android/i.test(navigator.userAgent);
webAction.hidden = !android || !matchMedia('(any-pointer: coarse)').matches || matchMedia('(display-mode: standalone)').matches;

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
