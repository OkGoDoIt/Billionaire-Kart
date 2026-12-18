/* A text field and the on-screen keyboard. The keyboard covers the lower part of the screen and the game keeps its size under
   it (watchViewport in src/render/gfx.js says how much is covered), so while somebody types, the menu screen is scrolled
   to have the field's row in the part that can be seen, and put back exactly when they are done. */
const GAP = 8, NO_KEYBOARD_MS = 1200;

/** Call it just before giving `field` the focus. The row is already where it can be seen then, so the browser has no
    reason to scroll the page itself. Returns { release() }. */
export function keepInView(field, row) {
  const screen = field.closest('.menu-screen'), stage = document.getElementById('stage');
  // the mouse passing over a button moves the menu's focus there: not away from a field
  const still = e => { if (document.activeElement === field) e.stopPropagation(); };
  screen.addEventListener('pointermove', still);
  // A dedicated editor sizes itself to the visible area in CSS. Only the
  // older inline row needs the scroll spacer and an estimated starting point.
  if (screen.classList.contains('screen-privateName')) {
    return { release() { screen.removeEventListener('pointermove', still); } };
  }
  const was = screen.scrollTop, touch = matchMedia('(pointer: coarse)').matches;
  const room = Object.assign(document.createElement('div'), { className: 'typing-room' });   // something to scroll by, however short the screen
  let guessing = touch;
  const covered = () => parseFloat(stage.style.getPropertyValue('--keyboard')) || 0;
  const place = () => {
    const under = covered(), tall = screen.clientHeight;
    if (!under && !guessing) return;
    const at = screen.scrollTop;
    room.remove(); room.style.height = screen.scrollHeight + tall + 'px'; screen.append(room); screen.scrollTop = at;
    // not known yet: what the tallest keyboards leave, of a tablet's screen and of a phone's
    const [up, wide] = Math.min(window.screen.width, window.screen.height) >= 600 ? [0.58, 0.42] : [0.42, 0.16];
    const end = under ? tall - under : tall * (tall > screen.clientWidth ? up : wide), top = parseFloat(getComputedStyle(screen).getPropertyValue('--safe-t')) || 0;
    const fits = row.offsetHeight + 2 * GAP <= end - top, box = (fits ? row : field).getBoundingClientRect(), from = box.top - screen.getBoundingClientRect().top;
    if (fits && from >= top + GAP && from + box.height <= end - GAP) return;
    screen.scrollTop += from + box.height / 2 - (fits ? top + end : end) / 2;
  };
  const back = () => { room.remove(); screen.scrollTop = was; };
  // (Android can put its keyboard away and leave the field as it is)
  const moved = () => { if (covered()) { guessing = false; place(); } else if (!guessing) back(); };
  stage.addEventListener('keyboard', moved);
  const sizes = new ResizeObserver(() => requestAnimationFrame(() => room.isConnected && place()));
  for (const part of screen.children) sizes.observe(part);
  // a tablet with a keyboard of its own: nothing is covered after all
  const none = setTimeout(() => { if (guessing && !covered()) { guessing = false; back(); } }, NO_KEYBOARD_MS);
  place();
  return {
    release() {
      clearTimeout(none); sizes.disconnect(); stage.removeEventListener('keyboard', moved); screen.removeEventListener('pointermove', still);
      back();
    },
  };
}
