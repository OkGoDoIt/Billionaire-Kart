/* Nearby listings carry a name and mode. The room code requires approval. */
import { siteOrigin } from '../core/server.js';
import { t } from '../i18n/index.js';
import P from '../platform/platform.js';
import { h, icon } from './menus.js';
import { namedRoom, privateNickname } from '../game/local-names.js';
import { validHandle } from '../content/handles.js';
import { handleName } from '../i18n/handles.js';

export function askingAs(A) {
  const handle = A.online?.me?.handle || A.save.data.racerNames?.online;
  return (!P.communicationRestricted && privateNickname(A.save)) || (validHandle(handle) ? handleName(handle) : '');
}

let network;
P.on('device', d => { if (typeof d.network === 'string') network = d.network; });
export async function onMobile() {
  const type = network ?? (await P.deviceInfo())?.network;
  return (type ?? navigator.connection?.type) === 'cellular';
}

export const privateRaces = rooms => (Array.isArray(rooms) ? rooms : []).filter(r => r?.id && r.label && !r.code);

export function askButton(r, ask, name) {
  // A newly arrived invitation must not take a tap meant for the old layout.
  const at = performance.now();
  return h('button', { class: 'near-race', 'data-f': true, onclick: () => {
    if (performance.now() - at > 600) ask();
  } }, icon('flag'),
  h('span', {}, h('b', {}, r.mode === 'cup' ? 'Grand Prix' : 'Quick Race'), h('small', {}, P.communicationRestricted ? 'Nearby' : namedRoom(r.label))),
  h('span', { class:'near-action' }, h('strong', {}, 'Ask to join'), name && h('small', {}, t('as {name}', { name }))));
}

export function discover(A, node, onNearby) {
  const M = A.menus;
  let current, timer, signature, latest = [];
  node.classList.add('near-races');
  node.setAttribute('aria-label', 'Nearby races');
  node.setAttribute('role', 'group');
  const show = rooms => {
    latest = rooms;
    const name = rooms.length && askingAs(A);
    const key = JSON.stringify([P.communicationRestricted, name, rooms]);
    if (signature === key) return;
    signature = key;
    const focus = node.contains(M.focusEl) && M.focusEl.dataset.near;
    node.hidden = !rooms.length;
    onNearby?.(!!rooms.length);
    node.replaceChildren(...rooms.map(r => {
      const button = askButton(r, () => A.goOnline({ askNearby: r.id }), name);
      button.dataset.near = r.id;
      return button;
    }));
    if (focus) M.focus([...node.children].find(b => b.dataset.near === focus) || M.screen?.el.querySelector('[data-default]'), false);
  };
  const stop = () => { clearTimeout(timer); current?.abort(); current = null; };
  const scan = async () => {
    stop();
    if (document.hidden || !node.isConnected || P.multiplayerRestricted || A.onlineState !== 'ok') { show([]); return; }
    const request = current = new AbortController();
    try {
      const mobile = await onMobile();
      if (request.signal.aborted) return;
      if (mobile) { show([]); return; }
      timer = setTimeout(() => request.abort(), 5000);
      const response = await fetch(siteOrigin() + '/api/nearby', { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: request.signal });
      const rooms = response.ok ? privateRaces((await response.json()).rooms) : [];
      if (current === request) show(rooms);
    } catch {
      if (current === request) show([]);
    }
    if (current === request) {
      clearTimeout(timer); timer = setTimeout(scan, 5000);
    }
  };
  show([]); scan();
  const off = P.on('device', scan);
  document.addEventListener('visibilitychange', scan);
  navigator.connection?.addEventListener('change', scan);
  return {
    // Screen Time can change while this menu is open. Redraw even an unchanged
    // listing immediately, and keep the existing poll while multiplayer is allowed.
    refresh() {
      if (P.multiplayerRestricted || A.onlineState !== 'ok') { stop(); show([]); }
      else if (current) show(latest);
      else scan();
    },
    close() {
      stop(); off(); document.removeEventListener('visibilitychange', scan);
      navigator.connection?.removeEventListener('change', scan);
      show([]);
    },
  };
}
