import { macStoreGuide } from './mac-store.js';

const by = id => document.getElementById(id);
const primary = by('primary'), alternative = by('alternative'), guide = by('guide');

// A copied URL opens the instructions. Only the homepage click can start a download.
let openDisk = location.hash === '#dmg';
let intentTime;
try {
  const key = 'bk-mac-dmg-intent';
  const value = sessionStorage.getItem(key);
  sessionStorage.removeItem(key);
  if (openDisk && /^\d+$/.test(value) && performance.getEntriesByType('navigation')[0]?.type === 'navigate')
    intentTime = Number(value);
} catch {} // Storage may be disabled. The manual download still works.
window.addEventListener('pagehide', () => { openDisk = false; });

// Only a complete Mac release exposes a download. The ZIP is reserved for the updater.
function offerDownload(feed) {
  const { version, build, dmg } = feed ?? {};
  if (!Number.isSafeInteger(build) || build <= 0 || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return;
  const base = 'https://billionaire-kart.okgodoit.com/download/mac-builds/' + build +
    '/Billionaire-Kart-' + version + '-' + build;
  const valid = (file, suffix) => file?.url === base + suffix && Number.isSafeInteger(file.size) && file.size > 0 &&
    /^[0-9a-f]{64}$/.test(file.sha256);
  if (!valid(feed, '.zip') || !valid(dmg, '.dmg')) return;
  by('download').href = dmg.url;
  by('size').textContent = Math.ceil(dmg.size / 1e6) + ' MB';
  alternative.classList.replace('gold', 'sky');
  primary.hidden = false;
  primary.onclick = () => toggle(primary, 'direct', 'Install on your Mac');
  if (openDisk && location.hash === '#dmg') {
    primary.click();
    const age = Date.now() - intentTime;
    if (age >= 0 && age <= 30000) {
      by('downloadIntro').hidden = true;
      by('download').click();
    }
  }
}
// Public Mac invitation checked 2026-12-21. Refresh this snapshot when the approved build changes.
const availability = {
  "appId": "6848325808",
  "storePlanned": true,
  "beta": {
    "platform": "MAC_OS",
    "minimumOS": "14.0",
    "processing": "VALID",
    "external": "IN_BETA_TESTING",
    "expired": false,
    "expires": "2027-03-20T23:39:25-07:00",
    "groupEnabled": true,
    "groupURL": "https://testflight.apple.com/join/Y2rcfSfc",
    "groupIncludesBuild": true,
    "publicJoinOpenOnMac": true,
    "testFlightAppLive": true
  }
};
const apple = macStoreGuide(availability);
by('storeStatus').hidden = !availability.storePlanned || apple?.[0] === 'Mac App Store';

// The site builder skips the separately published Mac page. Supply the same options
// from the live homepage before the shared picker reads them.
async function showPlatforms() {
  if (location.protocol === 'file:') return;
  try {
    const response = await fetch('/', { credentials: 'omit', signal: AbortSignal.timeout(4000) });
    if (!response.ok) return;
    const home = document.createElement('template');
    const source = await response.text();
    const stamp = source.match(/<html\b[^>]* data-films="([^"]*)"/i);
    if (stamp) document.documentElement.dataset.films = stamp[1];
    home.innerHTML = source;
    // The homepage includes the same menu in its wide and narrow layouts.
    const menu = home.content.querySelector('.platform-grid');
    if (!menu) return;
    const picker = by('platform');
    for (const a of menu.querySelectorAll('a[data-store]')) {
      const slug = a.dataset.store;
      const name = a.querySelector('b')?.textContent.trim();
      if (!name || slug === 'mac' || !/^[a-z0-9-]+$/.test(slug)) continue;
      const path = '/download/' + slug + '/';
      if (new URL(a.getAttribute('href'), location.origin).href === location.origin + path)
        picker.add(new Option(name, path));
    }
    if (picker.length > 1) await import('../../src/site/guide-picker.js');
  } catch {} // A missing chooser must never block the Mac install options.
}
showPlatforms();

const browser = by('browser');
function showBrowserSteps() {
  const chrome = browser.value === 'chrome';
  by('chrome').hidden = !chrome;
  by('safari').hidden = chrome;
  by('browserName').textContent = chrome ? 'Chrome' : 'Safari';
}
browser.value = /Chrome\/|CriOS\//.test(navigator.userAgent) ? 'chrome' : 'safari';
browser.onchange = showBrowserSteps;
showBrowserSteps();

async function showOptions() {
  by('web').hidden = false;
  by('web').onclick = () => toggle(by('web'), 'webapp', 'Install the web app');
  if (apple) {
    const [label, title, steps] = apple;
    alternative.textContent = label === 'TestFlight beta' ? 'Join TestFlight' : label;
    by('apple').innerHTML = steps;
    alternative.hidden = false;
    alternative.onclick = () => toggle(alternative, 'apple', title);
  }
  try {
    const response = await fetch('../mac.json', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(4000) });
    if (response.ok) offerDownload(await response.json());
  } catch {} // A missing or unreadable direct feed leaves the Apple and browser choices intact.
}
showOptions();

let selected;
function closeGuide() {
  guide.hidden = true;
  selected.setAttribute('aria-expanded', 'false');
  selected.focus();
  selected = null;
}
function toggle(button, section, title) {
  const fromHome = openDisk && section === 'direct';
  openDisk = false;
  if (selected === button) return closeGuide();
  selected?.setAttribute('aria-expanded', 'false');
  selected = button;
  for (const id of ['direct', 'webapp', 'apple']) by(id).hidden = section !== id;
  by('install').textContent = title;
  guide.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  by('close').focus({ preventScroll: true });
  if (fromHome) by('download').scrollIntoView({ block: 'center' });
  else guide.scrollIntoView({ block: guide.clientHeight >= innerHeight ? 'start' : 'nearest' });
}
by('close').onclick = closeGuide;
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && selected) closeGuide();
});

// The poster stays underneath the film, including when playback fails.
const film=by('film'), motion=by('motion'), art=by('art');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let wanted=!reduced.matches && !navigator.connection?.saveData;
let visible=false, failed=false, attempt=0, frame=0;
function syncButton(){
  const running=wanted && !film.paused;
  motion.classList.toggle('held',!running);
  motion.setAttribute('aria-label',running?'Pause the film':'Play the film');
  motion.hidden=failed || (wanted && !film.classList.contains('playing'));
}
function still(){
  if(frame) film.cancelVideoFrameCallback(frame);
  frame=0;
  film.classList.remove('playing');
  syncButton();
}
function show(){
  frame=0;
  if(wanted && visible && !document.hidden && !failed && !film.paused && film.readyState>=2){
    film.classList.add('playing');
    syncButton();
  }
}
function apply(){
  const id=++attempt;
  if(!wanted || !visible || document.hidden || failed){
    film.pause();still();return;
  }
  if(!film.hasAttribute('src'))film.src=film.dataset.localFilm||'../../assets/site/hero.mp4';
  film.play().catch(e=>{
    if(id!==attempt || failed)return;
    if(e.name==='NotSupportedError')failed=true;
    wanted=false;still();
  });
}
film.addEventListener('playing',()=>{
  if(film.requestVideoFrameCallback){
    if(frame)film.cancelVideoFrameCallback(frame);
    frame=film.requestVideoFrameCallback(show);
  }else show();
});
film.addEventListener('error',()=>{failed=true;film.classList.add('failed');still()});
film.addEventListener('waiting',still);
film.addEventListener('pause',()=>{if(film.paused)still()});
film.addEventListener('transitionend',e=>{if(e.propertyName==='opacity' && film.classList.contains('playing'))film.classList.remove('opening')});
motion.addEventListener('click',()=>{
  film.classList.remove('opening');
  wanted=!wanted || film.paused;
  apply();
});
reduced.addEventListener('change',()=>{wanted=!reduced.matches && !navigator.connection?.saveData;apply()});
document.addEventListener('visibilitychange',apply);
window.addEventListener('pageshow',apply);
syncButton();
art.decode().catch(()=>{}).then(()=>{
  new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    apply();
  }).observe(art.parentElement);
});
