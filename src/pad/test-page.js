/* The plain page pad/index.html runs until it has a design: every state as text, every press as a button. It shows how
   little a page needs on top of PadPhone, and tools/pad-check.mjs drives it. */
import { PadPhone, codeFrom } from './phone.js';

const $ = id => document.getElementById(id);
const HELD = { wheel: ['drift', 'item', 'go'], buttons: ['left', 'right'] };
const draw = s => {
  $('ask').hidden = s.link !== 'ended';
  if (s.link === 'ended') $('why').textContent = s.why || '';
  $('info').textContent = `${s.code || ''} ${s.link}${s.screen ? '' : ', no screen'}, seat ${s.seat ?? '-'}\n${JSON.stringify(s.game)}${phone?.canFeel ? '' : '\nno vibration here'}`;
};
let phone = null;
phone = new PadPhone({ root: $('root'), onChange: draw });
window.BKPad = phone;
phone.onHit = h => { $('info').textContent = h.say; };
for (const b of document.querySelectorAll('[data-p]')) b.onclick = () => phone.press(b.dataset.p);
$('leave').onclick = () => phone.leave();
$('tilt').onclick = () => phone.tilt();
$('layout').onchange = () => {
  const layout = $('layout').value, held = $('held');
  phone.setLayout(layout); held.hidden = layout === 'thumbs';
  held.replaceChildren(...(HELD[layout] || []).map(role => { const d = document.createElement('div'); d.textContent = d.id = role; phone.controls.bind(d, role); return d; }));
};
$('ask').onsubmit = e => { e.preventDefault(); const c = codeFrom($('code').value); if (c) phone.join(c); else $('why').textContent = 'no_code'; };
const go = () => { const c = codeFrom(location.hash); if (c && !(c === phone.state.code && phone.state.link !== 'ended')) phone.join(c); else if (!c) draw(phone.state); };
addEventListener('hashchange', go);   // another code scanned into the same tab
go();
