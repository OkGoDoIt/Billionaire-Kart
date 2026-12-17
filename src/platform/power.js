/* What the device says of itself while the game runs: the mode in its game panel (Standard, Performance, or Battery), its
   battery saver, its heat, and, for a folding one, whether it is a phone or a tablet right now. Loaded only inside an app
   that says any of it (src/main.js; the messages are in docs/native/amendments-android.md).
   Saving power or too hot, the game draws fewer pixels and no bloom while Graphics is Automatic: a quality that the player
   chose stays as chosen. */
import { shell, has, request, notify, on } from './bridge.js';

const HOT = new Set(['serious', 'critical']), FORMS = new Set(['phone', 'tablet']);

export function startPower(app) {
  const now = { mode: 'standard', lowPower: false, thermal: 'nominal' };
  const hear = d => {
    if (['standard', 'performance', 'battery'].includes(d.mode) && now.mode !== d.mode) {
      now.mode = d.mode;
      // Choosing Performance after a slow race asks for the display's full rate again.
      if (now.mode === 'performance' && asked && has('frameRate')) {
        notify('screen.frameRate', { hz: 0 });
        behind = 0; asked = false;
      }
    }
    if (typeof d.lowPower === 'boolean') now.lowPower = d.lowPower;
    if (typeof d.thermal === 'string') now.thermal = d.thermal;
    if (FORMS.has(d.form) && FORMS.has(shell.form) && d.form !== shell.form) { shell.form = d.form; app._redrawOptions?.(); }   // unfolded, or closed again
    look();
  };
  const look = () => {
    const auto = app.save.settings.quality === 'auto';
    app.gfx.thrift(auto && (now.mode === 'battery' || now.lowPower || HOT.has(now.thermal)), auto && now.mode === 'performance');
  };

  /* A race asks a fast screen for all its frames. A game that cannot come near them looks better at an even 60, so after
     five seconds of falling behind it asks for that, once. */
  let behind = 0, asked = !has('frameRate');
  const pace = () => {
    const s = app.session;
    if (asked || !s || app.attract || s.phase !== 'racing' || s.paused || app.gfx.thrifty) { behind = 0; return; }
    const { frame, beat } = app.gfx.pace;
    behind = beat < 13 && frame > beat * 1.3 ? behind + 1 : 0;
    if (behind >= 5) { asked = true; notify('screen.frameRate', { hz: 60 }); }
  };
  // A notification can overtake the initial reply or a refresh after sleep. Keep newer values per field.
  let pending = null;
  const refresh = () => {
    const changes = pending = {};
    request('device.now').then(r => {
      if (changes !== pending) return;
      pending = null;
      if (r.ok) hear({ ...r.value, ...changes });
    });
  };
  for (const ev of ['app.gameMode', 'device.power', 'screen.form']) on(ev, data => {
    if (pending) Object.assign(pending, data);
    hear(data);
  });
  refresh();
  // A native app can wake from sleep while the page was visible the whole time.
  on('app.resume', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { look(); pace(); }, 1000);
}
