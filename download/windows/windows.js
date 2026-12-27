import { refreshWindowsDownloads } from '../../src/site/windows-builds.js';
import { chose } from '../../src/site/visits.js';

const by = id => document.getElementById(id);
(() => {
  const root = by('win-guide');
  const panel = by('guide');
  const title = by('how');
  const actions = document.querySelector('.actions');
  const buttons = [...actions.querySelectorAll('[data-open]')];
  let current = null, requested = false;
  const show = (attr, key) => root.querySelectorAll('[data-' + attr + ']').forEach(node => {
    node.hidden = node.dataset[attr] !== key;
  });
  const browser = root.querySelectorAll('[name="win-browser"]');
  function chooseBrowser(key) {
    for (const option of browser) option.checked = option.value === key;
    show('browser', key);
  }
  const chrome = /Chrome\//.test(navigator.userAgent) && !/(Edg|OPR)\//.test(navigator.userAgent);
  chooseBrowser(chrome ? 'chrome' : 'edge');
  for (const item of browser) item.onchange = () => chooseBrowser(item.value);
  const edgeHelp = by('win-edge-help');
  if (edgeHelp) edgeHelp.hidden = !/Edg\//.test(navigator.userAgent);
  const alternatives = by('win-alternatives');
  const primaryFile = by('win-recommended');
  const files = by('win-files');
  const downloads = [...root.querySelectorAll('a[data-arch]')];
  for (const link of downloads) link.addEventListener('click', () => chose('direct', link.dataset.arch));
  const pc = by('win-pc');
  const suggestFile = arch => {
    const choice = downloads.find(a => a.dataset.arch === arch);
    if (!choice) return;
    const label = document.createElement('b');
    label.textContent = arch === 'universal' ? 'Recommended' : 'Recommended for this PC';
    primaryFile.replaceChildren(label,choice);
    files.replaceChildren(...downloads.filter(a => a !== choice));
    alternatives.open = false;
  };
  const example = by('win-example');
  if (example) {
    const shots = [...pc.querySelectorAll('.win-shot')];
    const other = by('win-other');
    const display = i => {
      example.querySelector('.win-whole').replaceChildren(shots[i].firstElementChild.cloneNode(true));
      by('win-caption').textContent = i ? 'Example 2 · Run anyway' : 'Example 1 · More info';
      other.textContent = i ? '← Previous example' : 'Next example →';
      other.onclick = () => display(1-i);
    };
    shots.forEach((shot,i) => shot.onclick = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || !example.showModal) return;
      event.preventDefault();
      display(i);
      example.showModal();
    });
    example.querySelector('button').onclick = () => example.close();
    // Keep the backdrop through the click. With closedby="any", WebKit can dismiss
    // on pointerup and send the same tap's click to a button underneath.
    const outside = event => {
      if (event.target !== example) return false;
      const box = example.getBoundingClientRect();
      return event.clientX < box.left || event.clientX >= box.right ||
        event.clientY < box.top || event.clientY >= box.bottom;
    };
    let startedOutside = false;
    example.onpointerdown = event => { startedOutside = outside(event); };
    example.onclick = event => { if (startedOutside && outside(event)) example.close(); };
  }
  function hideInstaller() {
    const direct = buttons.find(b => b.dataset.open === 'direct');
    const next = buttons.find(b => b !== direct);
    const moveFocus = current === direct || document.activeElement === direct;
    if (example?.open) example.close();
    if (current === direct) closeGuide();
    direct.remove();
    pc.remove();
    next.classList.replace('sky','gold');
    if (moveFocus) next.focus({preventScroll:true});
  }
  // Opening the alternatives or focusing a link locks the order, even if hints arrive late.
  let engaged = false;
  if (pc) for (const type of ['pointerdown','focusin','click']) {
    pc.addEventListener(type, () => { engaged = true; });
  }
  async function suggest() {
    const ua = navigator.userAgentData;
    if (!pc || ua?.platform !== 'Windows' || !ua.getHighEntropyValues) return;
    try {
      const {architecture, bitness, wow64} = await ua.getHighEntropyValues(['architecture', 'bitness', 'wow64']);
      // A 32-bit browser can be running on a 64-bit OS. Never infer Windows
      // bitness from the browser executable or legacy user-agent string.
      if (bitness === '32' && wow64 === false) return hideInstaller();
      if (engaged || bitness !== '64') return;
      if (architecture === 'x86') suggestFile('x64');
      if (architecture === 'arm') suggestFile('arm64');
    } catch { /* A manual selection is always available. */ }
  }
  function closeGuide() {
    panel.open = false;
    if (current) {
      current.setAttribute('aria-expanded', 'false');
      current.focus();
      current = null;
    }
  }
  function openGuide(button) {
    if (panel.open && current === button) return closeGuide();
    current = button;
    chose(button.dataset.open);
    if (!requested && button.dataset.open === 'direct') {
      requested = true;
      refreshWindowsDownloads(downloads).then(ok => { requested = ok; });
    }
    for (const other of buttons) other.setAttribute('aria-expanded', String(other === button));
    title.textContent = button.dataset.title;
    show('method', button.dataset.open);
    panel.open = true;
    title.focus({ preventScroll:true });
    // Keep both buttons available while revealing as much of the guide as fits.
    const bottom = panel.getBoundingClientRect().bottom + 16 - innerHeight;
    const top = actions.getBoundingClientRect().top - 16;
    if (bottom > 0 && top > 0) window.scrollBy(0, Math.min(bottom, top));
  }
  for (const button of buttons) {
    button.hidden = false;
    button.onclick = () => openGuide(button);
  }
  // Resolve once on load so a known 32-bit PC never needs to open an unsuitable guide.
  if (downloads.length) {
    suggestFile('universal');
    suggest();
  } else if (pc) hideInstaller();
  if (location.hash === '#install') buttons[0].click();   // from the game's own Download for Windows
  panel.ontoggle = () => { if (!panel.open) closeGuide(); };
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !example?.open && panel.open) closeGuide();
  });
})();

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
