/* The website's front page (home.html, styles/home.css): the films, the live numbers, and the right way in for this
   device. The words and pictures are already in the page (tools/gen-home.mjs), so it reads the same without this. */
import { bridgeSigns } from '../i18n/bridge.js';
import { t, locale } from '../i18n/index.js';
import { shared } from './visits.js';
import { device, installed, markInstalled } from '../platform/browser.js';
import { tierOf, fmtMoney } from '../content/valuation.js';
import { handleName } from '../i18n/handles.js';
import { fmtTime } from '../core/util.js';
import { aimToPlay, connectRaces, warm } from './warm.js';
import '../render/fonts.js';

const $ = (sel, root = document) => root.querySelector(sel), $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k != null)); return e; };
const hover = matchMedia('(hover: hover)');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, thrifty = !!navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType);

/* ---------- the way in ---------- */
// The separately published Mac guide chooses the current disk image. A copied
// link can open the instructions, but only a click in this tab requests the file.
function requestMacDownload(e) {
  if (!e.isTrusted || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey ||
      e.currentTarget.origin !== location.origin) return;
  try { sessionStorage.setItem('bk-mac-dmg-intent', String(Date.now())); } catch { /* manual link in guide */ }
}

function waysIn() {
  connectRaces();
  const here = device(), mobile = here === 'ios' || here === 'android';
  const action = (link, device) => {
    if (link.dataset.action === 'Install on') return t('Install on {device}', { device });
    if (link.dataset.action === 'Play on') return t('Play on {device}', { device });
    return t('Download for {device}', { device });
  };
  for (const box of $$('.ways')) {
    const menu = $('details.downloads', box.parentNode);
    if (!menu) continue;
    const lead = $(`[data-store="${here}"]`, menu);
    if (lead) {
      let name = $('b', lead).textContent;
      if (here === 'ios') {
        if (/iPhone|iPod/i.test(navigator.userAgent)) name = 'iPhone';
        else if (/iPad|Macintosh/i.test(navigator.userAgent) || navigator.platform === 'MacIntel') name = 'iPad';
      }
      lead.replaceChildren(action(lead, name), el('small', '', t(lead.dataset.sub)));
      lead.className = 'btn gold store';
      if (here === 'mac') {
        lead.hash = 'dmg';
        lead.addEventListener('click', requestMacDownload);
      }
      box.append(lead);
    }
    const others = $$('a', menu);
    if (!others.length) menu.remove();
    else if (others.length === 1) {
      const [link] = others;
      link.replaceChildren(action(link, $('b', link).textContent));
      link.className = 'downloads';
      menu.replaceWith(link);
    } else {
      const summary = $('summary', menu);
      if (lead) summary.textContent = others.some(a => !a.dataset.action) ? 'Download for other platforms' : 'Other platforms';
      // Leave the inline list usable without JavaScript or native dialog support.
      const dialog = el('dialog', 'platform-picker');
      if (!dialog.showModal) continue;
      const open = el('button', 'downloads', summary.textContent);
      open.type = 'button';
      open.setAttribute('aria-haspopup', 'dialog');
      dialog.append($('.platforms', menu));
      dialog.setAttribute('aria-label', $('h2', dialog).textContent);
      open.onclick = () => dialog.showModal();
      $('button', dialog).onclick = () => dialog.close();
      dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
      menu.replaceWith(open, dialog);
    }
  }
  if ($('.ways .store')) return;

  // The game has steps for Share, browser menus, and in-app browsers. A computer
  // only gets an install button if this browser actually offers installation.
  const remove = () => $$('.ways .install').forEach(a => a.remove());
  if (mobile && !installed()) {
    for (const box of $$('.ways')) {
      const link = el('a', 'btn gold install', 'Add to Home Screen', el('small', '', 'Play full screen'));
      link.href = 'play?get=app';
      box.append(link);
    }
  }
  addEventListener('appinstalled', () => { markInstalled(); remove(); });
  addEventListener('pageshow', e => { if (e.persisted && installed()) remove(); });
  if (!mobile) addEventListener('beforeinstallprompt', e => {
    if (!e.prompt) return;
    e.preventDefault();
    remove();
    // One prompt shared by the two buttons. A dismissal leaves Play available.
    for (const box of $$('.ways')) {
      const button = el('button', 'btn gold install', 'Install web app', el('small', '', 'Play full screen'));
      button.type = 'button';
      button.addEventListener('click', async () => {
        remove();
        try { await e.prompt(); } catch { /* the browser withdrew the offer */ }
      });
      box.append(button);
    }
  });
}

/* ---------- films ---------- */
const playing = new Set();
/** The film in a frame, made the first time it is wanted. */
function film(frame) {
  let v = $('video', frame);
  if (!v) {
    v = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, preload: 'auto' });
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
    for (const [src, type] of [[frame.dataset.av1, 'video/mp4; codecs="av01.0.08M.10"'], [frame.dataset.film, 'video/mp4']]) if (src) v.append(Object.assign(document.createElement('source'), { src, type }));
    if (frame.dataset.film.startsWith('/films/')) {
      const src = '/assets/site/' + frame.dataset.film.split('/').at(-1);
      v.append(Object.assign(document.createElement('source'), { src, type: 'video/mp4' }));
    }
    v.addEventListener('playing', () => { if (playing.has(frame)) frame.classList.add('on'); });
    frame.append(v);
  }
  return v;
}
function start(frame) { playing.add(frame); frame.classList.add('wanted'); film(frame).play().catch(() => stop(frame)); }
/** Back to the picture. */
function stop(frame) {
  playing.delete(frame);
  frame.classList.remove('wanted', 'on');
  $('button', frame).setAttribute('aria-pressed', 'false');
  $('video', frame)?.pause();
}
/** One film at a time, besides the one behind the title. */
function only(frame) { for (const f of [...playing]) if (f !== frame) stop(f); start(frame); }

function films() {
  for (const frame of $$('.film')) {
    const button = $('button', frame), card = frame.closest('.track');
    if (!button) continue;   // the one behind the title has its own
    // A press keeps a hover preview playing after the pointer leaves. Only a deliberate press latches the button.
    let wait = 0;
    const pressed = () => button.getAttribute('aria-pressed') === 'true';
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      clearTimeout(wait);
      if (pressed()) return stop(frame);
      button.setAttribute('aria-pressed', 'true');
      if (!playing.has(frame)) only(frame);
    });
    if (!card || calm || thrifty) continue;
    // A mouse resting on a track plays it, and leaving puts the picture back.
    card.addEventListener('pointerenter', e => {
      if (hover.matches && e.pointerType === 'mouse') wait = setTimeout(() => { if (!playing.has(frame)) only(frame); }, 140);
    });
    card.addEventListener('pointerleave', e => {
      if (e.pointerType !== 'mouse') return;
      clearTimeout(wait);
      if (playing.has(frame) && !pressed()) stop(frame);
    });
  }
  // out of sight, nothing plays
  const seen = new IntersectionObserver(list => { for (const { target, isIntersecting } of list) if (!isIntersecting && playing.has(target)) stop(target); });
  for (const frame of $$('.film:not(.hero-film)')) seen.observe(frame);

  heroFilm();
}

/* The film behind the title. It is in the page itself and starts with it. A browser may still refuse (an iPhone in Low
   Power Mode) or break it off (a tab opened in the background), so it is asked again whenever that may have changed. */
function heroFilm() {
  const hero = $('.hero-film'), pause = $('.hero-pause'), still = $('img', hero);
  if (locale !== 'en') {
    bridgeSigns();
    const podium = $('.podium');
    if (podium) {
      const show = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        show.disconnect();
        bridgeSigns(true);
      }, { rootMargin: '700px' });
      show.observe(podium);
    }
    const signs = el('span','cover bridge-signs');
    signs.setAttribute('aria-hidden','true');
    still.after(signs);
  }
  let wanted = !calm && !thrifty, near = true, moving = null;
  const on = () => !!moving || (!!$('video', hero) && !$('video', hero).paused);
  const say = () => { const is = on(); pause.hidden = false; pause.setAttribute('aria-label', is ? 'Pause the film' : 'Play the film'); pause.classList.toggle('held', !is); };
  const watch = v => {
    if (v.dataset.watched) return v;
    v.addEventListener('transitionend', e => { if (e.propertyName === 'opacity') hero.classList.remove('opening'); });
    v.dataset.watched = '1';
    v.addEventListener('playing', () => { hero.classList.add('on'); rest(); say(); });
    v.addEventListener('pause', say);
    if (!v.paused && v.readyState > 2) hero.classList.add('on');
    return v;
  };
  /* Safari can also show a film as a picture, and pictures move in Low Power Mode. A small one, to go easy on the battery. */
  let tried = false;
  function asPicture() {
    if (tried || !/^Apple/.test(navigator.vendor)) return;
    tried = true;
    const img = new Image(); img.alt = ''; img.className = 'moving';
    img.onload = () => { if (!wanted || on()) return; moving = img; ($('.bridge-signs', hero) || still).after(img); say(); };
    img.src = hero.dataset.small;
  }
  function rest() { moving?.remove(); if (moving) tried = false; moving = null; }
  if ($('video', hero)) watch($('video', hero));   // it has usually started by now, before this script came in
  const apply = () => {
    if (wanted && near && !document.hidden) { if (!on()) watch(film(hero)).play().catch(e => { if (wanted && near && e.name === 'NotAllowedError') asPicture(); }).finally(say); }
    else { rest(); $('video', hero)?.pause(); }
    say();
  };
  pause.addEventListener('click', () => { hero.classList.remove('opening'); wanted = !on(); if (!wanted) hero.classList.remove('on'); apply(); });
  new IntersectionObserver(([e]) => { near = e.isIntersecting; apply(); }).observe(hero);
  document.addEventListener('visibilitychange', apply);
  addEventListener('pageshow', apply);
  // a touch is permission: the real film takes over from the moving picture, or from none
  for (const type of ['touchend', 'click', 'keydown']) document.addEventListener(type, e => { if (!pause.contains(e.target) && wanted && near && $('video', hero)?.paused) watch(film(hero)).play().catch(() => {}); });
  apply();
}

/* ---------- the game, fetched ahead of time ---------- */
/** Once the page is in and its film is moving, or at once when someone reaches for a way into the game. */
function ahead() {
  for (const type of ['pointerover', 'touchstart', 'focusin']) document.addEventListener(type, e => {
    const link = e.target.closest?.('a[href^="play"]');
    if (link) aimToPlay(link.dataset.race, link.getAttribute('href'));
  }, { passive: true });
  // everything warm() asks for gives way to what the page itself still needs, so it need not wait for the whole page
  const v = $('.hero-film video');
  if (v && !v.paused && v.readyState > 2) warm(); else v?.addEventListener('playing', () => warm(), { once: true });
  setTimeout(warm, 2500);
}

/* ---------- live numbers ---------- */
const ask = path => fetch(path, { signal: AbortSignal.timeout(10000) }).then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
async function board() {
  const data = await ask('api/leaderboard?board=all&limit=5'), rows = (Array.isArray(data?.rows) ? data.rows : []).filter(r => Number.isFinite(r.valuation));
  const box = $('.rich');
  if (!rows.length) { box.classList.add('empty'); return; }
  $('.rich-list', box).replaceChildren(...rows.map(r => el('li', '', el('b', '', String(r.rank)), el('span', '', handleName(r.handle), el('small', '', t(tierOf(r.valuation).name))), el('strong', '', fmtMoney(r.valuation)))));
  box.classList.add('some');
}
// The highlight can come before or after its label. Insert known nodes
// directly, never a string of HTML from a translation or a player.
function highlight(message, values) {
  return message.split(/(\{\w+\})/).map(part => Object.hasOwn(values, part) ? el('b', '', values[part]) : part);
}
async function numbers() {
  const s = await ask('api/stats');
  const facts = [[s.finishes, 'finish line crossed', 'finish lines crossed'], [s.laps, 'lap driven', 'laps driven'], [s.hits, 'rival hit', 'rivals hit']].filter(([v]) => v > 0);
  const box = $('.facts');
  box.replaceChildren(...facts.map(([v, one, many]) => el('div', '', el('b', '', v.toLocaleString(locale)), t(v === 1 ? one : many, { count: v }))));
  box.hidden = !facts.length;
  const name = (kind, id, tag) => (id ? document.getElementById(`${kind}-${id}`)?.querySelector(tag)?.textContent : null);
  const track = name('track', s.track, 'h4'), racer = name('racer', s.racer, 'h3'), likes = $('.likes');
  if (track && racer) { likes.replaceChildren(...highlight(t('Most raced track: {track}. Most raced mogul: {racer}.'), { '{track}': track, '{racer}': racer })); likes.hidden = false; }
  for (const r of s.records || []) {
    const line = document.getElementById(`track-${r.track}`)?.querySelector('.record');
    if (line && Number.isFinite(r.seconds)) { line.replaceChildren(...highlight(t('Record {time} by {player}', { player: handleName(r.handle) }), { '{time}': fmtTime(r.seconds) })); line.hidden = false; }
  }
}

// Share the public track card, never the visitor’s query string or session.
for (const button of $$('.track-share')) {
  const status = button.previousElementSibling, url = button.dataset.url;
  const record = how => shared(button.closest('.track').querySelector('[data-race]').dataset.race, how);
  let timer;
  button.disabled = false;
  button.addEventListener('click', async () => {
    if (navigator.share) {
      try { await navigator.share({ title: t('Billionaire Kart — {track}', { track: $('h4', button.closest('.track')).textContent }), url }); record('shared'); return; }
      catch (error) { if (error.name === 'AbortError') return record('cancelled'); }
    }
    try { await navigator.clipboard.writeText(url); }
    catch { window.prompt(t('Copy this race link'), url); return record('manual'); }
    record('copied');
    status.textContent = 'Copied!';
    clearTimeout(timer);
    timer = setTimeout(() => { status.textContent = ''; }, 2200);
  });
}

waysIn();
films();
ahead();
// The link grows around the existing artwork, keeping its hover lift and the grid in place.
let preview;
function hideTip() {
  if (!preview) return;
  const link = preview;
  preview = null;
  $('.item-tip', link).hidden = true;
  link.classList.remove('item-card', 'above');
  link.style.removeProperty('left');
  link.style.removeProperty('top');
  link.style.removeProperty('--size');
  link.style.removeProperty('--rays');
  link.parentElement.style.removeProperty('height');
  link.style.removeProperty('--shift');
}
for (const link of $$('.items a')) {
  const item = link.closest('li'), art = $('.pickup', link);
  let timer;
  const show = () => {
    if (preview === link) return;
    hideTip();
    preview = link;
    const cell = item.getBoundingClientRect();
    item.style.height = cell.height + 'px';
    link.style.setProperty('--size', art.offsetWidth + 'px');
    link.classList.add('item-card');
    $('.item-tip', link).hidden = false;
    const w = link.offsetWidth, center = cell.left + cell.width / 2;
    const left = Math.max(12, Math.min(document.documentElement.clientWidth - w - 12, center - w / 2));
    link.style.left = (left - cell.left) + 'px';
    link.style.setProperty('--shift', (center - left - w / 2) + 'px');
    // Put the effect above the artwork if the lower edge would cut it off.
    const bottom = cell.top + link.offsetHeight - art.offsetTop - link.clientTop;
    if (bottom > innerHeight - 12 && cell.top > 240) link.classList.add('above');
    link.style.setProperty('--rays', (art.offsetTop + art.offsetWidth / 2 - 8) + 'px');
    link.style.top = -(art.offsetTop + link.clientTop) + 'px';
    item.classList.add('firing');
    clearTimeout(timer);
    timer = setTimeout(() => item.classList.remove('firing'), 600);
  };
  const hide = () => { if (preview === link) hideTip(); };
  link.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(); });
  link.addEventListener('pointerleave', hide);
  link.addEventListener('focus', () => { if (link.matches(':focus-visible')) show(); });
  link.addEventListener('blur', hide);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); });
addEventListener('resize', hideTip);
// A single flourish as a heading comes into view. Content never waits for the animation.
if (!calm) {
  const arrivals = new IntersectionObserver((entries, observer) => {
    for (const { target, intersectionRatio } of entries) if (intersectionRatio >= 0.5) {
      observer.unobserve(target);
      target.classList.add('arrived');
    }
  }, { threshold: 0.5 });
  for (const part of $$('main > section > h2, .cup header img, .mystery')) arrivals.observe(part);
}
// the little bar with Play on it comes in once the big button has gone
new IntersectionObserver(([e]) => $('.bar').classList.toggle('in', !e.isIntersecting && e.boundingClientRect.top < 0)).observe($('.hero .ways'));
// asked for only when someone scrolls that way; the page says nothing about numbers it could not get
const once = (sel, fn) => new IntersectionObserver((list, self) => { if (list.some(e => e.isIntersecting)) { self.disconnect(); fn().catch(() => {}); } }, { rootMargin: '600px' }).observe($(sel));
once('.tracks', numbers);
once('.rich', board);
