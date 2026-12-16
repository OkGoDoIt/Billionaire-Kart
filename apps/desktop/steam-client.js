'use strict';
/* Steam itself, behind the few functions steam.js needs. connect() gives an object with exactly these, or null:
     id, name                     the player: SteamID64 as text, and the name they go by
     launchLine()                 what a friend's Join Game added to the start of the game
     presence(key, value)         one line of rich presence; '' takes it away
     friends()                    [{ id, name, connect }] of the friends in this game; connect is '' when theirs cannot be joined
     overlay()                    can Steam draw its own screens over the game now?
     show(what), invite(connect)  open one: 'achievements', 'community', or the list of friends to invite
     unlock(name), submit(board, ms)     promises of true or false
     keyboard({ x, y, w, h })     Steam's keyboard, clear of that field (pixels of the window): true if it came up
     on(event, fn)                'join' (connect text), 'overlay' (open or not), 'keyboard' (it was closed)
     tick(), close()
   test/steam-standin.js has the same functions, and the tests and BK_STEAM=standin use it.

   The library is steamworks-ffi-node 0.12.0 (MIT), which calls Valve's own steam_api library. Neither is in this repository or
   in package.json: Valve's comes with an agreement that the owner has to accept (docs/native/steam.md). Two of Steam's
   notices have no function in the library (joining a friend, and the keyboard being closed), so they are asked for with its
   own SteamPushCallback class: look at `hear` again whenever the library's version changes.
   THIS FILE HAS NOT RUN against Steam. It was written from Valve's public documentation and the library's source. */
const path = require('node:path');

const ASCENDING = 1, MILLISECONDS = 3, KEEP_BEST = 1, ONE_LINE = 0, FRIENDS = 4;   // Steam's own numbers for these
const JOIN = { name: 'GameRichPresenceJoinRequested_t', id: 337, size: 264 };         // the friend (8 bytes), then 256 of text
const KEYBOARD_CLOSED = { name: 'FloatingGamepadTextInputDismissed_t', id: 738, size: 1 };

/** The text in a fixed field, up to its first zero byte. */
const text = bytes => { const end = bytes.indexOf(0); return bytes.subarray(0, end < 0 ? bytes.length : end).toString('utf8'); };

/** `dir`: where the package keeps the library (node_modules) and Valve's files (sdk): scripts/steam.mjs puts them there. */
function connect({ appId, dir, log = () => {}, load = require }) {
  const modules = path.join(dir, 'node_modules', 'steamworks-ffi-node');
  let sdk, PushCallback;
  try {
    sdk = load(modules).SteamworksSDK.getInstance();
    PushCallback = load(path.join(modules, 'dist', 'internal', 'SteamPushCallback.js')).SteamPushCallback;
    sdk.setLogger({ debug() {}, info() {}, warn: (...a) => log('steam:', ...a), error: (...a) => log('steam:', ...a) });
    sdk.setSdkPath(path.join(dir, 'sdk'));
    if (!sdk.init({ appId })) return null;   // Steam is not running, nobody is signed in, or the game is not theirs
  } catch (e) { log('steam: not here:', String(e && e.message || e)); return null; }

  const heard = [], listeners = { join: [], overlay: [], keyboard: [] };
  const tell = (event, value) => { for (const fn of listeners[event]) fn(value); };
  const hear = ({ name, id, size }, fn) => {
    try {
      const c = new PushCallback(sdk.libraryLoader, sdk.apiCore, name, id, size, fn);
      c.register(); heard.push(c);
    } catch (e) { log('steam: cannot listen for', name, String(e && e.message || e)); }
  };
  hear(JOIN, bytes => tell('join', text(bytes.subarray(8))));
  hear(KEYBOARD_CLOSED, () => tell('keyboard'));
  sdk.overlay.onGameOverlayActivated(e => tell('overlay', !!e.active));

  const boards = new Map();   // name -> its number, once Steam has answered
  return {
    id: String(sdk.getStatus().steamId || ''),
    name: sdk.friends.getPersonaName() || '',
    launchLine: () => sdk.apps.getLaunchCommandLine() || '',
    presence: (key, value) => { sdk.richPresence.setRichPresence(key, value || ''); },
    friends: () => sdk.friends.getAllFriends(FRIENDS)
      .filter(f => Number(sdk.friends.getFriendGamePlayed(f.steamId)?.gameId) === appId)
      .map(f => ({ id: String(f.steamId), name: f.personaName, connect: sdk.richPresence.getFriendRichPresence(f.steamId, 'connect') || '' })),
    overlay: () => sdk.utils.isOverlayEnabled(),
    show: what => sdk.overlay.activateGameOverlay(what === 'achievements' ? 'Achievements' : 'Community'),
    invite: to => sdk.overlay.activateGameOverlayInviteDialogConnectString(to),
    unlock: async name => (await sdk.achievements.isAchievementUnlocked(name)) || sdk.achievements.unlockAchievement(name),
    submit: async (board, ms) => {
      if (!boards.has(board)) {
        const found = await sdk.leaderboards.findOrCreateLeaderboard(board, ASCENDING, MILLISECONDS);
        if (!found) return false;
        boards.set(board, found.handle);
      }
      return !!(await sdk.leaderboards.uploadScore(boards.get(board), ms, KEEP_BEST));
    },
    keyboard: ({ x, y, w, h }) => sdk.utils.showFloatingGamepadTextInput(ONE_LINE, x, y, w, h),
    on: (event, fn) => { listeners[event].push(fn); },
    tick: () => sdk.runCallbacks(),
    close: () => { for (const c of heard.splice(0)) c.unregister(); sdk.shutdown(); },   // Steam must let go of them first
  };
}

module.exports = { connect };
