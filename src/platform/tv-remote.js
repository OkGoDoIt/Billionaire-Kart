/* A TV's remote alone (Apple TV, Android TV) has no button for a trick and none for a drift, so it gets what a touch
   player and a phone get: tricks by themselves, and the steering help (none in a time trial). Both are options every kart
   has; nothing about the race changes. The automatic gas that goes with them is RaceSession's (_remoteGas). When a
   controller or a phone takes over, the kart follows the player's own options again.

   Where the app can feel a thumb on the remote (the Apple TV's, 'remoteSteer'), Options can have it steer: a thumb that
   slides steers as far as it has slid, and a press on the left or right edge steers hard and drifts
   (settings.remoteSteer 'slide'; 'press' is how it starts out). The app sends the thumb only while a race wants it. */
import { has, notify, on } from './bridge.js';

export function startRemoteHelp(app) {
  const input = app.input, settings = app.save.settings;
  const alone = session => !!session && !app.attract && !session.config.auto && session.race.players.length === 1 && input.remoteAlone();
  let helped = null;   // the race whose player has the help
  const before = app.afterUpdate;
  app.afterUpdate = session => {
    before?.(session);
    if (alone(session)) {
      const kart = session.race.players[0];
      helped = session; kart.autoTrick = true; kart.assist.steer = session.config.mode === 'timetrial' ? 0 : 1;
    } else if (helped === session) { helped = null; app.applySettings(true); }
  };

  if (!has('remoteSteer')) return;
  settings.remoteSteer ||= 'press';
  let thumb = 0, listening = false;
  on('remote.steer', d => { thumb = Math.max(-1, Math.min(1, Number(d.x) || 0)); });
  const poll = input.poll;
  input.poll = dt => {
    const states = poll.call(input, dt), s = app.session;
    const want = settings.remoteSteer === 'slide' && alone(s) && !s.paused && s.race.state !== 'done';
    if (want !== listening) { listening = want; thumb = 0; notify('remote.steer', { on: want }); }
    if (want) {
      const me = states[0], edge = input.keys.has('ArrowLeft') !== input.keys.has('ArrowRight');
      if (edge) me.drift = true; else if (Math.abs(thumb) > Math.abs(me.steer)) me.steer = thumb;
    }
    return states;
  };
}
