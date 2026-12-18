/* The main menu can see invitations without opening a player session. The
   listing carries an ephemeral flag and a mode, never the host's name or code. */
import { siteOrigin } from '../core/server.js';
import P from '../platform/platform.js';
import { h, icon } from './menus.js';
import { labelColor } from './players.js';

let network;
P.on('device', d => { if (typeof d.network === 'string') network = d.network; });
export async function onMobile() {
  const type = network ?? (await P.deviceInfo())?.network;
  return (type ?? navigator.connection?.type) === 'cellular';
}

export const privateRaces = rooms => (Array.isArray(rooms) ? rooms : []).filter(r => r?.id && r.label && !r.code);

export function askButton(r, ask) {
  // A newly arrived invitation must not take a tap meant for the old layout.
  const at = performance.now();
  return h('button', { class: 'near-race', style: '--flag:' + labelColor(r.label), 'data-f': true, onclick: () => {
    if (performance.now() - at > 600) ask();
  } }, icon('flag'),
  h('span', {}, h('b', {}, r.mode === 'cup' ? 'Grand Prix' : 'Quick Race'), h('small', {}, 'Nearby · ' + r.label)),
  h('strong', {}, 'Ask to join'));
}

export function discover(A, node, onNearby) {
  const M = A.menus;
  let current, timer, signature;
  node.classList.add('near-races');
  node.setAttribute('aria-label', 'Nearby races');
  node.setAttribute('role', 'group');
  const show = rooms => {
    const key = JSON.stringify(rooms);
    if (signature === key) return;
    signature = key;
    const focus = node.contains(M.focusEl) && M.focusEl.dataset.near;
    node.hidden = !rooms.length;
    onNearby?.(!!rooms.length);
    node.replaceChildren(...rooms.map(r => {
      const button = askButton(r, () => A.goOnline({ askNearby: r.id, label: r.label }));
      button.dataset.near = r.id;
      return button;
    }));
    if (focus) M.focus([...node.children].find(b => b.dataset.near === focus) || M.screen?.el.querySelector('[data-default]'), false);
  };
  const stop = () => { clearTimeout(timer); current?.abort(); current = null; };
  const scan = async () => {
    stop();
    if (document.hidden || !node.isConnected || P.multiplayerRestricted) { show([]); return; }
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
  return () => {
    stop(); off(); document.removeEventListener('visibilitychange', scan);
    navigator.connection?.removeEventListener('change', scan);
    show([]);
  };
}
