/* Paste to join: a friend's whole message, or just the code, pasted anywhere in the menus opens their room; on the Join
   screen it fills the boxes. Nothing is asked: the browser hands over what is pasted, and only then. Not in a text field, and
   not in a race. (An app whose web view has no paste without a field sends the text itself: clipboard.pasted { text }.) */
import { on } from './bridge.js';
import { roomOf, ROOM_RE } from '../core/server.js';

/** The room a pasted text names: by a link in it, or by a code, standing alone or in capitals among other words. '' for none. */
export function roomInText(text) {
  const all = String(text || '').slice(0, 5000).trim();
  for (const [link] of all.matchAll(/\b(?:https?|bkart):\/\/[^\s<>"]+/gi)) {
    const room = roomOf(link.replace(/^bkart:\/\/open\/?/i, 'https://open/').replace(/[).,!?;:'’”\]]+$/, ''));
    if (room) return room;
  }
  if (ROOM_RE.test(all.toUpperCase())) return all.toUpperCase();
  const codes = new Set(all.replace(/\b\w+:\/\/\S+/g, ' ').match(/\b[BCDFGHJKLMNPQRSTVWXZ]{4}\b/g));
  return codes.size === 1 ? [...codes][0] : '';
}

const typing = e => !!e?.closest?.('input, textarea, [contenteditable]');

export function startPaste(app) {
  const take = text => {
    const M = app.menus, room = roomInText(text), own = app.online?.room;
    // A menu is ready during its checker wipe. A race closes it before the scene swap.
    if (app.pad || !room || !M.visible || (app.session && !app.attract) || M.screen.spec.params?.controller) return false;
    if (M.screen.take) { M.screen.take(room, { how: 'paste' }); return true; }      // the Join screen
    if (own && (own.code === room || own.public || own.members.length > 1)) return false;   // with others already
    app.titleOffers();
    if (M.screen?.spec.name === 'title') M.reset('main');
    app.goOnline({ room, how: 'paste' });
    return true;
  };
  document.addEventListener('paste', e => { if (!typing(e.target) && !typing(document.activeElement) && take(e.clipboardData?.getData('text/plain'))) e.preventDefault(); });
  on('clipboard.pasted', d => { if (!typing(document.activeElement)) take(d.text); });
}
