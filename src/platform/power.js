/* What the phone says of itself while the game runs: the mode in its game panel (Standard, Performance, or Battery), its
   battery saver, its heat, and, for a folding one, whether it is a phone or a tablet right now. Loaded only inside an app
   that says any of it (src/main.js; the messages are in docs/native/amendments-android.md).
   Saving power or too hot, the game draws fewer pixels and no bloom while Graphics is Automatic: a quality that the player
   chose stays as chosen. */
import { shell, has, request, notify, on } from './bridge.js';

const HOT = new Set(['serious', 'critical']), FORMS = new Set(['phone', 'tablet']);

export function startPower(app) {
  const now = { mode: 'standard', lowPower: false, thermal: 'nominal' };
  const hear = d => {
    if (['standard', 'performance', 'battery'].includes(d.mode)) now.mode = d.mode;
    if (typeof d.lowPower === 'boolean') now.lowPower = d.lowPower;
    if (typeof d.thermal === 'string') now.thermal = d.thermal;
    if (FORMS.has(d.form) && FORMS.has(shell.form) && d.form !== shell.form) { shell.form = d.form; app._redrawOptions?.(); }   // unfolded, or closed again
    look();
  };
  const look = () => app.gfx.thrift(app.save.settings.quality === 'auto' && (now.mode === 'battery' || now.lowPower || HOT.has(now.thermal)));

  /* A race asks a fast screen for all its frames. A game that cannot come near them looks better at an even 60, so after
     five seconds of falling behind it asks for that, once. */
  let behind = 0, asked = !has('frameRate');
  const pace = () => {
    const s = app.session;
    if (asked || !s || app.attract || s.phase !== 'racing' || s.paused) return;
    const { frame, beat } = app.gfx.pace;
    behind = beat < 13 && frame > beat * 1.3 ? behind + 1 : 0;
    if (behind >= 5) { asked = true; notify('screen.frameRate', { hz: 60 }); }
  };
  for (const ev of ['app.gameMode', 'device.power', 'screen.form']) on(ev, hear);
  request('device.now', {}).then(r => { if (r.ok) hear(r.value); });   // what was said before this was loaded
  setInterval(() => { look(); pace(); }, 1000);
}
