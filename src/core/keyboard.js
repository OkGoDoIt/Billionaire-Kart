/* Physical keys for solo and for the two halves of a shared keyboard. A key
   can appear in solo and shared play, but only once within either game. */
import { locale, t as translate } from '../i18n/index.js';
import { on } from '../platform/bridge.js';

export const KEY_LAYOUTS = { kb: 'Solo', kb1: 'Player 1', kb2: 'Player 2' };
export const KEY_ACTIONS = { left: 'Steer left', right: 'Steer right', gas: 'Accelerate', brake: 'Brake and reverse', drift: 'Drift and hop', item: 'Use item', rear: 'Look behind' };
const defaults = {
  kb: { left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], gas: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'], drift: ['ShiftLeft', 'ShiftRight', 'KeyZ'], item: ['Space', 'KeyE', 'Enter', 'KeyX'], rear: ['KeyQ', 'KeyC'] },
  kb1: { left: ['KeyA'], right: ['KeyD'], gas: ['KeyW'], brake: ['KeyS'], drift: ['ShiftLeft'], item: ['Space', 'KeyE'], rear: ['KeyQ'] },
  kb2: { left: ['ArrowLeft'], right: ['ArrowRight'], gas: ['ArrowUp'], brake: ['ArrowDown'], drift: ['ShiftRight', 'Slash'], item: ['Period', 'Enter'], rear: ['Comma'] },
};
const labels = { Space: 'Space', Enter: 'Enter', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Minus: '−', Equal: '=', Backquote: '`', IntlBackslash: 'Intl \\', IntlRo: 'Intl Ro', IntlYen: '¥', CapsLock: 'Caps Lock', Home: 'Home', End: 'End', PageUp: 'Page Up', PageDown: 'Page Down', Insert: 'Insert' };
/* What is printed on this keyboard's keys. A key is known by its place, with the name an American keyboard gives it: the key
   beside Tab is KeyQ, and says A in France. Empty until the browser or the app has said. */
let printed = {};
/** keys: { KeyW: 'z', … }. Letters and punctuation; a digit is on every number key, whatever else is. */
export function setPrinted(keys) {
  printed = {};
  for (const [code, text] of Object.entries(keys || {})) {
    if (typeof text !== 'string' || !/^(Key[A-Z]|Comma|Period|Slash|Backslash|BracketLeft|BracketRight|Semicolon|Quote|Minus|Equal|Backquote|Intl\w+)$/.test(code)) continue;
    const up = text.trim().toLocaleUpperCase(), name = [...up].length === 1 ? up : text.trim();   // (ß has no capital of one letter)
    if ([...name].length === 1 && !/\p{C}/u.test(name)) printed[code] = name;
  }
}
on('keyboard.layout', d => setPrinted(d.keys));   // an app whose web view cannot say it (heard from the start: it comes as soon as the page has said hello)
/** Ask the browser, where it can say (Chromium), now and whenever the window comes back: the layout may have been changed
    meanwhile. Nothing of this leaves the device. */
export function readLayout() {
  const ask = () => navigator.keyboard.getLayoutMap().then(map => setPrinted(Object.fromEntries(map)), () => {});
  if (!navigator.keyboard?.getLayoutMap) return;
  ask(); addEventListener('focus', ask);
}
export function keyName(code) {
  if (Object.hasOwn(printed, code)) return printed[code];
  if (Object.hasOwn(labels, code)) return labels[code];
  if (/^(Key[A-Z]|Digit[0-9])$/.test(code)) return code.slice(-1);
  if (/^Numpad(\d|Add|Subtract|Multiply|Divide|Decimal|Enter|Equal|Comma)$/.test(code)) return 'Num ' + code.slice(6);
  return null;
}
// keyName is also part of the saved driving lesson. Translate only for display.
const keypad = { Add: '+', Subtract: '−', Multiply: '×', Divide: '÷', Decimal: '.', Equal: '=', Comma: ',' };
export function keyLabel(code) {
  const raw = keyName(code);
  if (!raw || locale === 'en' || Object.hasOwn(printed, code)) return raw;
  if (code === 'Space') return translate('Space');
  if (code === 'Enter') return translate('Enter');
  if (!code.startsWith('Numpad')) return translate(raw);
  const key = code.slice(6);
  return translate('Num') + ' ' + (keypad[key] ?? translate(key));
}
// Escape, P, R, and M retain their pause, rescue, and mute shortcuts.
const allowed = code => !!keyName(code) && !['KeyP', 'KeyR', 'KeyM'].includes(code);
const peers = layout => layout === 'kb' ? ['kb'] : ['kb1', 'kb2'];
function owner(bindings, layout, code) {
  for (const id of peers(layout)) for (const action of Object.keys(KEY_ACTIONS)) {
    const slot = bindings[id][action].indexOf(code);
    if (slot >= 0) return { id, action, slot };
  }
  return null;
}
const name = (id, action) => translate(KEY_LAYOUTS[id]) + ' · ' + translate(KEY_ACTIONS[action]);
export function bindKey(bindings, layout, action, slot, code) {
  if (!allowed(code)) return { ok: false, message: 'That key is reserved. Press another key.' };
  const keys = bindings[layout][action], old = keys[slot], used = owner(bindings, layout, code);
  if (old === code) return { ok: true, message: translate('{action} uses {key}.', { action: name(layout, action), key: keyLabel(code) }) };
  let message = '';
  if (used) {
    const other = bindings[used.id][used.action];
    if (old) { other[used.slot] = old; message = ' ' + translate('{action} now uses {key}.', { action: name(used.id, used.action), key: keyLabel(old) }); }
    else if (used.id === layout && used.action === action) return { ok: false, message: 'This action already uses that key.' };
    else if (other.length > 1) { other.splice(used.slot, 1); message = ' ' + translate('Moved from {action}.', { action: name(used.id, used.action) }); }
    else return { ok: false, message: translate('{action} needs this key. Replace an existing key to swap.', { action: name(used.id, used.action) }) };
  }
  keys[slot] = code;
  return { ok: true, message: translate('{action} uses {key}.', { action: name(layout, action), key: keyLabel(code) }) + message };
}
export function keyboardBindings(raw) {
  const result = structuredClone(defaults);
  // Only adopt a complete compatible map for the group. A malformed shared
  // save cannot hand the same key to both players or leave an action empty.
  for (const group of [['kb'], ['kb1', 'kb2']]) {
    const taken = new Set();
    const valid = group.every(id => Object.keys(KEY_ACTIONS).every(a => {
      const keys = raw?.[id]?.[a];
      return Array.isArray(keys) && keys.length > 0 && keys.length <= Math.max(4, defaults[id][a].length) && keys.every(code => {
        if (typeof code !== 'string' || !allowed(code) || taken.has(code)) return false;
        taken.add(code); return true;
      });
    }));
    if (valid) for (const id of group) for (const action of Object.keys(KEY_ACTIONS)) result[id][action] = [...raw[id][action]];
  }
  return result;
}
export function resetKeys(bindings, layout) {
  const previous = Object.values(bindings[layout]).flat();
  bindings[layout] = structuredClone(defaults[layout]);
  if (layout === 'kb') return '';
  const peer = layout === 'kb1' ? 'kb2' : 'kb1', occupied = new Set(Object.values(bindings[layout]).flat()), changes = [];
  for (const [action, keys] of Object.entries(bindings[peer])) {
    const kept = keys.filter(code => !occupied.has(code));
    if (kept.length !== keys.length) { bindings[peer][action] = kept; changes.push(action); }
  }
  for (const action of changes) {
    if (bindings[peer][action].length) continue;
    // The other player may have remapped the normal fallback as well.
    const pool = [...defaults[peer][action], ...previous, ...Object.keys(labels), ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(k => 'Key' + k), ...'0123456789'.split('').map(k => 'Digit' + k)];
    const free = pool.find(code => allowed(code) && !owner(bindings, peer, code));
    bindings[peer][action].push(free);
  }
  return changes.map(a => translate('{action} now uses {key}.', { action: name(peer, a), key: bindings[peer][a].map(keyLabel).join(' / ') })).join(' ');
}
