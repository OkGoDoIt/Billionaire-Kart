import { chose, commandTaken } from '../../src/site/visits.js';

const by = id => document.getElementById(id);
const primary = by('primary'), options = by('options'), guide = by('guide');
const stage = document.querySelector('.stage'), group = primary.closest('.installGroup');
const methods = [...options.querySelectorAll('.method')];
const visibleMethods = () => methods.filter(item => !item.hidden);
const releaseRoot = 'https://github.com/OkGoDoIt/Billionaire-Kart/releases/download/';
let current = null, base = '', cpu = '';
primary.hidden = false;

// Only the archive promotion writes this feed, after all four GitHub assets are public.
// Build the URLs locally from a validated version. Snap and browser installs work without this feed.
async function loadRelease() {
  try {
    const response = await fetch('https://billionaire-kart.okgodoit.com/download/linux.json', {
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return;
    const r = await response.json();
    if (!/^\d+\.\d+\.\d+$/.test(r.version) || !Number.isSafeInteger(r.build) || r.build < 1 ||
        !/^[a-f0-9]{40}$/.test(r.commit) || !/^[a-f0-9]{64}$/.test(r.sha256) ||
        r.tag !== 'linux-v' + r.version + '-' + r.build ||
        r.url !== releaseRoot + r.tag + '/billionaire-kart-linux-amd64.deb') return;
    base = releaseRoot + r.tag + '/billionaire-kart-linux-';
    for (const method of methods) method.hidden = false;
    fit();
  } catch { /* The game and the web app work independently of the package server. */ }
}
loadRelease();

// Keep both downloads available. Some browsers report x86_64 on all Linux devices.
async function processorHint() {
  const ua = navigator.userAgentData;
  if (!ua || ua.platform !== 'Linux' || ua.mobile || !ua.getHighEntropyValues) return;
  const info = await ua.getHighEntropyValues(['architecture', 'bitness']);
  if (info.bitness === '64') cpu = info.architecture === 'arm' ? 'arm64' : info.architecture === 'x86' ? 'x64' : '';
}
processorHint().catch(() => {});

function fit() {
  stage.style.removeProperty('margin-bottom');
  if (!options.hidden) {
    const extra = options.getBoundingClientRect().bottom - stage.getBoundingClientRect().bottom + 24;
    if (extra > parseFloat(getComputedStyle(stage).marginBottom)) stage.style.marginBottom = extra + 'px';
  }
}
function closeInstall(focus = true) {
  options.hidden = guide.hidden = true;
  current = null;
  primary.setAttribute('aria-expanded', 'false');
  fit();
  if (focus) primary.focus();
}
function choose(btn) {
  const route = btn.dataset.route, download = route === 'deb' || route === 'folder';
  if (download && !base) return;
  const template = by(route);
  const content = template.content.cloneNode(true);
  if (download) {
    const files = by('files').content.cloneNode(true);
    for (const item of files.querySelectorAll('[data-cpu]')) {
      const arch = item.dataset.cpu;
      const a = item.querySelector('a');
      a.href = base + (route === 'folder' ? arch + '.tar.gz' : (arch === 'x64' ? 'amd64' : arch) + '.deb');
      a.onclick = () => chose(route, arch);
      if (cpu === arch) {
        item.parentElement.prepend(item);
        a.append(' · This device');
      }
    }
    content.querySelector('.choose').append(files);
  }
  current = btn;
  chose(route);
  options.hidden = true;
  guide.hidden = false;
  by('how').textContent = template.dataset.title;
  by('instructions').replaceChildren(content);
  primary.setAttribute('aria-expanded', 'true');
  fit();
  by('how').focus({ preventScroll: true });
  guide.scrollIntoView({ block: 'nearest' });
}
function openInstall(keyboard) {
  const active = current || methods[0];
  current = null;
  options.hidden = false;
  guide.hidden = true;
  primary.setAttribute('aria-expanded', 'true');
  fit();
  if (keyboard) active.focus({ preventScroll: true });
  options.scrollIntoView({ block: 'nearest' });
}
primary.onclick = e => options.hidden && guide.hidden ? openInstall(e.detail === 0) : closeInstall();
primary.onkeydown = e => { if (e.key === 'ArrowDown') { e.preventDefault(); openInstall(true); } };
methods.forEach(b => b.onclick = () => choose(b));
// A tap selects a whole command, and there is no Copy button. Selecting the page is not taking one.
document.addEventListener('selectionchange', () => {
  const chosen = getSelection().toString().trim();
  if (current && chosen && [...by('instructions').querySelectorAll('code')].some(code =>
    getSelection().containsNode(code, true) && code.textContent.includes(chosen))) commandTaken(current.dataset.route);
});
by('previous').onclick = () => openInstall(true);
guide.querySelector('.dismiss').onclick = () => closeInstall();
options.onkeydown = e => {
  const available = visibleMethods();
  const i = available.indexOf(document.activeElement), n = available.length;
  const move = { ArrowUp: (i+n-1)%n, ArrowDown: (i+1)%n, Home: 0, End: n-1 };
  if (Object.hasOwn(move, e.key)) { e.preventDefault(); available[move[e.key]].focus(); }
};
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && (!guide.hidden || !options.hidden)) { e.preventDefault(); closeInstall(); }
});
for (const type of ['click', 'focusin']) document.addEventListener(type, e => {
  if (!options.hidden && !group.contains(e.target) && !guide.contains(e.target)) closeInstall(false);
});
window.addEventListener('resize', fit);
if (location.hash === '#install') openInstall(false);   // from the game's own Download for Linux
