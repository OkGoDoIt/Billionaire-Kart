/* A TV's remote alone (Apple TV, Android TV) has no button for a trick and none for a drift, so it gets what a touch
   player and a phone get: tricks by themselves, and the steering help (none in a time trial). Both are options every kart
   has; nothing about the race changes. The automatic gas that goes with them is RaceSession's (_remoteGas). When a
   controller or a phone takes over, the kart follows the player's own options again. */
export function startRemoteHelp(app) {
  let helped = null;   // the race whose player has the help
  const before = app.afterUpdate;
  app.afterUpdate = session => {
    before?.(session);
    const players = session.race.players;
    if (!app.attract && !session.config.auto && players.length === 1 && app.input.remoteAlone()) {
      helped = session; players[0].autoTrick = true; players[0].assist.steer = session.config.mode === 'timetrial' ? 0 : 1;
    } else if (helped === session) { helped = null; app.applySettings(true); }
  };
}
