/* Friends' room name entry for players with a controller and no system keyboard.
   Keep edits local until Done. A room update can take this screen away at any time. */
import { h } from './menus.js';

export function controllerName(M, initial, max, finish) {
  const screen = M.screen, previous = screen.onAction;
  const output = h('output', { 'aria-live': 'polite', dir: 'auto' });
  const count = h('span', { class: 'key-count' });
  const grid = h('div', { class: 'name-keys' });
  const dialog = h('dialog', { class: 'panel name-pad', 'aria-label': 'Your name' },
    h('h2', {}, 'Your name'), h('div', { class: 'name-line' }, output, count), grid);
  let name = initial, upper = !name;
  const letters = [], rows = [];
  const draw = () => {
    output.textContent = name;
    count.textContent = name.length + ' / ' + max;
    for (const key of letters) key.textContent = upper ? key.textContent.toUpperCase() : key.textContent.toLowerCase();
  };
  const close = value => {
    if (!dialog.open) return;
    screen.onAction = previous;
    dialog.close(); dialog.remove(); finish(value);
  };
  const type = char => {
    if (name.length >= max || (char === ' ' && (!name || name.endsWith(' ')))) return;
    name += char; upper = char === ' '; draw();
  };
  const erase = () => { name = Array.from(name).slice(0, -1).join(''); upper = !name || name.endsWith(' '); draw(); };
  const key = (label, act, size = 1) => {
    const b = h('button', { class: 'ol-key', 'data-f': true, onclick: act }, label);
    b.style.gridColumn = 'span ' + size;
    rows.at(-1).push(b); grid.append(b); return b;
  };
  for (const line of ['1234567890', 'QWERTYUIOP', "ASDFGHJKL'", 'ZXCVBNM-.']) {
    rows.push([]);
    for (const char of line) {
      const b = key(char, () => type(b.textContent));
      if (/[A-Z]/.test(char)) letters.push(b);
    }
  }
  key('Aa', () => { upper = !upper; draw(); }).setAttribute('aria-label', 'Change case');
  rows.push([]);
  key('Cancel', () => close(), 2);
  key('Space', () => type(' '), 3);
  key('Delete', erase, 2);
  key('Done', () => close(name), 3).classList.add('finish');

  // The system dialog keeps focus out of the room. Move between rows by column, including the wide keys.
  const first = rows[2][0]; // A
  const center = el => el.offsetLeft + el.offsetWidth / 2;
  screen.onAction = action => {
    const active = grid.contains(M.focusEl) ? M.focusEl : first;
    const i = rows.findIndex(row => row.includes(active)), row = rows[i];
    if (action === 'back' || action === 'pause') close();
    else if (action === 'confirm') { M.app.audio?.ui('select'); active.click(); }
    else if (action === 'left' || action === 'right') {
      M.focus(row[(row.indexOf(active) + (action === 'right' ? 1 : -1) + row.length) % row.length]);
    } else if (action === 'up' || action === 'down') {
      const next = rows[(i + (action === 'down' ? 1 : -1) + rows.length) % rows.length];
      const distance = b => Math.abs(center(b) - center(active));
      M.focus(next.reduce((a, b) => distance(a) <= distance(b) ? a : b));
    }
    return true;
  };
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  dialog.addEventListener('keydown', e => {
    if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); erase(); }
  });
  draw(); screen.el.append(dialog); dialog.showModal(); M.focus(first, false);
  return { close: () => close() };
}
