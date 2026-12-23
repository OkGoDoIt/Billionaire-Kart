'use strict';
/* Steam in the game (contract: services, invite, textInput, cloudSave; docs/native/steam.md). Only a package made for Steam
   (BK_STORE=steam: "store": "steam" in its package.json) looks for it. When Steam is not there, nothing here is offered, and the
   game is the same without it. Everything goes through the few functions of steam-client.js, which the tests replace with
   test/steam-standin.js; so does an unpackaged run with BK_STEAM=standin, and BK_STEAM=480 uses Valve's own test app.
   Electron only where it is handed in (kit), so plain Node runs the tests. */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { fromConnect, connectText } = require('./links');
const { MAX_KEYS, BUSY, retry, GHOST, ghostTime, MAX_GHOST_BYTES } = require('./store');

const TICK_MS = 100;            // how often Steam may speak
const OVERLAY_LOOKS = 60;       // Steam's overlay comes up some seconds after the game; a minute of looking is enough
const ID = /^7656\d{13}$/;      // a person's SteamID64
const COMMUNITY = 'steam://openurl/https://steamcommunity.com/';

/* What friends see under the player's name. The tokens are in steam/rich-presence.vdf, which is uploaded in Steamworks. No room code
   and no name is ever in the words. */
function words(state, room) {
  const racing = state?.screen === 'race';
  if (room) return room.public ? 'Online' : racing ? 'FriendsRace' : 'FriendsRoom';
  if (!racing) return 'Menus';
  return { grandprix: 'GrandPrix', quick: 'QuickRace', timetrial: 'TimeTrial', online: 'Online' }[state.mode] || 'Menus';
}

/* The player's room, from room.state, or from app.state for a game from before it: { code, public, members, open, quiet } or null.
   quiet: nobody is there and nobody was invited, as in a room that only the Players screen opened. Friends see nothing of it. */
function roomNow(told, state) {
  if (told !== undefined) return told && { code: told.code, public: !!told.public, members: told.members | 0, open: !told.public && (told.members | 0) < (told.capacity || 8), quiet: !told.public && told.holdMs === 0 };
  const r = state?.room;
  return r ? { code: r.code, public: !r.joinable, members: 0, open: !!r.joinable } : null;
}

const achievement = id => 'ACH_' + id.toUpperCase();
/* A board's name can be seen on Steam, so two tracks have the plain names they have in Game Center (gamekit.mjs). */
const PLAIN = { 'apple-park': 'cupertino', 'wework-memorial': 'coworking' };
const board = id => id.replace(/^tt150_(.+)$/, (_, track) => 'tt150_' + (PLAIN[track] ?? track)).toUpperCase().replace(/-/g, '_');

/* One connection for each run, made at the first call: the save folder needs the player before there is a window. */
let client;
function start({ pkg = {}, dev = false, dir = '', log = () => {}, env = process.env }) {
  if (client !== undefined) return client;
  const trial = dev ? env.BK_STEAM : '';
  if (trial === 'standin') client = require('./test/steam-standin').standin({ overlay: true, log });
  else if (pkg.store === 'steam' || /^\d+$/.test(trial || '')) client = require('./steam-client').connect({ appId: Number(trial || pkg.steamAppId), dir, log });
  else client = null;
  if (client) log('steam: signed in');
  else if (pkg.store === 'steam') log('steam: not there; the game goes on without it');
  return client;
}

/* One save folder for each Steam player, so that two people on one Deck do not share trophies. The first of them takes over what
   was played before Steam. Without Steam, in a copy that comes from it: the folder of the only player there has been. */
function saveFolder(base, opts) {
  const steam = start(opts), log = opts.log || (() => {});
  if (!steam && opts.pkg?.store !== 'steam') return base;
  let known = [];
  try { known = fs.readdirSync(base).filter(f => ID.test(f)); } catch { /* nothing yet */ }
  if (!steam || !ID.test(steam.id)) return known.length === 1 ? path.join(base, known[0]) : base;
  const own = path.join(base, steam.id);
  if (!known.length) {
    const tmp = path.join(base, 'moving');
    try {
      const files = fs.existsSync(base) ? fs.readdirSync(base).filter(f => f === 'billionaire-kart-v2.json' || GHOST.test(f)) : [];
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.mkdirSync(tmp, { recursive: true });
      for (const f of files) fs.copyFileSync(path.join(base, f), path.join(tmp, f));
      fs.renameSync(tmp, own);   // whole or not at all
      if (files.length) log('steam: took over the save from before Steam,', files.length, 'files');
    } catch (e) { log('steam: the earlier save was not copied:', String(e && e.message || e)); return base; }
  }
  return own;
}

/* Local storage, cookies, and the crash report queue belong to the same player as the save.
   The profile name never contains the Steam ID. */
function partition(dir) {
  const id = path.basename(dir);
  return ID.test(id) ? 'persist:player-' + createHash('sha256').update(id).digest('hex') : null;
}

/* Steam Auto-Cloud takes records.json and the ghost files only (docs/native/steam.md).
   Filter in both directions, so an older copy cannot import or export a name or an online identity. */
function records(text) {
  if (typeof text !== 'string' || text.length > 200000) return null;
  try {
    const { best, trophies, stats } = JSON.parse(text);
    if (![best, trophies, stats].every(v => v && typeof v === 'object' && !Array.isArray(v))) return null;
    return JSON.stringify({ best, trophies, stats });
  } catch { return null; }
}
/* On resume Steam may have replaced Auto-Cloud files while both the game and its save store
   were asleep. Only time-trial ghosts and records.json belong to that sync. The main save,
   controls, room name, and online player stay local. */
function cloud(kit, steam) {
  const file = path.join(kit.saveDir, 'records.json');
  kit.caps.push('cloudSave');
  let seen, revision = 0, started = false;
  function read() {
    try { return records(fs.readFileSync(file, 'utf8')) ?? undefined; }
    catch (e) { if (e.code === 'ENOENT') return null; kit.log('steam: records unavailable', e.code); }
  }
  kit.on('app.hello', () => { started = false; });
  kit.on('cloud.get', (_, answer) => {
    started = true;
    revision = 0;
    seen = read();
    answer?.ok({ values: seen ? [seen] : [] });
  });
  function refresh() {
    if (!started) return false;   // the next page will take its snapshot from disk
    const value = read();
    if (value === undefined) return false;   // damaged or unavailable: never write over it
    if (value !== seen) {
      seen = value;
      kit.send('cloud.changed', { value, revision: ++revision });
    }
    return true;
  }
  kit.on('cloud.set', ({ value, revision: base = 0 }) => {
    const text = records(value);
    // A pending page write can arrive before the Steam callback. Recheck before replacing the file.
    if (!text || !refresh() || base !== revision || text === seen) return;
    let saved = false;
    try {
      fs.mkdirSync(kit.saveDir, { recursive: true });
      fs.writeFileSync(file + '.tmp', text, { flush: true });
      retry(() => {
        // Another machine's records may have arrived while the temporary file
        // was flushing or while waiting for a Windows lock to clear.
        if (!refresh() || base !== revision) return;
        fs.renameSync(file + '.tmp', file);
        seen = text;
        saved = true;
      }, code => BUSY.has(code));
    } catch (e) { kit.log('steam: records not saved', e.code); }
    finally {
      if (!saved) try { fs.rmSync(file + '.tmp', { force: true }); } catch { /* retry on the next write */ }
    }
  });
  if (kit.saveStore) kit.saveStore.cloudGhosts = true;
  // Steam can report many files immediately after a wake. Run one scan at a time,
  // with another pass if something changed while it was reading.
  let scanning = false, again = false;
  const wake = async () => {
    refresh();
    if (!kit.saveStore) return;
    if (scanning) { again = true; return; }
    scanning = true;
    try {
      do {
        again = false;
        try { await refreshGhosts(kit); } catch (e) { kit.log('steam: ghosts unavailable', e.code); }
      } while (again);
    } finally { scanning = false; }
  };
  steam.on('files', wake);
  kit.powerMonitor?.on('resume', wake);
}

// A ghost is a separate time-trial replay. Keep the faster run, even if a slower one was
// recorded more recently. Read them off the window thread, one file at a time.
async function refreshGhosts({ saveDir, saveStore, send }) {
  const files = (await fs.promises.readdir(saveDir)).filter(f => GHOST.test(f)).slice(0, MAX_KEYS);
  for (const name of files) {
    const key = name.slice(0, -5).replace(/~/g, ':'), file = path.join(saveDir, name);
    const before = saveStore.get(key);
    let entry, text;
    try {
      if ((await fs.promises.stat(file)).size > MAX_GHOST_BYTES) continue;
      text = await fs.promises.readFile(file, 'utf8');
      entry = JSON.parse(text);
    } catch { continue; }
    const here = saveStore.get(key);
    if (here?.v !== before?.v || here?.at !== before?.at || !Number.isFinite(entry?.at) || typeof entry.v !== 'string' || here?.v === entry.v) continue;
    const time = ghostTime(entry.v);
    if (!Number.isFinite(time)) continue;
    if (!here || time < ghostTime(here.v)) {
      const change = saveStore.adoptGhost(key, { v: entry.v, at: entry.at, size: Buffer.byteLength(text) });
      if (change) send('store.changed', { ...change, source: 'cloud' });
    } else {
      const change = { key, value: here.v, at: here.at + 1 };
      const result = saveStore.set({ ...change, base: here.at });
      if (result.ok || result.conflict) send('store.changed', { ...(result.conflict || change), source: 'cloud' });
    }
  }
}

function attach(kit, { steam = client, open = url => require('electron').shell.openExternal(url), every = setInterval, later = setTimeout, scaleOf = win => require('electron').screen.getDisplayMatching(win.getBounds()).scaleFactor } = {}) {
  if (!steam) return;
  const appId = Number(kit.pkg?.steamAppId) || 0;
  // (rooms: what the page says of its room, which other features of the app may have asked for already)
  for (const cap of ['services', 'services.achievements', 'services.leaderboards', 'invite', 'textInput', 'rooms']) if (!kit.caps.includes(cap)) kit.caps.push(cap);
  kit.fields.invites = [];

  /* ---- the player ---- */
  const status = () => ({ kind: 'steam', signedIn: true, ...(steam.name && { alias: steam.name }) });
  if (kit.saveDir && path.basename(kit.saveDir) === steam.id && ID.test(steam.id)) cloud(kit, steam);
  kit.on('services.status', (_a, answer) => answer?.ok(status()));

  /* ---- achievements and Time Trial boards: one at a time, and a failure is tried again at the next start ---- */
  let work = Promise.resolve();
  const next = (what, fn) => { work = work.then(fn).then(ok => { if (!ok) kit.log('steam: not taken:', what); }, e => kit.log('steam:', what, String(e && e.message || e))); };
  kit.on('achievement.unlock', a => { if (/^\w{1,60}$/.test(a.id)) next(a.id, () => steam.unlock(achievement(a.id))); });
  kit.on('leaderboard.submit', a => { if (/^[\w-]{1,80}$/.test(a.board) && Number.isInteger(a.value) && a.value > 0) next(a.board, () => steam.submit(board(a.board), a.value)); });
  kit.on('services.show', (a, answer) => {
    const what = a.view || a.what;
    // over the game where Steam can draw there; else Steam's own window (in gaming mode, its own screen)
    if (steam.overlay()) steam.show(what === 'achievements' ? 'achievements' : 'community');
    else if (appId) open(COMMUNITY + (what === 'achievements' ? `my/stats/${appId}/achievements` : `stats/${appId}/leaderboards/`));
    else return answer?.fail('unavailable', 'no page on Steam yet');
    answer?.ok({});
  });

  /* ---- the room: Join Game, invitations, and what friends see ---- */
  let told, state = null;
  const said = new Map();
  const presence = (key, value) => { if (said.get(key) !== value) { said.set(key, value); steam.presence(key, value); } };
  const show = () => {
    const now = roomNow(told, state), room = now?.quiet ? null : now;
    presence('connect', room?.open && connectText(room.code) || '');   // a friend's Join Game appears with it, and goes with it
    presence('steam_player_group', room && !room.public ? room.code || '' : '');
    presence('steam_player_group_size', room && !room.public && room.members ? String(room.members) : '');
    presence('steam_display', '#' + words(state, room));
  };
  kit.on('room.state', a => { told = a.room && typeof a.room === 'object' && typeof a.room.code === 'string' ? a.room : null; show(); });
  kit.on('app.state', a => { state = a; show(); });
  show();
  const join = text => { const url = fromConnect(text, kit.liveOrigin); if (url) kit.link(url, 'steam'); else if (text) kit.log('steam: a way to join that is not a room'); };
  steam.on('join', join);
  join(steam.launchLine());

  kit.on('invite.open', (a, answer) => {
    const room = roomNow(told, state), to = a.kind === 'steam' && room?.open && connectText(room.code);
    if (!to || !steam.overlay()) return answer?.fail('unavailable', 'no room to invite to');
    steam.invite(to);
    answer?.ok({ result: 'menu' });   // Steam's list is up, and never says whom the player picked: the page says nothing either
  });

  /* ---- Steam's overlay: the game waits under it, and only with it can Steam show whom to invite ---- */
  steam.on('overlay', on => kit.send(on ? 'app.pause' : 'app.resume', { reason: 'overlay' }));
  let looks = 0;
  const look = () => {
    if (steam.overlay()) { kit.fields.invites = [{ kind: 'steam', label: 'Invite Steam friends' }]; kit.send('invites.changed', { invites: kit.fields.invites }); }
    else if (++looks < OVERLAY_LOOKS) later(look, 1000);
  };
  look();

  /* ---- Steam's keyboard, over a field that has the cursor: it types into the game, so the answer is only that it is closed ---- */
  let typing = null;
  const typed = () => { const done = typing; typing = null; done?.ok({}); };
  steam.on('keyboard', typed);
  kit.on('ui.textInput', (a, answer) => {
    typed();
    const r = a.rect || {}, scale = kit.win ? scaleOf(kit.win) || 1 : 1;   // the page counts in points, Steam in the window's pixels
    const box = Object.fromEntries(['x', 'y', 'w', 'h'].map(k => [k, Math.max(0, Math.round((Number(r[k]) || 0) * scale))]));
    if (!steam.keyboard(box)) return answer?.fail('unavailable', 'no keyboard');
    typing = answer;
  });

  const timer = every(() => steam.tick(), TICK_MS);
  kit.app?.on('will-quit', () => { clearInterval(timer); try { steam.close(); } catch (e) { kit.log('steam: closing', String(e)); } });
}

module.exports = { attach, start, saveFolder, partition, words, roomNow, achievement, board, _reset: () => { client = undefined; } };
