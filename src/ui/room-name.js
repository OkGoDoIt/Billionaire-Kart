/* Your name on your own row in a friends' room (online.js memberList). It reads as a name, like everyone else's, and the
   button beside Change racer turns it into a field. The save remembers what is typed; with nothing typed it is the name
   the app suggests, if it does, and with that or the field left empty, the preset name. Public rooms have none of this: nobody types there. */
import { h } from './menus.js';
import P from '../platform/platform.js';
import { primaryInput } from '../platform/device.js';
import { keepInView } from './typing.js';
import { controllerName } from './controller-name.js';
import { privateNickname, saveNickname } from '../game/local-names.js';
import { request } from '../platform/bridge.js';

const MAX = 16, SEND_MS = 400;
const tidy = text => text.replace(/\s+/g, ' ').trim();

/** `row`: the player's row; `send(name)` tells the room. Gives { el, btn, draw(preset name), done() }. */
export function roomName(M, { row, save, send, onDone, seat = 0, read = () => privateNickname(save, seat) }) {
  let preset = '', typing = false, pressed = false, timer = null, view = null, keyboard = null;
  const shown = h('span', { class: 'ol-name', onclick: () => start() });
  /* Safari offers the player's contact card, home address and all, to any field that a word in or around it makes look like
     part of one ("name", the City in Charter City), whatever autocomplete says. A search field is never part of one. */
  const field = h('input', { class: 'ol-name-in', type: 'search', name: 'search', maxlength: MAX, autocomplete: 'off', autocorrect: 'off', autocapitalize: 'words', enterkeyhint: 'done', spellcheck: 'false', placeholder: ' ', 'data-1p-ignore': true, 'data-lpignore': 'true', 'aria-label': 'Your name' });
  const box = h('span', { class: 'ol-name-box' }, field);   // it shows the preset name behind an empty field
  if (onDone) {
    // A tap clears only the text. Leave the keyboard and the caret where they are.
    box.append(h('button', {
      class: 'pr-clear-name', type: 'button', 'aria-label': 'Clear name', tabindex: -1,
      html: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor"/><path d="M7 7l6 6m0-6-6 6" stroke="var(--ink)" stroke-width="2" stroke-linecap="round"/></svg>',
      onpointerdown: e => e.preventDefault(),
      onclick: () => {
        field.value = '';
        field.focus({ preventScroll: true });
        field.dispatchEvent(new Event('input', { bubbles: true }));
      },
    }));
  }
  const btn = M.btn('Change name', () => { if (pressed || typing) { pressed = false; done(); onDone?.(); } else open(); }, { cls: 'small ol-name-btn', command: onDone ? null : 'roomName' });
  const label = btn.querySelector('.btn-label');
  // the press that takes the keyboard from the field ends the typing; it must not start it again
  btn.addEventListener('pointerdown', e => {
    pressed = typing;
    if (typing && onDone) e.preventDefault(); // keep the field and Done in place through the tap
  });

  const draw = name => { preset = name; shown.textContent = read() || preset; box.dataset.preset = preset; fit(); };
  // a name of very wide letters is set a little smaller, so that it keeps to one line
  const ruler = document.createElement('canvas').getContext('2d');
  const fit = () => {
    const el = typing ? field : shown; el.style.fontSize = '';
    const cs = getComputedStyle(el), width = typing ? field.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) : el.clientWidth || el.parentElement?.clientWidth;
    ruler.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const over = ruler.measureText(typing ? field.value || preset : shown.textContent).width / width;
    if (width > 0 && over > 0.97) {
      const size = Math.max(.6, .97 / over) + 'em';
      // Keep the focused input large enough that iOS never zooms the page.
      // The preset is a separate non-editable layer and can still fit in full.
      el.style.fontSize = typing && onDone ? 'max(16px, ' + size + ')' : size;
      if (typing) box.style.setProperty('--preset-size', size);
    } else if (typing) box.style.removeProperty('--preset-size');
  };
  const sizes = new ResizeObserver(() => requestAnimationFrame(fit)); sizes.observe(field); sizes.observe(row);

  const keep = () => {
    const name = tidy(field.value) === preset ? '' : tidy(field.value);
    if (name !== read()) saveNickname(save, seat, name);   // a suggestion that was left as it is stays one
    return name;
  };
  const tell = () => { clearTimeout(timer); timer = null; send(keep()); };
  // The device may offer a first name when the field is opened. Only selecting an option edits the field.
  const offer = async () => {
    if (seat || !P.has('firstName') || P.store === 'steam' || save.nameTouched || field.value) return;
    const r = await request('identity.firstName');
    const name = r.ok && r.value?.name;
    if (!typing || save.nameTouched || field.value || field.list || typeof name !== 'string' || !name || name.length > MAX) return;
    box.append(h('datalist', { id: 'ol-first-name' }, h('option', { value: name })));
    field.setAttribute('list', 'ol-first-name');
  };
  const start = () => {
    if (typing) return;
    M.focus(btn, false);
    typing = true; field.value = read();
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
  // An IME can pause on a candidate word before the player accepts it.
  // Wait for the committed text before saving or telling the room.
  const edited = e => {
    if (!typing) return;
    fit(); clearTimeout(timer); timer = null;
    if (!e.isComposing) { keep(); timer = setTimeout(tell, SEND_MS); }
  };
  field.addEventListener('input', edited);
  field.addEventListener('compositionend', edited);
  // (a window that goes behind another takes the keyboard too, but the field is still the one being typed in)
  field.addEventListener('blur', () => { if (document.activeElement !== field) done(); });
  // while the field has the keyboard, keys type into it rather than drive the menu; Enter and Escape end it, and up, down, and Tab move on
  field.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) { e.stopPropagation(); return; }
    if (field.list && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.stopPropagation(); return; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Tab') { done(); return; }
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); done(); if (e.key === 'Enter') onDone?.(); }
  });

  /* An app's own keyboard: over the whole screen, and it hands the name back (Apple TV), or over the field and typing into
     it (a Steam Deck), and then only for a controller: anyone else there has keys or a touchscreen. */
  const byPad = () => {
    if (!btn.isConnected || keyboard) return;
    keyboard = controllerName(M, read(), MAX, value => {
      keyboard = null;
      if (value !== undefined) { field.value = value; tell(); draw(preset); onDone?.(); }
      if (btn.isConnected) M.focus(btn, false);
    });
  };
  const open = async () => {
    if (P.display.using === 'external') return byPad();
    const over = P.form !== 'tv', pad = M.keyClick && primaryInput() === 'pad';
    const own = P.has('textInput') && (!over || pad);
    if (pad && over && !own) return byPad();
    if (!own || over) start();
    if (!own) return;
    const r = (over ? field : row).getBoundingClientRect();
    const answer = await P.textInput({ title: 'Your name', value: over ? field.value : read(), maxLength: MAX, rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } });
    if (!btn.isConnected || (over && !typing)) return;
    if (answer.ok && typeof answer.value?.value === 'string') { field.value = answer.value.value; field.value = field.value.slice(0, MAX); tell(); draw(preset); }
    done();
    if (answer.ok) onDone?.();
    if (over && pad && !answer.ok && ['unsupported', 'unavailable'].includes(answer.error?.code)) byPad();
  };
  return { el: shown, btn, draw, done: () => { sizes.disconnect(); done(); } };
}
