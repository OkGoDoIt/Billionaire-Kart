import { chose } from '../../src/site/visits.js';

const by = id => document.getElementById(id);
const primary = by('primary'), linux = by('linuxSetup'), archive = by('archive');
const panels = new Map([[primary, by('guide')], [linux, by('linuxGuide')]]);
primary.hidden = false;

function showGuide(button) {
  for (const [trigger, panel] of panels) {
    panel.open = button === trigger;
    trigger.setAttribute('aria-expanded', String(panel.open));
  }
  if (button) {
    const panel = panels.get(button);
    panel.querySelector('summary').focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'start' });
  }
}
for (const [trigger, panel] of panels) {
  panel.querySelector('summary').onclick = event => {
    event.preventDefault();
    showGuide(null);
    trigger.focus();
  };
}
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  for (const [trigger, panel] of panels) {
    if (panel.open) {
      showGuide(null);
      trigger.focus();
      break;
    }
  }
});
linux.onclick = () => {
  if (panels.get(linux).open) return showGuide(null);
  chose('linux');
  showGuide(linux);
};
archive.onclick = () => chose('linux', 'download');

// Only the promoted Linux release includes all four public assets. Its feed
// identifies the Debian package. Deck uses the x64 folder from that same tag.
let generation = 0;
async function loadLinux() {
  const request = ++generation;
  if (panels.get(linux).open) {
    showGuide(null);
    by('play').focus();
  }
  linux.hidden = true;
  archive.removeAttribute('href');
  primary.classList.replace('sky', 'gold');
  try {
    const response = await fetch('https://billionaire-kart.okgodoit.com/download/linux.json', {
      credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return;
    const release = await response.json();
    const root = 'https://github.com/OkGoDoIt/Billionaire-Kart/releases/download/';
    if (request !== generation || !release || !/^\d+\.\d+\.\d+$/.test(release.version) ||
        !Number.isSafeInteger(release.build) || release.build < 1 ||
        !/^[a-f0-9]{40}$/.test(release.commit) || !/^[a-f0-9]{64}$/.test(release.sha256) ||
        release.tag !== 'linux-v' + release.version + '-' + release.build ||
        release.name !== 'billionaire-kart-linux-amd64.deb' ||
        release.url !== root + release.tag + '/' + release.name) return;
    archive.href = root + release.tag + '/billionaire-kart-linux-x64.tar.gz';
    primary.classList.replace('gold', 'sky');
    linux.hidden = false;
  } catch { /* Browser play and installation work independently of Linux releases. */ }
}
loadLinux();
addEventListener('pageshow', event => { if (event.persisted) loadLinux(); });

// Only offer a local install on desktop Linux. Someone reading on a phone needs the Deck steps.
let offer, pending = false;
addEventListener('beforeinstallprompt', event => {
  if (!event.prompt || !/Linux/i.test(navigator.userAgent) || /Android/i.test(navigator.userAgent)) return;
  event.preventDefault();
  offer = event;
});
addEventListener('appinstalled', () => {
  offer = null;
  showGuide(null);
  primary.hidden = true;
  by('appNote').textContent = 'Web app installed in Chrome.';
  by('play').focus();
});
primary.onclick = async () => {
  if (pending || primary.hidden) return;
  if (panels.get(primary).open) return showGuide(null);
  chose('webapp');
  if (!offer) return showGuide(primary);
  showGuide(null);
  const event = offer;
  offer = null; // The browser accepts each offer only once.
  pending = true;
  try {
    await event.prompt();
    if ((await event.userChoice)?.outcome !== 'accepted' && !primary.hidden) showGuide(primary);
  } catch {
    if (!primary.hidden) showGuide(primary);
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
