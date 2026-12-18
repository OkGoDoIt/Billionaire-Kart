/* Your name on your own row in a friends' room (online.js memberList). It reads as a name, like everyone else's, and the
   button beside Change racer turns it into a field. The save remembers what is typed; with nothing typed it is the name
   the app suggests, if it does, and with that or the field left empty, the preset name. Public rooms have none of this: nobody types there. */
import { h } from './menus.js';
import P from '../platform/platform.js';
import { primaryInput } from '../platform/device.js';
import { keepInView } from './typing.js';
import { controllerName } from './controller-name.js';
import { roomNameOf } from '../platform/rooms.js';
import { request } from '../platform/bridge.js';

const MAX = 16, SEND_MS = 400;
const tidy = text => text.replace(/\s+/g, ' ').trim();

/** `row`: the player's row; `send(name)` tells the room. Gives { el, btn, draw(preset name), done() }. */
export function roomName(M, { row, save, send }) {
  let preset = '', typing = false, pressed = false, timer = null, view = null, keyboard = null;
  const shown = h('span', { class: 'ol-name', onclick: () => start() });
  /* Safari offers the player's contact card, home address and all, to any field that a word in or around it makes look like
     part of one ("name", the City in Charter City), whatever autocomplete says. A search field is never part of one. */
  const field = h('input', { class: 'ol-name-in', type: 'search', name: 'search', maxlength: MAX, autocomplete: 'off', autocorrect: 'off', autocapitalize: 'words', enterkeyhint: 'done', spellcheck: 'false', placeholder: ' ', 'data-1p-ignore': true, 'data-lpignore': 'true', 'aria-label': 'Your name' });
  const box = h('span', { class: 'ol-name-box' }, field);   // it shows the preset name behind an empty field
  const btn = M.btn('Change name', () => { if (pressed) { pressed = false; done(); } else if (typing) done(); else open(); }, { cls: 'small ol-name-btn', command: 'roomName' });
  const label = btn.querySelector('.btn-label');
  // the press that takes the keyboard from the field ends the typing; it must not start it again
  btn.addEventListener('pointerdown', () => { pressed = typing; });

  const draw = name => { preset = name; shown.textContent = roomNameOf(save) || preset; box.dataset.preset = preset; fit(); };
  // a name of very wide letters is set a little smaller, so that it keeps to one line
  const ruler = document.createElement('canvas').getContext('2d');
  const fit = () => {
    const el = typing ? field : shown; el.style.fontSize = '';
    const cs = getComputedStyle(el), width = typing ? field.clientWidth - 2 * parseFloat(cs.paddingLeft) : el.parentElement?.clientWidth;
    ruler.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const over = ruler.measureText(typing ? field.value : shown.textContent).width / width;
    if (width > 0 && over > 0.97) el.style.fontSize = 0.97 / over + 'em';
  };
  const sizes = new ResizeObserver(() => requestAnimationFrame(fit)); sizes.observe(field); sizes.observe(row);

  const keep = () => {
    const name = tidy(field.value) === preset ? '' : tidy(field.value);
    if (name !== roomNameOf(save)) save.roomName = name;   // a suggestion that was left as it is stays one
    return name;
  };
  const tell = () => { clearTimeout(timer); timer = null; send(keep()); };
  // The device may offer a first name when the field is opened. Only selecting an option edits the field.
  const offer = async () => {
    if (!P.has('firstName') || P.store === 'steam' || save.nameTouched || field.value) return;
    const r = await request('identity.firstName');
    const name = r.ok && r.value?.name;
    if (!typing || save.nameTouched || field.value || field.list || typeof name !== 'string' || !name || name.length > MAX) return;
    box.append(h('datalist', { id: 'ol-first-name' }, h('option', { value: name })));
    field.setAttribute('list', 'ol-first-name');
  };
  const start = () => {
    if (typing) return;
    M.focus(btn, false);
    typing = true; field.value = roomNameOf(save);
    shown.replaceWith(box); label.textContent = 'Done'; row.classList.add('typing');
    view = keepInView(field, row);
    field.focus({ preventScroll: true }); field.select(); fit(); offer();
  };
  const done = () => {
    keyboard?.close(); keyboard = null;
    if (!typing) return;
    typing = false;
    field.list?.remove(); field.removeAttribute('list');
    if (timer) tell(); else keep();
    box.replaceWith(shown); draw(preset); label.textContent = 'Change name'; row.classList.remove('typing');
    setTimeout(view.release);   // once the tap that ended it has landed: what it was on must not move away under it
    if (M.focusEl === btn && btn.isConnected) btn.focus({ preventScroll: true });
  };
  field.addEventListener('input', () => { fit(); keep(); clearTimeout(timer); timer = setTimeout(tell, SEND_MS); });
  // (a window that goes behind another takes the keyboard too, but the field is still the one being typed in)
  field.addEventListener('blur', () => { if (document.activeElement !== field) done(); });
  // while the field has the keyboard, keys type into it rather than drive the menu; Enter and Escape end it, and up, down, and Tab move on
  field.addEventListener('keydown', e => {
    if (field.list && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.stopPropagation(); return; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Tab') { done(); return; }
    e.stopPropagation();
    if ((e.key === 'Enter' && !e.isComposing) || e.key === 'Escape') { e.preventDefault(); done(); }
  });

  /* An app's own keyboard: over the whole screen, and it hands the name back (Apple TV), or over the field and typing into
     it (a Steam Deck), and then only for a controller: anyone else there has keys or a touchscreen. */
  const byPad = () => {
    if (!btn.isConnected || keyboard) return;
    keyboard = controllerName(M, roomNameOf(save), MAX, value => {
      keyboard = null;
      if (value !== undefined) { field.value = value; tell(); draw(preset); }
      if (btn.isConnected) M.focus(btn, false);
    });
  };
  const open = async () => {
    const over = P.form !== 'tv', pad = M.keyClick && primaryInput() === 'pad';
    const own = P.has('textInput') && (!over || pad);
    if (pad && over && !own) return byPad();
    if (!own || over) start();
    if (!own) return;
    const r = (over ? field : row).getBoundingClientRect();
    const answer = await P.textInput({ title: 'Your name', value: over ? field.value : roomNameOf(save), maxLength: MAX, rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } });
    if (!btn.isConnected || (over && !typing)) return;
    if (answer.ok && typeof answer.value?.value === 'string') { field.value = answer.value.value; field.value = field.value.slice(0, MAX); tell(); draw(preset); }
    done();
    if (over && pad && !answer.ok && ['unsupported', 'unavailable'].includes(answer.error?.code)) byPad();
  };
  return { el: shown, btn, draw, done: () => { sizes.disconnect(); done(); } };
}
