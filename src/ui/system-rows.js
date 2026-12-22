import { t } from '../i18n/index.js';
/* Rows of the Options screen that are about this computer, and show only where they can do something:
   - "Sound output": with more than one way out for the sound, and their names to choose from (src/audio/output.js);
   - "Details for support", inside an app that keeps a log (capability 'details'): what the game runs on and what happened
     last, on the clipboard, for the player to send if they want to. The game sends nothing. */
import P from '../platform/platform.js';
import { request } from '../platform/bridge.js';
import { outputs, chosen, choose, onOutputs } from '../audio/output.js';
import { h } from './menus.js';

/** `offs`: the screen's list of what to stop when it closes. */
export function outputRow(app, offs) {
  let list = [];
  const val = h('b', {}), AUTO = { id: '', name: 'Automatic' };
  const now = () => { const id = chosen(list); return [AUTO, ...list].findIndex(o => o.id === id); };
  const row = h('button', { class: 'opt sound-out', 'data-f': true, 'data-adjust': true, hidden: true }, h('span', {}, 'Sound output'), h('div', { class: 'opt-ctl' }, val));
  const draw = () => { row.hidden = list.length < 2; val.textContent = [AUTO, ...list][Math.max(0, now())].name; };
  const step = async d => {
    const all = [AUTO, ...list], o = all[(Math.max(0, now()) + d + all.length) % all.length];
    await choose(o.id ? o : null); draw();
    app.audio?.ui('move');   // heard where the sound goes now
  };
  row.addEventListener('click', () => step(1));
  row.addEventListener('adjust', e => step(e.detail));
  const look = async () => { list = await outputs(); draw(); };
  look(); offs.push(onOutputs(look));
  return row;
}

async function details(app) {
  const r = await request('app.details');
  if (!r.ok) throw new Error(r.error.code);
  const gl = app.gfx.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
  const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean).map(p => p.id);
  const more = [t('Graphics: {renderer}, {quality}', { renderer: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER), quality: t(app.gfx.qualityName) }),
    t('Controllers: {names}', { names: pads.join('; ') || t('none') })];
  const [head, ...rest] = String(r.value.text || '').split('\n\n');
  return [[head, ...more].join('\n'), ...rest].join('\n\n');
}

export function detailsRow(app) {
  if (!P.has('details')) return null;
  const val = h('b', {}, 'Copy');
  const copy = async () => {
    app.audio?.ui('select');
    try { await navigator.clipboard.writeText(await details(app)); val.textContent = 'Copied'; } catch { val.textContent = 'Not copied'; }
    setTimeout(() => { val.textContent = 'Copy'; }, 2000);
  };
  return h('button', { class: 'opt', 'data-f': true, onclick: copy }, h('span', {}, 'Details for support'), h('div', { class: 'opt-ctl' }, val));
}
