'use strict';
/* What this computer is to the player right now (contract 3.1): 'desktop', with a window and its settings, or 'handheld',
   full screen and played with a controller. It goes by the session and never by the maker, as Valve advises: in gaming mode
   a Legion Go is a handheld as much as a Steam Deck is, and a Deck or a Steam Machine at a desk is a desktop.
   Gaming mode is Steam's own full-screen session (gamescope, also on Bazzite and others) or a game started from Big Picture.
   SteamDeck=1 says only what the hardware is, so it counts when no desktop is named: that keeps it as the switch for
   trying a Deck on any computer. Plain Node, unit-tested. */
function formOf(env = {}, platform = process.platform) {
  const desktops = String(env.XDG_CURRENT_DESKTOP || '').split(':').filter(Boolean);
  if (platform === 'linux' && (env.SteamGamepadUI === '1' || desktops.includes('gamescope'))) return 'handheld';
  return env.SteamDeck === '1' && !desktops.length ? 'handheld' : 'desktop';
}

module.exports = { formOf };
