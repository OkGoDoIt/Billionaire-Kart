import { trackPicture } from '../i18n/thumbnails.js';
/* Online play's screens and the flow between them (docs/online-protocol.md). Loaded with import() the first time
   the player goes online (App.goOnline), so the offline game never fetches it; it in turn loads the connection
   and the race netcode the same way. Every screen is a Menus screen (s_<name>) added to the app's Menus, built
   from the menu's own pieces; styles/online.css only arranges them.

   The room is the truth: every {t:"room"} goes through route(), which shows the screen for the room's phase
   (lobby, track, race, results) and lets the screen already showing update itself in place. */
import { locale, t as translate } from '../i18n/index.js';
import { DRIFT_TIPS, RACE_TIPS, SOLO_JOKES } from '../content/lobby.js';
import { finishScreen } from './results.js';
import { colors as COLORS } from './players.js';
import { h, hex, LEVELS, CC_LIST, icon, sectionTitle, engineCard, selected } from './menus.js';
import { RACERS, RACER_BY_ID } from '../content/racers.js';
import { TRACKS, TRACK_BY_ID, trackReady } from '../content/tracks.js';
import { CUPS, CUP_BY_ID, cupOrder } from '../content/cups.js';
import { CLASSES } from '../race/kart.js';
import { forgetRoom } from '../game/resume.js';
import { RaceSession } from '../game/session.js';
import { itemIcon } from './hud.js';
import { fmtTime } from '../core/util.js';
import { namePicker } from './name-picker.js';
import { rememberPublic } from '../game/local-names.js';
import { handleName } from '../i18n/handles.js';
import { tierOf, fmtMoney, fmtMoneyChange } from '../content/valuation.js';
import { ROOM_LETTERS as CODE_LETTERS, ROOM_RE } from './install.js';
import { track, onCodesChanged } from '../core/tally.js';
import { roomName } from './room-name.js';
import { syncLocal, localNickname, addLocalSeat, privateRules, roomKind, multiScreen, drivers, localSeat, driverTag, refreshPeople, waitingStatus } from './private.js';
import { directSeat, noSeat, screenChoices, privateFinish, voteProgress } from './private-guest.js';
import { cameraHelp } from './camera-access.js';
import { hasCamera, readInvitation, scanQR } from './qr-scanner.js';
import { hasQRPhoto, choosePhoto, nativeQR } from './qr-photo.js';
import { Nearby } from './nearby.js';
import { primaryInput } from '../platform/device.js';
import { connecting, deck, intermission, signalMark } from './connecting.js';
import { startFriends } from '../platform/go.js';
import { roomTitle, tellRoom, inviting, invites, onInvites, openInvite, roomNameOf, onSuggestedName } from '../platform/rooms.js';
import { coded, codeIn, newCode } from '../core/links.js';
import { roomOf, screenIn, howIn, api, CONNECT_MS, openSession, socket, siteOrigin, goQuery, freshFiles, lastMove, canMove, keptAt, homeAt, keepAddress, fetchKept, stayHere } from '../core/server.js';
import { raceVersion } from '../core/version.js';
import P from '../platform/platform.js';

/* eight members, eight colors: the four player colors, then four more in the same bright family */
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const QS = new URLSearchParams(location.search);
const BACKSPACE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h11v14H9l-6-7z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/><path d="m12 9 5 6m0-6-5 6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
const CAMERA_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h2l1.6-2h5.8l1.6 2h2A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.6" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>';
const PHOTO_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"><rect x="2.5" y="3.5" width="19" height="17" rx="3"/><path d="m3 18 5-5 3 3 5-6 5 6"/><circle cx="8" cy="9" r="1" fill="currentColor"/></svg>';
const SETTINGS_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M10 1h4l.6 2.8 1.5.6 2.5-1.5 2.8 2.8-1.5 2.5.6 1.5 2.5.5v3.6l-2.5.5-.6 1.5 1.5 2.5-2.8 2.8-2.5-1.5-1.5.6L14 23h-4l-.6-2.8-1.5-.6-2.5 1.5-2.8-2.8 1.5-2.5-.6-1.5-2.5-.5v-3.6l2.5-.5.6-1.5-1.5-2.5 2.8-2.8 2.5 1.5 1.5-.6zM16 12a4 4 0 1 0-8 0 4 4 0 1 0 8 0"/></svg>';
const KEYS_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M6.5 10h1M10.5 10h1M14.5 10h1M8 14h8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const CLOSED = 'That room has closed.', CHECK_CONNECTION = 'Check your connection and try again.';
const NO_CODE = 'No room code. The server missed the start.';
const LOST_MS = 30000, ASK_MS = 10000;   // a lost connection, any other request
const NBSP = '\u00a0';
const STANDS_MS = 2500;         // how long a choice just made stands against room messages that do not have it yet
const LATE_MS = 8000;           // the time to pick a track is nearly up
const NOTE_MS = 3600;           // how long a line about someone else stays up
const BLINK_MS = 2000;          // a connection that is back within this is not worth a line
const RESULTS_MS = 5000;        // the results stay up this long before the game moves to a new version
const CLOSED_BY_UPDATE = 'bk-room-closed';   // sessionStorage: the page is moving to a new version, and its room has gone
const STORE_NAME = { appstore: 'the App Store', play: 'Google Play' };
const UPDATING = 'The race server is updating. Back in a moment.', UPDATED = 'That room closed for an update.';
const WATCHING = 'You’re racing next';
const JOIN_ERRORS = { no_room: 'No room has that code.', full: 'That room is full.', version: 'That room is on a different version of the game.' };
/* The same for someone who followed a link, pressed a room nearby, or pasted: they typed no code to look at again. */
const NO_ROOM = { no_room: 'That room has closed', full: 'That room is full', version: 'That room is on a different version of the game' };

/** The room code in a scanned QR code or a link ("https://…/r/BCDF"), or a bare code; null if neither. */
function roomFromText(text) {
  const code = String(text || '').trim().toUpperCase();
  return ROOM_RE.test(code) ? code : controllerFromText(text) ? null : roomOf(text) || null;
}
/** A controller QR is a /pad/ link, never a room invitation. Only take its code, never navigate to a scanned URL. */
function controllerFromText(text) {
  try {
    const u = new URL(text), code = u.hash.slice(1).toUpperCase();
    return u.origin === siteOrigin() && u.pathname === '/pad/' && ROOM_RE.test(code) ? code : null;
  } catch { return null; }
}
/** The objects in a list from the server, or none if it is not a list. */
const listOf = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
/** A room's address: what Share sends and what the QR code holds. Its preview is the invitation (server: Web/Invites.cs). */
const roomUrl = code => `${siteOrigin()}/r/${code}`;
/** The QR code for a room's address as SVG: dark modules on white, with the quiet zone the readers need. */
function qrSvg(encode, code, i, screen) {
  const url = roomUrl(code) + (screen ? '?screen=' + encodeURIComponent(screen) : '');
  const { data, size } = encode(coded(url, i), { ecc: 'M', border: 4 });
  let d = '';
  data.forEach((row, y) => { for (let x = 0; x < size; x++) { if (!row[x]) continue; let w = 1; while (row[x + w]) w++; d += `M${x} ${y}h${w}v1h-${w}z`; x += w - 1; } });
  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#12142b"/></svg>`;
}

/** "0:14" from a server time. */
const clockText = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// The counts exclude this player. People in another room aren't necessarily available to race.
// Keep historical matching time distinct from the live deadline for voting.
function typicalWait(p) {
  if (!p?.online || !Number.isFinite(p.waitSeconds) || !(p.waitSamples >= 3)) return '';
  const s = p.waitSeconds;
  const time = s < 5 ? translate('under 5 sec') : s < 58 ? translate('about {count} sec', { count: Math.round(s / 5) * 5 }) : translate('about {count} min', { count: Math.round(s / 60) });
  return translate('Typical wait · {time}', { time });
}

function activity(p, inLobby = false) {
  if (!p) return '';
  if (!p.online) return 'You’re the only player online.';
  const counts = [translate('{count} online', { count: p.online + 1 })];
  if (p.available) counts.push(translate('{count} at the menu', { count: p.available }));
  if (p.waiting) counts.push(translate('{count} in public lobbies', { count: p.waiting }));
  if (p.racing) counts.push(translate('{count} racing in public', { count: p.racing }));
  return (inLobby ? counts.slice(0, 2) : counts).join(' · ');
}

const nextTip = deck(RACE_TIPS), soloJoke = deck(SOLO_JOKES);
const boardLine = {
  all: deck([
    'Counting the yachts. Including the little yachts on the yachts.',
    'Checking the couch cushions for loose millions.',
    'Someone put “priceless” in the net worth column.',
    'The top ten all claim to be self-made. Even the heirs.',
    'Sorting by net worth. The ethics column is blank.',
    'Adding up the offshore accounts. We found another island.',
    'Someone bought the spreadsheet to get on top.',
    'Converting “a small loan from Dad” to dollars.',
  ]),
  week: deck([
    'Subtracting last week’s yacht from today’s yacht.',
    'A seven-day week? The interns counted nine.',
    'Checking who bought the dip and who drove into it.',
    'One racer filed a speed boost as capital gains.',
    'Separating this week’s gains from last week’s excuses.',
    'Checking whether a lap counts as a fiscal quarter.',
    'Someone wants to start the week right after their crash.',
    'A single good Tuesday is carrying this entire portfolio.',
  ]),
};
const levelName = id => (LEVELS.find(l => l[0] === id) || LEVELS[1])[1];
/** "Single races · 150cc · KartGPT Pro · Everyone picks the track" */
function rulesLine(rules) {
  const parts = [rules.mode === 'cup' ? (CUP_BY_ID[rules.cup]?.name || 'Cup') : 'Single races', CLASSES[rules.cc]?.label || `${rules.cc}cc`, rules.cpus ? levelName(rules.level) : 'No AI racers'];
  if (rules.mode !== 'cup') parts.push('Everyone votes on the track');
  return parts.map(s => translate(s)).join(' · ');
}

export class Online {
  constructor(app) {
    this.app = app; this.menus = app.menus;
    this.conn = null; this.Conn = null; this.NetRace = null;
    this.me = null;            // { id, handle, rating: { valuation, races } } from /api/session
    this.room = null;          // the latest room, or null when not in one
    this.state = 'idle';       // idle | connecting | ready | failed | elsewhere | updating | stuck (the update did not work) | store (only a new app can help)
    this.updating = false; this.progress = null; this.pendingGo = null;
    this.move = null;          // while updating in a room, until the page goes: { race, at, stop }, the move that _stay can still call off
    this.notice = null;        // one line for the hub ("That room has closed.")
    this.names = new Map();    // member id -> { handle, name }, kept after they leave so results can still name them
    this.chosen = { track: null, rules: null };   // what this player chose last, and when (standBy)
    this.attempt = 0; this.leaving = false; this.joining = null; this.pendingRacer = null; this.askedRacer = null; this.startedN = null; this.standingsSeen = null;
    // development only (this machine): ?netauto=1 hands this device's kart to the autopilot, ?netlaps=1 shortens races (every device must use the same)
    this.auto = LOCAL && QS.get('netauto') === '1';
    this.laps = LOCAL ? +QS.get('netlaps') || 0 : 0;
    this.css = new Promise(resolve => {
      const link = h('link', { rel: 'stylesheet', href: new URL('../../styles/online.css', import.meta.url).href });
      link.addEventListener('load', resolve); link.addEventListener('error', resolve);
      setTimeout(resolve, CONNECT_MS);   // a stalled stylesheet must not hold the screen back for good
      document.head.appendChild(link);
    });
    for (const name of ['online', 'onlineName', 'onlineJoin', 'onlineNoRoom', 'onlineWatch', 'onlineWatching', 'onlineRoom', 'onlinePublic', 'onlineRacers', 'onlineRules', 'onlineScreens', 'onlineTrack', 'onlineResults', 'onlineBoard', 'onlinePause'])
      this.menus['s_' + name] = params => this['s_' + name](params || {});
    this.pill = null; this.banner = null; this.note = null;
    this.localDevices = new Map();
    this.menus.s_privateScreens = () => screenChoices(this);
    this.menus.s_privateStandings = () => this.cupFinish(this.room);
    this.near = new Nearby(this);   // friends' rooms on this network
    this.gone = new Map();     // members who dropped or left this room: id -> 'left', 'dropped', or the timer that will say so
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.inRace()) this.app.session.net.rest(); });
    // a computer going to sleep does not hide its page: without a word, everyone would see its karts stand still first
    P.on('pause', d => { if (d?.reason === 'suspend' && this.inRace()) this.app.session.net.rest(true); });
    P.on('resume', () => { if (this.inRace()) this.app.session.net.wake(); });
    // the name an app suggests can come late (its game service signs in): to the room, if it is still the player's name there
    onSuggestedName(() => { if (!this.room || this.room.unified || this.room.public || this.room.watching || this.app.save.nameTouched) return; this._sendName(); this.menus.screen?.onRoom?.(this.room); });
    // back from another app, such as the one the invitation was sent in: the wait for the server starts again
    const back = () => { if (!document.hidden && this.state === 'ready' && this.conn && !this.conn.ready && !this.updating) this._reconnecting(this.conn); };
    P.on('resume', back); document.addEventListener('visibilitychange', back);
    // Settings can change with an invitation still open. The page owns only the
    // current cards, so closed lobbies and their rooms are never held by a listener.
    onCodesChanged(() => {
      this.qrFor = null;
      for (const card of document.querySelectorAll('.ol-qr')) card.refreshCode?.();
    });
    this.qr = import('../../vendor/uqr/uqr.js').then(m => m.encode).catch(() => null);   // the room card's QR code
  }

  get hasCamera() { return hasCamera(); }

  /* ---------- connection ---------- */

  get you() { return this.conn?.you || this.me?.id || null; }
  mine(room = this.room) { return room?.members.find(m => m.id === this.you) || null; }
  colorOf(id, room = this.room) { const i = room ? (room.unified ? drivers(room) : room.members).findIndex(m => m.id === id) : -1; return COLORS[(i < 0 ? 0 : i) % COLORS.length]; }
  /** What a member is called here: a typed name in a friends' room, otherwise (and always in a public room) the handle. */
  nameOf(id, room = this.room) { const n = this.names.get(id); return !n ? handleName(null) : !P.communicationRestricted && !room?.public && n.name ? n.name : handleName(n.handle); }
  now() { return this.conn ? this.conn.now() : performance.now(); }

  // No counts yet (including on an older server) or three missing heartbeats: don't claim zero.
  setPresence(p) {
    clearTimeout(this.presenceTimer);
    this.presence = p;
    this.menus.screen?.onPresence?.();
    if (p) this.presenceTimer = setTimeout(() => this.setPresence(null), 15000);
  }

  /** From the main menu (or a ?room= link): the hub, connecting first. */
  async enter({ room: code = null, watch = null, go = null, party = null, back = false, how = null, askNearby = null, screen = null } = {}, started = performance.now()) {
    how ||= howIn(new URLSearchParams(location.search)) || 'link';
    this.hint = code && (screen || screenIn(new URLSearchParams(location.search)));
    this.pendingAsk = askNearby;
    if (askNearby) go = 'join';
    if ((code || party) && !keptAt) { const u = new URL(location.href); for (const k of ['room', 'a', 'screen']) u.searchParams.delete(k); history.replaceState(history.state, '', u); }
    await this.css;
    if (P.multiplayerRestricted) return;
    if (this.room?.watching) this.leaveRoom();   // a new invitation while watching a lobby
    this.notice = null;
    this.pendingWatch = watch;
    this.pendingJoin = code && !watch ? roomFromText(code) : null;
    this.joinedBy = code ? { how: go || back ? 'back' : how } : party ? { how } : null;   // how they came to the room, for the tally
    this.pendingGo = !code && ['find', 'create', 'join', 'watchMenu', 'onlineName', 'onlineBoard'].includes(go) ? go : null;   // what the website's link said, or what was asked for before an update
    this.back = back;          // back to a room after the game was started again: it may have closed meanwhile
    this.party = party;        // Apple's Games app began it: every friend who comes with it gets the same room
    this.orFind = !!code && go === 'find';   // back to a race with strangers: if it has gone meanwhile, any other will do
    if (!this.conn && this.state !== 'connecting') this.connect(started);
    this.show('online');
    if (this.conn?.ready) this._carryOn();
  }
  /** Once connected: into the room, or the race, that was asked for. True if there was one. */
  _carryOn() {
    const { pendingWatch: watch, pendingJoin: code, pendingGo: go } = this;
    this.pendingWatch = this.pendingJoin = this.pendingGo = null;
    if (watch) { this.watch(watch); return true; }
    if (code) {
      if (this.back || this.orFind) this.join(code); else this.preview(code, this.hint);
    } else if (go === 'find') this.find();
    else if (go === 'create') this.create();
    else if (go === 'join') {
      this.menus.reset('onlineJoin', { direct:true });
      this.menus.stack.push({name:'main', params:{}});
      if (this.pendingAsk) { this.near.ask(this.pendingAsk); this.pendingAsk=null; }
    }
    else if (go === 'watchMenu') this.menus.open('onlineWatch');
    else if (go === 'onlineName' || go === 'onlineBoard') this.menus.open(go);
    return !!(code || go);
  }

  openGroup(el, started) {
    if (this.openingGroup || this.waitingForGroup) return;
    this.waitingForGroup = el;
    if (this.state === 'connecting') return;
    if (!this.conn) return this.connect(started);
    this._startDeadline('socket', started);   // reuse a live or reconnecting socket
    if (this.conn.ready) this._createGroup();
  }
  // A paired controller owns its name. Changing it on the phone updates
  // just the assigned seat without overwriting the display's saved name.
  controllerRenamed(device) {
    for (const [key, input] of this.localDevices)
      if (input === device) this.renameSeat(key, localNickname(this, key));
  }
  renameSeat(key, name) {
    const r = this.room;
    if (!r?.unified || r.watching || !['lobby','results'].includes(r.phase)) return;
    // Keep an edit through a dropped socket, including a clear (empty string).
    // Only retry it for this same seat on a resumed roster.
    const member = r.members.find(m => key === 'p1' ? m.id === this.you : m.device === this.you && m.local === key);
    if (!member) return;
    (this.seatEdits ||= new Map()).set(key, { code:r.code, id:member.id, name });
    if (!this.conn?.ready) return;
    if (key === 'p1') this._sendName(name);
    else this.conn.send({ t:'local', key, name });
  }
  _createGroup() {
    const screen = this.waitingForGroup;
    this.waitingForGroup = null;
    if (!screen || screen !== this.menus.screen?.el || this.room) { clearTimeout(this.welcomeTimer); return; }
    const f = this.app.flow, [first, ...others] = f.racers;
    this.party = this.hint = null;
    this.connectStage = 'room';
    this.openingGroup = true; this.leaving = false; this.asked = 'create';
    this.localDevices = new Map(f.devices.map((d,i) => ['p' + (i+1),d]));
    this.conn.send({ t:'create', unified:true, nearby:false, rules:privateRules(f), kind:roomKind(),
      hold:this.app.editingPlayers ? this.app.lastConfig.trackId : undefined,
      name:localNickname(this, 'p1') || undefined, racer:first, displayOnly:!first });
    others.forEach((racer,i) => addLocalSeat(this, 'p' + (i+2), racer));
  }
  // Inspect the invitation in the background. Only the resulting room or watch appears.
  preview(code, hint = null) {
    if (this.previewing === code || this.pendingSeat) return;
    this.leaving = false;
    this.previewing = this.joining = code;
    this.hint = hint;
    this.conn.send({ t: 'preview', code });
  }
  _joinInvitation(room) {
    if (!room || this.previewing !== room.code) return;
    this.previewing = null;
    if (!room.unified) return this.join(room.code);
    this.leaving = false;
    this.asked = null;
    this.pendingSeat = directSeat(this, room, this.hint);
    if (this.pendingSeat?.queue) this.watch(room.code, this.pendingSeat);
    else if (this.pendingSeat) this.conn.send(this.pendingSeat);
    else this._watchInstead(room.code);
  }
  _watchInstead(code) {
    this.joining = this.pendingSeat = null;
    if (this.room?.watching && this.room.code === code) {
      this.menus.screen?.onError?.('No seat available. You’re still watching.');
    } else this.watch(code);
  }
  switchToWatch() { this.watch(this.room.code); }

  // One budget for the session, modules, and socket retries. Players also needs a room code to finish.
  _startDeadline(stage, started = performance.now()) {
    const attempt = this.attempt;
    this.connectAt = started;
    this.connectStage = stage;
    clearTimeout(this.welcomeTimer);
    const remaining = Math.max(1, Math.ceil(started + CONNECT_MS - performance.now()));
    this.welcomeTimer = setTimeout(() => this.unreachable(attempt, 'failed', this.connectStage + '_timeout'), remaining);
    return remaining;
  }

  async connect(started) {
    if (P.multiplayerRestricted) return;
    const attempt = ++this.attempt;
    this.state = 'connecting';
    const remaining = this._startDeadline('session', started);
    this.refreshHub();
    try {
      const me = await openSession(remaining);
      if (attempt !== this.attempt) return;
      this.me = me;
      rememberPublic(this.app.save, me.handle);
    } catch (e) {
      this.unreachable(attempt, 'failed', e?.name === 'TimeoutError' ? 'session_timeout' : 'session');
      return;
    }
    this.connectStage = 'modules';
    try {
      if (!this.NetRace) {
        const [c, n] = await Promise.all([import('../net/conn.js'), import('../net/netrace.js')]);
        if (attempt !== this.attempt) return;
        this.Conn = c.Conn; this.NetRace = n.NetRace;
      }
    } catch {
      // the server has just answered: these files are from a newer deploy than the page, and do not fit it
      if (attempt === this.attempt) this._old('files');
      return;
    }
    this.connectStage = 'socket';
    // A seat can outlive a name change or a new communication limit. Clear
    // the old nickname before the server tells other players we are back.
    const clearName = () => P.communicationRestricted || (this.app.save.nameTouched && !this.app.save.roomName);
    let conn;
    try {
      conn = this.conn = this.Conn.open({ build: '', race: raceVersion(), move: canMove(), clearName, racing: () => this.raceVisible(),
        to: this.pendingJoin || (this.pendingGo === 'find' ? 'find' : undefined), ...socket() });
    } catch {
      this.unreachable(attempt, 'failed', 'socket');
      return;
    }
    conn.on('welcome', () => this._welcome(conn));
    conn.on('presence', m => { if (conn === this.conn && !this.bye) this.setPresence(m); });
    conn.on('room', m => {
      if (conn !== this.conn) return;
      this.route(m.room);
      if (m.waitingForUpdate) this.app.menuNotice('Another player is updating. Try again shortly.');
    });
    conn.on('solo', m => {
      // The server checked the roster under the room lock. A disconnected seat
      // may have become reclaimable just after our last snapshot.
      if (conn !== this.conn || this.room?.code !== m.code || !this.room.unified || this.room.watching || this.solo) return;
      this.solo = true;
      this.startSolo(m.trackId);
    });
    conn.on('preview', m => { if (conn===this.conn) this._joinInvitation(m.room); });
    conn.on('nearHost', m => { if (conn===this.conn) this.near.host(m); });
    conn.on('knock', m => { if (conn===this.conn) this.near.knock(m); });
    conn.on('highlight', m => { if (conn===this.conn) this.menus.screen?.highlight?.(m.id); });
    conn.on('near', m => { if (conn === this.conn) this.near.heard(m.rooms); });
    conn.on('err', m => { if (conn === this.conn) this._err(m.code); });
    // the server is restarting for an update (docs/online-protocol.md, "Server updates"): say so calmly and keep the
    // screen; the room's countdowns stop showing (this.bye), since nothing moves on until the server is back
    conn.on('bye', () => { if (conn === this.conn) { this.bye = true; this.setPresence(null); this.setPill(UPDATING, true); } });
    // silent in a race without having closed (Conn.alive)
    conn.on('lost', () => { if (conn === this.conn && !this.bye && !this.updating) { this.setPresence(null); this.setPill('Reconnecting…'); } });
    conn.on('found', () => { if (conn === this.conn && !this.bye && !this.updating) this.setPill(null); });
    // Hello restores a seat, if any, before the server answers a ping. Retry
    // interrupted admissions only after that snapshot and queued commands.
    let interrupted;
    conn.on('pong', () => {
      if (!interrupted || conn !== this.conn) return;
      const request = interrupted;
      interrupted = null;
      if (this.room || this.updating || this.leaving) return;
      if (request.create && this.openingGroup) {
        this.waitingForGroup = request.create;
        this._createGroup();
      } else if (request.seat && request.seat === this.pendingSeat) conn.send(request.seat);
      else if (request.preview && request.preview === this.previewing) conn.send({ t:'preview', code:request.preview });
      else if (request.watch && this.asked === 'watch' && this.watchCode === request.watch) this.watch(request.watch);
    });
    conn.on('close', () => {
      if (conn !== this.conn || this.updating) return;
      if (!this.room) interrupted = {
        create: this.openingGroup && this.menus.screen?.el, seat: this.pendingSeat,
        preview: this.previewing, watch: this.asked === 'watch' && this.watchCode,
      };
      this.near.disconnected();
      this.setPresence(null);
      this._reconnecting(conn);
      if (!this.bye) return;
      this.byeClosed = true;
      // cut off mid-race: the race is over; lobbies, track picks, and results wait for the server to come back
      if (this.room?.phase === 'race' && this.inRace()) this.roomClosed(UPDATED);
    });
    conn.on('replaced', () => { if (conn === this.conn) this.unreachable(this.attempt, 'elsewhere'); });
    conn.on('old', m => { if (conn === this.conn) this._old(m.race || 'protocol', /^\/v\/[0-9a-f]+\/$/.test(m.at) ? m.at : null); });
    conn.on('watchMove', m => {
      if (conn !== this.conn || this.asked !== 'watch' || this.room || this.updating || this.followCode == null || (this.followCode && this.followCode !== m.code)) return;
      if (!ROOM_RE.test(m.code) || !/^[0-9a-f]{14}$/.test(m.race)) { this._err('version'); return; }
      // A race invitation temporarily watches, but across a version change
      // it must still follow the invite (including its shared-screen hint).
      if (this.pendingSeat?.queue) {
        this.asked = null;
        this.joining = m.code;
        this._old(m.race, '/v/' + m.race + '/');
      } else this._old(m.race, '/v/' + m.race + '/', m.code);
    });
  }

  /** Conn reconnects on its own; a connection still gone after LOST_MS is given up on, out loud. Time that nobody was
      looking, or that the device had the page stopped (then the timer comes late), does not count. */
  _reconnecting(conn) {
    this.setPill(this.bye ? UPDATING : 'Reconnecting…', !!this.bye);
    const due = Date.now() + LOST_MS;
    clearTimeout(this.goneTimer); this.goneTimer = setTimeout(() => {
      if (conn !== this.conn || conn.ready) return;
      if (document.hidden || Date.now() - due > 1000) this._reconnecting(conn); else this.unreachable();
    }, LOST_MS);
  }

  /** The way in failed, or the connection has been gone too long: close it and show the hub's can't-reach screen
      (Try again, Back), from wherever online the player is. The same when this player has come in somewhere else ('elsewhere'). A stale attempt (the player left, or tried again) is ignored. */
  unreachable(attempt = this.attempt, state = 'failed', why = state) {
    if (attempt !== this.attempt) return;
    if (this.solo) return this.exit();
    if (state === 'failed' && this.alone() && this.menus.screen?.spec.name === 'onlineTrack') {
      this.exit();
      return this.startSolo();
    }
    const ms = this.state === 'connecting' || this.waitingForGroup || this.openingGroup ? Math.round(performance.now() - this.connectAt) : undefined;
    track('online_connect', { ok: false, was: this.state, why, ms, in_room: !!this.room, racing: this.inRace() });
    this.attempt++; clearTimeout(this.welcomeTimer); clearTimeout(this.goneTimer);
    const racing = this.inRace(), onScreen = /^online/.test(this.menus.screen?.spec.name || '');
    const localSetup = !racing && (this.waitingForGroup || this.openingGroup || this.room?.unified && !this.room.watching);
    const current = this.menus.screen;
    if (localSetup && this.room?.unified && !this.room.watching) {
      // Local play indexes presets by driver order. A network seat can have
      // gaps when someone leaves or the first controller becomes a display.
      const f = this.app.flow;
      const seats = drivers(this.room).filter(m => localSeat(this, m));
      f.privateSeats = seats.map(m => m.local ? Number(m.local.slice(1)) - 1 : 0);
      f.handles = seats
        .map(m => m.handle ?? f.handles?.[m.local ? Number(m.local.slice(1)) - 1 : 0]);
    }
    if (this.room || localSetup || this.pendingSeat || this.previewing) this.leaveRoom();
    this.bye = this.byeClosed = false;
    this.conn?.close(); this.conn = null; this.state = state; this.setPresence(null);
    this.setPill(null); this.setBanner(null);
    if (racing) this.toScene(() => this.show('online'));
    else if (localSetup && !onScreen && current) {
      // The failure belongs to the invitation. Later local edits and
      // Screen Time changes must still behave as they do offline.
      this.state = 'idle';
      const f = this.app.flow;
      if (!f.players) {
        f.players = 1; f.devices = ['any']; f.racers = [this.app.save.data.last.racer[0]];
      }
      if (f.players < 2) f.cpus = true;
      // Drop any editors tied to network IDs. Leave local racers and controls intact.
      if (current.spec.name === 'privateRoom') {
        current.onRoom?.();
        current.onError?.(state === 'store' ? 'No room code. Our game versions are on different laps.' :
          state === 'elsewhere' ? 'You’re playing on another device.' : NO_CODE);
      } else if (['racers', 'setup', 'tracks', 'results'].includes(current.spec.name) && !current.spec.params?.onChoose) {
        this.menus.open(current.spec.name, current.spec.params, { replace:true });
      } else {
        this.menus.reset('main');
      }
    }
    else if ((onScreen || current?.spec.name.startsWith('private')) && current?.spec.name !== 'online') this.show('online');
    else this.refreshHub();
  }

  _welcome(conn) {
    if (conn !== this.conn) return;
    if (!this.waitingForGroup && !this.openingGroup) clearTimeout(this.welcomeTimer);
    clearTimeout(this.goneTimer);
    this.setPill(null);
    lastMove.arrived(conn.opts.race);
    try { if (sessionStorage.getItem(CLOSED_BY_UPDATE)) { sessionStorage.removeItem(CLOSED_BY_UPDATE); this.notice = UPDATED; } } catch { /* no storage */ }
    const first = this.state !== 'ready', updated = this.byeClosed;
    if (first) track('online_connect', { ok: true, ms: Math.round(performance.now() - (this.connectAt || performance.now())) });
    this.state = 'ready'; this.bye = this.byeClosed = false;
    this.resumingSeats = !!this.room?.unified && !this.room.watching;
    this.near.connected();
    if (first) this.refreshHub();
    // back after an update: the new server has no rooms, so ours has gone
    if (updated && this.room) this.roomClosed(UPDATED);
    else if (updated && this.menus.screen?.spec.name === 'online') this.refreshHub();
    if (this.waitingForGroup) { this._createGroup(); return; }
    if (this._carryOn()) return;
    if (this.room?.watching) {
      if (this.room.queued && this.queuedSeat) conn.send(this.queuedSeat);
      else this.watch(this.room.code);
      return;
    }
    // back after a drop: the server sends our room straight away if we still have a seat
    if (!first && this.room && !this.leaving) {
      clearTimeout(this.lostTimer);
      this.lostTimer = setTimeout(() => { if (this.room && this.conn === conn && conn.ready) this._rejoin(); }, 2500);
    }
  }
  /** Back, and our seat has gone. A friends' room may still be open: ask for it by its code, once, with the racer we had
      (and, in route, our name). The answer is the room, or the error that says it has closed. */
  _rejoin() {
    const { code, public: strangers } = this.room, racer = this.mine()?.racer;
    if (this.solo) return this.exit(); // the reservation expired while we were offline
    if (strangers) { this.roomClosed(); return; }
    this.nameSentFor = null;
    if (this.room.unified) { this.preview(code); return; }
    this.join(code);
    if (racer) this.conn.send({ t: 'racer', id: racer });
  }

  // Controller links, four-letter codes, and a scan from either menu
  // must all protect a game already using this device.
  _openController(code, say) {
    if (this.app.input.phones?.ids().length) return say('Disconnect your phone controllers first.');
    if (this.room || this.app.session?.net) return say('Leave the race first.');
    if (!P.native) return location.replace('/pad/#' + code);
    if (!this.app.openPad(code)) return say('Leave the race first.');
    return true;
  }

  _err(code) {
    if (this.solo) {
      this.sharingRace = false;
      if (this.app.editingPlayers && (code === 'full' || code === 'bad')) {
        this.pruneDevices();
        this.menus.screen?.onRoom?.(this.room);
        this.app.menuNotice(code === 'full' ? 'All karts are taken.' : 'Check the lineup and try again.');
      }
      if (code === 'lineup') this.app.menuNotice('Check the lineup and try again.');
      if (code === 'no_room' || code === 'version') this.exit();
      return;
    }
    const s = this.menus.screen;
    if (this.openingGroup && !this.room) {
      clearTimeout(this.welcomeTimer);
      this.openingGroup = false;
      this.localDevices.clear();
      s?.onError?.(NO_CODE);
      return;
    }
    if (code==='controller' && this.joining) {
      const c = this.joining;
      this.joining = this.previewing = this.joinedBy = null;
      this._openController(c, message => {
        if (s?.onError) s.onError(message);
        else { this.notice = message; this.refreshHub(); }
      });
      return;
    }
    const seat = this.pendingSeat;
    if (seat) {
      if (code === 'racing' && seat.t === 'join') {
        this.watch(seat.code, { ...seat, t:'watch', queue:true });
        return;
      }
      // A display can fill or disappear after the lookup. Retry only once, on this device.
      if (code === 'screen' && seat.screen !== 'own') {
        this.pendingSeat = { ...seat, screen: 'own' };
        this.conn.send(this.pendingSeat);
        return;
      }
      this.pendingSeat = null;
      if (['screen', 'racing', 'full', 'bad'].includes(code)) return this._watchInstead(seat.code);
    }
    if (this.previewing && JOIN_ERRORS[code]) this.previewing = null;
    if (this.room?.unified && ['screen','bad','full'].includes(code)) {
      this.pruneDevices();
      this.rememberDevices();
      s?.onError?.(code==='screen'?'That screen is unavailable.':code==='full'?'All eight karts are taken.':'That choice is no longer available.');
      return;
    }
    if (this.room?.watching && (code === 'version' || code === 'no_room')) { this.roomClosed(code === 'version' ? JOIN_ERRORS.version : CLOSED); return; }
    if (this.room?.watching && this.joining && (code === 'full' || code === 'bad')) {
      this.joining = null;
      s?.onError?.(code === 'full' ? 'All seats are taken.' : 'The race has already started.');
      return;
    }
    if (this.asked === 'watch') {
      this.asked = this.joining = this.joinedBy = null;
      const why = code === 'no_race' ? 'No public races live' : JOIN_ERRORS[code] || 'Can’t watch this race right now.';
      if (s?.onError) s.onError(why);
      else if (!this.room) { this.notice = why; this.show('online'); }
      else if (this.room.watching) this.roomClosed(why);
      return;
    }
    if (code === 'screen') { s?.screenError?.(); return; }
    if (code === 'bad') {   // refused: it stands no longer, and a track that was is not marked
      const t = this.chosen.track, me = this.mine(); this.chosen = { track: null, rules: null };
      if (t && me?.track === t.id && t.code === this.room.code && performance.now() - t.at < STANDS_MS) { me.track = t.was; if (s?.spec.name === 'onlineTrack') s.onRoom(this.room); }
    }
    if (this.joining && this.back && ['no_room', 'full'].includes(code)) { this.back = false; this.roomClosed(); return; }
    if (this.room && this.joining === this.room.code && JOIN_ERRORS[code]) { this.roomClosed(code === 'no_room' ? CLOSED : JOIN_ERRORS[code]); return; }   // (_rejoin)
    if (this.joining && this.orFind && JOIN_ERRORS[code]) { this.orFind = false; this.find(); return; }
    if (this.joining && JOIN_ERRORS[code]) {
      const c = this.joining; this.joining = this.joinedBy = null;
      if (s?.spec.name === 'onlineJoin' && (code !== 'full' || this.room)) s.onError(JOIN_ERRORS[code]); else this.noRoom(code, c);
    } else if (code === 'full' && this.party && !this.room) this.noRoom(code, null);   // the party's room
    else if (code === 'no_room' && this.room) this.roomClosed();
    else if (code === 'full' && !this.room) { this.notice = 'Every room is taken right now. Try again soon.'; if (s?.spec.name === 'online') this.refreshHub(); }
  }

  /** A room that cannot be joined: what is wrong, and the ways on. Over our own room, if we are in one. */
  noRoom(why, code) { if (this.room) this.menus.open('onlineNoRoom', { why, code }); else this.show('onlineNoRoom', { why, code }); }
  s_onlineNoRoom({ why, code }) {
    const M = this.menus, own = !!this.room;
    const retry = () => {
      if (!code) this.create();   // Keep a Games party together.
      else if (own || this.back || this.orFind) this.join(code);
      else this.preview(code, this.hint);
    };
    const open = () => { this.party = null; this.leaveRoom(); startFriends(M); };
    const el = h('div', {}, M.header(own ? 'Race with Friends' : 'Online'), h('div', { class: 'ol-hub' }, h('div', { class: 'ol-state' }, h('h2', {}, NO_ROOM[why] || NO_ROOM.no_room),
      why === 'version' && h('p', { class: 'ol-line' }, 'Get the latest version on both devices, then try again.'),
      h('div', { class: 'foot' }, why === 'full' && !own && code ? M.btn('Watch instead', () => this.watch(code), { def: true, cls: 'go' }) : why !== 'no_room' && M.btn('Try again', retry, { def: true, cls: 'go' }),
        !own && M.btn('Open your own room', open, { def: why === 'no_room', cls: why === 'no_room' ? 'go' : '' }),
        M.btn('Back', () => M.back(), { back: true, def: own && why === 'no_room' })))));
    return { el, onBack: () => this.cancelWatch() };
  }

  /** The server says that another race version is needed here, `race` (docs/online-protocol.md, "One version per race"):
      the one the site serves now, or one kept for a store player, in the folder `at`. Get it and carry on to what was
      asked for: an app fetches the files that changed, a web page reloads. In a room this happens between races, and the
      seat waits, and the move is called off if it has no point any more (_stay). Told again about the version this page
      was loaded to get, it stops and says so, so it can never go round in circles. */
  async _old(race, at = null, watch = null) {
    if (this.solo) return this.exit();
    if (this.app.editingPlayers) return this.unreachable(this.attempt, 'store');
    if (this.updating) {
      if (!this.move || this.move.race === race) return;
      this._stay();   // another version than a moment ago: straight to that one
    }
    if (at && !this.room && this.leaving && this.conn?.ready) { this.conn.stay(); return; }   // meant for the room we have just left
    const again = lastMove.is(race), here = ['files', 'mixed'].includes(race);   // here: the same version, with its files put right
    track('online_update', { race, again, kept: !!at || undefined, in_room: !!this.room, phase: this.room?.phase });
    if (this.waitingForGroup || this.openingGroup) {
      // Players owns a pending code request and cancels it on close. Stay
      // there on a fixed build. Otherwise hand it to the updater *before*
      // mounting Online, so closing Players cannot cancel the update too.
      if (canMove() === 'none') return this.unreachable(this.attempt, 'store');
      this.waitingForGroup = this.openingGroup = null;
      this.pendingGo = 'create';
    }
    clearTimeout(this.welcomeTimer); clearTimeout(this.goneTimer); clearTimeout(this.lostTimer);
    const attempt = ++this.attempt, gone = () => attempt !== this.attempt, seated = !!this.room && !this.inRace(), reading = this.room?.phase === 'results' ? RESULTS_MS : 0;
    const end = state => {
      if (gone()) return;
      this.updating = false; this.move = null; this.setPill(null);
      // A deploy between welcome and find/create/join can reject the request itself.
      // Preserve it for Try again just as we do when hello is rejected.
      if (state === 'store' && !this.room) {
        if (this.joining) this.pendingJoin = this.joining;
        else if (this.asked === 'find' || this.asked === 'create') this.pendingGo = this.asked;
      }
      this.leaveRoom(); this.conn?.close(); this.conn = null; this.state = state; this.progress = null; this.setPresence(null);
      if (this.inRace()) this.toScene(() => this.show('online')); else this.show('online');
    };
    // a kept version that cannot be had: no reason to miss a race with strangers, so on to one without it. A friend's
    // room is on that version, so there the screen says so, and Try again goes for the same room
    const strangers = this.room ? this.room.public : this.orFind || (this.asked || this.pendingGo) === 'find';
    const keptFailed = () => {
      if (gone()) return;
      if (watch) { end('stuck'); this.pendingWatch = watch; return; }
      if (!strangers) { const code = this.room?.code || this.joining || this.pendingJoin; end('stuck'); this.pendingJoin = code; return; }
      stayHere.set(); lastMove.set(null);
      if (keptAt) { location.replace('/' + goQuery({ go: 'find' })); return; }
      end('connecting'); this.pendingGo = 'find'; this.orFind = false; this.connect();
    };
    if (again) { lastMove.set(null); if (at) keptFailed(); else end('stuck'); return; }
    this.updating = true;
    const move = { race, at, stop: new AbortController() };
    this.move = this.room && !here && this.conn?.ready ? move : null;
    if (this.room) this.setPill('Updating the game…', true);
    const hub = () => {   // how far it is
      this.state = 'updating'; this.progress = null; this.setPill(null); this.setPresence(null);
      // (called off while the wipe closes: the room that we are still in)
      if (this.inRace()) this.toScene(() => { if (this.room && !this.updating) this.route(this.room); else this.show('online'); }); else if (this.menus.screen?.spec.name === 'online') this.refreshHub(); else this.show('online');
    };
    const wait = new Promise(r => setTimeout(r, reading));
    // on the way in, and whenever it is a kept version, which can take a while: not over results that are being read
    if (at ? !reading : !seated && !reading) hub(); else if (at) wait.then(() => { if (!gone()) hub(); });
    // where to carry on, asked just before moving: the player may have left the room meanwhile, and a room from before
    // the server restarted has gone
    const arrive = () => {
      const closed = this.byeClosed && !!this.room, room = closed || this.room?.watching ? null : this.room?.code || this.joining || this.pendingJoin;
      const go = this.asked || this.pendingGo || (room && strangers ? 'find' : null);
      this.move = null;   // from here on the page goes
      lastMove.set(at ? 'kept:' + race : race);
      try { if ((closed || this.notice === UPDATED) && !go && !room) sessionStorage.setItem(CLOSED_BY_UPDATE, '1'); } catch { /* no storage */ }
      return watch ? { watch } : { go, room, screen: this.room ? null : this.hint, party: this.party };
    };
    if (P.mode === 'bundled') {
      let drawn = 0;
      const got = await P.update.get((done, total) => {
        if (gone() || (performance.now() - drawn < 100 && done < total)) return;
        drawn = performance.now(); this.progress = { done, total }; this.refreshHub();
      }, at && { race, at });
      await wait;
      if (gone()) return;
      if (got === 'ready') { P.update.use(`${siteOrigin()}/${goQuery(arrive())}`); setTimeout(() => end('stuck'), 15000); return; }
      // this is what the site serves already: the server has not caught up with a deploy that is landing now
      if (got === 'current') { await new Promise(r => setTimeout(r, 2500)); if (gone()) return; const { go, room } = arrive(); this.updating = false; this.setPill(null); this.conn?.close(); this.conn = null; this.leaveRoom(); this.pendingJoin = room; this.pendingGo = room ? null : go; this.show('online'); this.connect(); return; }
      if (at) keptFailed(); else end(got === 'store' ? 'store' : 'stuck');
      return;
    }
    if (at) {
      try {
        const [, supported] = await Promise.all([wait, fetchKept(at, race, (done, total) => { if (!gone()) { this.progress = { done, total, files: true }; this.refreshHub(); } }, move.stop.signal, !!watch)]);
        if (!supported && !gone()) { this.updating = false; this.state = 'ready'; this._err('version'); return; }
      }
      catch { keptFailed(); return; }
    } else await Promise.all([wait, !here && keptAt ? null : freshFiles()]);   // (from a kept version, none of the site's own files are loaded)
    if (gone()) return;
    const to = arrive();
    location.replace((at || (here ? location.pathname : homeAt())) + goQuery(to));
  }

  /** A move out of a room that has no point any more is called off, and the game stays as it is: the room runs on this
      page's version again (the store player has gone), or the player has left the room that a kept version was for. */
  _stay() {
    const { conn, move } = this;
    this.attempt++; this.updating = false; this.move = this.progress = null; move.stop.abort();
    if (this.state === 'updating') this.state = 'ready';
    this.askedRacer = null;   // the racer may have been given up for the other version
    conn.stay();
    if (conn.ready) this.setPill(this.bye ? UPDATING : null, true); else this._reconnecting(conn);
  }

  /** The small pill at the top of the screen ("Reconnecting…"); null hides it. A calm one is news, not trouble. */
  setPill(text, calm = false) {
    if (!text || this.solo) { this.pill?.remove(); this.pill = null; return; }
    if (!this.pill) { this.pill = h('div', { class: 'ol-pill', role: 'status' }); this.placePill(this.pillHead); }
    this.pill.classList.toggle('calm', calm);
    this.pill.textContent = text;
  }
  // Reuse the room's subtitle so a connection notice never covers the title or buttons.
  placePill(head) {
    this.pillHead = head;
    if (!this.pill) return;
    if (head) head.querySelector('p').after(this.pill);
    else this.app.ui.prepend(this.pill);
  }
  setBanner(text) {
    if (!text) { this.banner?.remove(); this.banner = null; return; }
    if (!this.banner) { this.banner = h('div', { class: 'ol-banner', role: 'status' }); this.app.ui.appendChild(this.banner); }
    this.banner.textContent = text;
  }

  /** One short line about someone else in the room ("Andy left"): in a race among the race's own messages; on the
      track pick and the results in the place those screens keep for it (noteAt); while watching, below the banner.
      The lobby and the racer picker show who is there themselves. */
  tell(id, what) {
    const words = () => {
      if (!id) return [translate(what)];
      const [start, end] = translate(what).split('{name}');
      return [start, h('b', { translate: 'no' }, this.nameOf(id)), end];
    };
    const s = this.app.session, M = this.menus, key = id || 'waiting';
    if ((this.inRace() || this.solo) && s && !s.reported && s.huds.length && s.phase !== 'intro' && !M.visible) {
      for (const hud of s.huds) {
        for (const old of [...hud.$.feed.children]) if (old.dataset.who === key) old.remove();   // "is back" takes the place of "is reconnecting"
        const row = hud.feed('', NOTE_MS); row.dataset.who = key; row.append(...words());
      }
      return;
    }
    if (this.app.editingPlayers || (!this.solo && this.room?.phase === 'lobby') || this.asking || this.updating) return;
    this.clearNote();
    this.note = h('div', { class: 'ol-note', role: 'status' }, words());
    this.placeNote(M.screen?.noteAt || this.app.ui);
  }
  clearNote() { clearTimeout(this.noteTimer); this.note?.remove(); this.note = null; }
  /** Put the line up, or carry it over to the screen that has just opened: someone leaving can be what moves the room on. */
  placeNote(at) { if (!this.note) return; at.appendChild(this.note); clearTimeout(this.noteTimer); this.noteTimer = setTimeout(() => this.clearNote(), NOTE_MS); }
  /** Every room message: who dropped, came back, or left since the last one. */
  others(prev, room) {
    const gone = this.gone, here = new Map(room.members.map(m => [m.id, m]));
    if (prev?.code !== room.code) { this.forgetOthers(); for (const m of room.members) if (!m.connected) gone.set(m.id, 'dropped'); return; }
    if (this.solo) {
      for (const m of room.members) {
        if (!localSeat(this, m) && !prev.members.some(p => p.id === m.id))
          this.tell(m.id, m.displayOnly ? '{name} joined the room' : '{name} is ready to race');
      }
    }
    if (room.queuedCount > (prev.queuedCount || 0) && (this.solo || this.inRace()) && !room.watching) {
      const n = room.queuedCount;
      this.tell(null, n === 1 ? 'A friend is waiting to race' : translate('{count} friends are waiting to race', { count: n }));
    }
    for (const { id } of prev.members) if (id !== this.you && !here.has(id)) { clearTimeout(gone.get(id)); gone.set(id, 'left'); this.tell(id, '{name} left'); }
    for (const { id, connected } of room.members) {
      if (id === this.you) continue;
      const was = gone.get(id);
      if (!connected) { if (was == null || was === 'left') gone.set(id, setTimeout(() => { gone.set(id, 'dropped'); this.tell(id, '{name} is reconnecting'); }, BLINK_MS)); }
      else if (was != null) { gone.delete(id); clearTimeout(was); if (was === 'left' || was === 'dropped') this.tell(id, '{name} is back'); }
    }
  }
  forgetOthers() { for (const t of this.gone.values()) clearTimeout(t); this.gone.clear(); this.clearNote(); }

  /** Back to the main menu: leave any room and close the connection. From a kept version that is the main menu of the
      game as it is now. */
  exit() {
    if (keptAt || P.update.kept) lastMove.set('menu');   // (the same visit goes on, for the tally)
    if (keptAt) setTimeout(() => location.replace('/' + goQuery({ go: 'menu' })));
    this.leaveRoom();
    this.pendingWatch = this.pendingJoin = this.pendingGo = null;
    this.attempt++; this.move = null; clearTimeout(this.welcomeTimer); clearTimeout(this.lostTimer); clearTimeout(this.goneTimer); this.bye = this.byeClosed = this.updating = false;
    this.conn?.close(); this.conn = null; this.state = 'idle'; this.setPresence(null);
    this.setPill(null); this.setBanner(null);
    if (P.update.kept) P.update.use(`${siteOrigin()}/${goQuery({ go: 'menu' })}`);
  }

  /* ---------- rooms ---------- */

  watch(code, ticket = null) {
    this.watchCode = code;
    this.pendingSeat = ticket;
    this.queuedSeat = null;
    this.previewing = null;
    this.leaving = false; this.joining = null; this.asked = 'watch';
    // A kept page gets one attempt at the exact room. It cannot start another move.
    this.followCode = P.mode === 'web' && !this.room && !keptAt ? code || '' : null;
    this.conn?.send({ ...ticket, t: 'watch', code, follow: this.followCode != null || undefined });
  }
  create() { this.leaving = false; this.joining = null; this.asked = 'create'; this.conn?.send({ t: 'create', nearby: this.near.shows, name: roomNameOf(this.app.save) || undefined, party: this.party || undefined }); }
  find() { this.leaving = false; this.joining = null; this.asked = 'find'; this.conn?.send({ t: 'find', stay: stayHere.get() || undefined }); }
  join(code) { this.leaving = false; this.joining = code; this.asked = null; this.conn?.send({ t: 'join', code, name: roomNameOf(this.app.save) || undefined }); }
  /** The name my friends see: sent along with create and join, and again when it is not what the room shows. */
  _sendName(name = roomNameOf(this.app.save)) { this.conn?.send({ t: 'name', name }); }
  leaveRoom() {
    this.sharingRace = false;
    if (this.solo) {
      this.solo = false;
      this.menus.screen?.onWaiting?.();
    }
    if (this.room?.unified && !this.room.watching) forgetRoom();
    if (this.room && this.updating && this.move?.at) this._stay();
    if ((this.room || this.openingGroup) && this.conn) this.conn.send({ t: 'leave' });
    if (this.waitingForGroup || this.openingGroup) clearTimeout(this.welcomeTimer);
    this.localDevices.clear(); this.seatEdits?.clear(); this.resumingSeats = false;
    this.previewing=this.pendingSeat=this.queuedSeat=this.openingGroup=this.waitingForGroup=this.pendingTrack=this.pendingAsk=this.editGroup=null;
    this.app.audio?.hush?.(false);
    this.room = null; this.leaving = true; this.asked = null; this.joining = null; this.nameSentFor = null; this.pendingRacer = null; this.askedRacer = null; this.startedN = null; this.standingsSeen = null;
    this.asking = false; this.chosen = { track: null, rules: null }; this.forgetOthers();
    this.near.tell();
    tellRoom(this, null);   // inside an app
    clearTimeout(this.lostTimer); keepAddress(null);
  }
  /** The room went away under us: back to the hub with one line saying so. */
  roomClosed(notice = CLOSED) {
    if (this.solo) return this.exit();
    this.leaveRoom(); this.notice = notice;
    if (this.inRace()) this.toScene(() => this.show('online')); else this.show('online');
  }

  /** An online race is on screen (racing, or finished with its results over it). */
  inRace() { const s = this.app.session; return !!(s?.net && !this.app.attract); }

  /** A broken socket interrupts play here. A hidden page, results, and a planned update can wait. */
  raceVisible() { return !document.hidden && !this.bye && !this.updating && this.room?.phase === 'race' && this.inRace(); }

  /** Shows an online screen with the hub (and the main menu) behind it, so Back walks out the way the player came in. */
  show(name, params = {}) {
    const M = this.menus;
    M.reset(name, params);
    M.stack.push({ name: 'main', params: {} });
    if (name !== 'online' && !this.room?.unified) M.stack.push({ name: 'online', params: {} });
  }
  refreshHub() { const s = this.menus.screen; if (s?.spec.name === 'online') s.refresh(); }

  /** Leave the race scene for the menus' attract race, under the checker wipe. */
  toScene(fn) {
    const A = this.app;
    this.clearRace(); A._wake(false); A._lockLandscape(false);
    A.menus.close();
    A.transition(() => { const up = this.steersElsewhere() ? A.stillScene() : A._attract(); fn(); A.audio?.music?.('menu'); return up; });
  }

  /** Every room message: follow the room to the screen for its phase. */
  route(room) {
    if (this.leaving || !room) return;   // a room sent before the server saw us leave
    if (this.openingGroup) clearTimeout(this.welcomeTimer);
    if (this.solo && this.sharingRace && room.code === this.room.code && room.phase === 'race') {
      // Only release the paused scene after the server accepts the entire grid.
      this.sharingRace = this.solo = false;
      this.app.savePlayers();
      this.app.nextPlayers = this.app.gp = null;
      if (this.app.session?.paused) this.app.session.tally?.end('restart');
      delete this.app.flow.quick;
      this.clearNote();
    }
    if (this.solo && (room.code !== this.room.code || room.solo?.owner !== this.you)) return this.exit();
    if (!room.queued) this.queuedSeat = null;
    if (this.pendingSeat?.code === room.code) {
      if (room.queued) this.queuedSeat = this.pendingSeat;
      this.pendingSeat = null;
    }
    this.standBy(room);
    const prev = this.room, created = this.asked === 'create' && !this.party; this.room = room; this.asked = null; this.orFind = this.back = false;
    this.sound();
    if (prev?.code !== room.code || !!prev.watching !== !!room.watching) keepAddress(room.watching ? null : room.code, room.watching ? room.code : null);
    if (prev?.code !== room.code) track('room_enter', { room: room.code, host: room.host === this.you, public: !!room.public, by: room.watching ? 'watch' : this.joining ? 'join' : room.public ? 'find' : 'create', ...((this.joining || this.party) && this.joinedBy), members: room.members.length, phase: room.phase, mode: room.rules?.mode });
    this.joining = this.joinedBy = null;
    clearTimeout(this.lostTimer);
    for (const m of room.members) {
      if (!room.unified && !m.name && this.gone.get(m.id) === 'left') continue;   // just back in: the name they typed follows in a moment
      this.names.set(m.id, { handle: m.handle, name: room.public ? null : m.name || null });
    }
    this.app.services?.refreshState();   // names must already match this snapshot
    tellRoom(this, room.watching ? null : room, roomUrl(room.code));   // inside an app
    this.near.tell();
    this.others(prev, room);
    // A local race owns its inputs, save, menus, and clock. A guest joining the
    // waiting room must not replace any of them, even across a reconnect.
    if (this.openingGroup && this.app.editingPlayers) {
      this.openingGroup = false;
      if (room.solo?.owner !== this.you || !room.solo.canShare) {
        this.exit();
        this.menus.screen?.onError?.('No room code available. You can still race here.');
        return;
      }
      this.solo = true;
    }
    if (this.solo) {
      if (this.resumingSeats) {
        this.pruneDevices();
        this.sharingRace = this.resumingSeats = false;
      }
      if (this.app.gp && !room.solo.scores && !prev?.solo) this.publishGrid();
      if (this.app.editingPlayers) {
        this.editLocalRace();
        this.menus.screen?.onRoom?.(room);
      }
      this.soloStatus();
      this.menus.screen?.onWaiting?.();
      return;
    }
    // The old page went away mid-race. Its local simulation cannot resume over
    // the socket, so release the wait and let everyone use the same lobby.
    if (room.solo && room.solo.owner === this.you) {
      this.conn.send({ t:'soloDone' });
      return;
    }
    // a cup still under way: any earlier cup's "Done" no longer applies, so the same cup run again shows its own standings (#394)
    const cs = room.cupState;
    if (cs && Array.isArray(cs.tracks) && !cs.ended && cs.index < cs.tracks.length - 1) this.standingsSeen = null;
    const me = this.mine(room);
    // a friends' room: the name this player typed last time goes with them, once per room
    if (me && !room.public && this.nameSentFor !== room.code) {
      this.nameSentFor = room.code;
      const n = room.unified ? localNickname(this, 'p1') : roomNameOf(this.app.save);
      // Also works with a server that predates clearName.
      if ((room.unified || n || P.communicationRestricted || this.app.save.nameTouched) && (me.name || '') !== n) this._sendName(n);
    }
    if (me && this.me) { this.me.handle = me.handle; rememberPublic(this.app.save, me.handle); if (me.valuation != null) this.me.rating.valuation = me.valuation; }
    if (this.updating && this.move && me?.connected) this._stay();   // (told to move, we show as not connected)
    if (this.updating && this.state === 'updating') return;   // the hub shows how far the update is; the room is there again after it
    const M = this.menus, s = M.screen, name = s?.spec.name;
    const localRoom = room.unified && !room.watching;
    const first = prev?.code !== room.code || !!prev.watching;
    const opening = this.openingGroup;
    // A rejoining driver may land on the podium first. Restore the seats before
    // returning there, since Done routes the same room again.
    if (localRoom) {
      syncLocal(this, room, first);
      // Don't drop pending local joins that follow a create message. A restored
      // roster, on the other hand, can be smaller after a seat expired.
      if (!opening && (first || this.resumingSeats)) this.pruneDevices();
      if (this.seatEdits?.size && this.conn?.ready) {
        for (const [key, edit] of this.seatEdits) {
          const member = room.members.find(m => m.id === edit.id && localSeat(this, m) && (m.local || 'p1') === key);
          if (edit.code !== room.code || !member || P.communicationRestricted || (member.name || '') === edit.name) this.seatEdits.delete(key);
          else if (this.resumingSeats || edit.retry) {
            // If the race already started, retry at the next editable phase.
            edit.retry = true;
            if (room.phase === 'lobby' || room.phase === 'results') this.renameSeat(key, edit.name);
          }
        }
      }
      this.resumingSeats = false;
      this.rememberDevices();
    }
    if (!room.public && room.phase === 'lobby' && cs?.tracks && room.last && CUP_BY_ID[room.rules.cup] &&
      this.standingsSeen !== this.cupKey(room) && (cs.index >= cs.tracks.length - 1 || cs.ended)) {
      if (this.inRace()) this.toScene(() => this.room && this.route(this.room));
      else if (name !== 'privateStandings') M.reset('privateStandings');
      return;
    }
    if (localRoom) {
      // Another player changing their seat shouldn't close a control editor.
      if (!first && prev?.phase === room.phase && ['lobby','results'].includes(room.phase) &&
          M.stack.at(-1)?.name === 'privateInputs' && ['gasPedal','keyboard','pad'].includes(name)) return;
      if (room.phase === 'lobby') {
        if (this.inRace()) { this.toScene(() => { if (this.room) this.route(this.room); }); return; }
        if ((opening || !first) && ['privateRoom','setup','tracks','racers','privateInputs','privatePlayer','privateName','localName','privateScreens','results'].includes(name)) {
          s.onRoom?.(room);
        } else if (name === 'onlineTrack' && prev?.phase === 'track') {
          M.reset('setup'); M.stack.push({name:'privateRoom',params:{guest:true}});
          if (this.editGroup) { this.editGroup = false; M.open('privateRoom'); }
        } else M.reset('privateRoom', {guest:true});
        return;
      }
      if (room.phase==='results' && this.editGroup) {
        this.editGroup = false; this.showResults(); M.open('privateRoom'); return;
      }
      if (room.phase==='results' && !first && prev?.phase==='results' &&
        ['privateRoom','setup','racers','privateInputs','privatePlayer','privateName','localName','privateScreens'].includes(name)) { s.onRoom?.(room); return; }
      if (room.phase==='track' && this.pendingTrack) {
        const id=this.pendingTrack; this.pendingTrack=null;
        if (!multiScreen(room)) this.startPrivate({ t:'track', pick:'shared', id });
      }
    }
    if (prev?.watching && !room.watching) this.askedRacer = null;
    if (room.watching && (room.phase === 'lobby' || room.phase === 'track')) {
      if (this.inRace()) this.toScene(() => { if (this.room) this.route(this.room); });
      else if (name === 'onlineWatching') s.onRoom(room);
      else this.show('onlineWatching');
      return;
    }
    // the racer we asked for: ours now (go back to where the player came from), or someone else's (stay and choose again)
    if (this.pendingRacer && me) {
      const want = this.pendingRacer;
      if (me.racer === want) { this.pendingRacer = null; if (name === 'onlineRacers') { if (this.asking) return this.doneAsking(); M.back(); return this.route(room); } }
      else if (room.members.some(m => m.id !== me.id && m.racer === want)) this.pendingRacer = null;
    }
    // a seat without a racer is asked for one, once, whatever the room is doing (the lobby asks below). The room does
    // not wait: the picker stays up while a race, its results, or a track pick go on, and goes when our own race starts
    const racing = !!room.race?.slots.some(s => s.member === this.you);
    // at the results, the picker is no reason for the others to wait: the track pick that follows leaves time to finish
    // (in a cup the next race would start at once, so there the results' own clock runs)
    const goOn = () => { if (room.phase === 'results' && !me.ready && room.rules.mode !== 'cup') { me.ready = true; this.conn.send({ t: 'ready' }); } };
    if (!room.unified && this.asking && me && name === 'onlineRacers' && !racing && room.phase !== 'lobby') { s.onRoom(room); goOn(); return; }
    if (this.asking && name === 'onlineRacers' && room.phase === 'lobby') { this.asking = false; this.show(room.public ? 'onlinePublic' : 'onlineRoom'); this.openRacers(); return; }   // a cup ended meanwhile: the room is behind the picker now
    this.asking = false;
    if (this.inRace()) {
      // never over our own race or its results: the track pick that follows asks. Someone who left and came back during
      // the race has a new seat without a racer, and the racer they finished with is theirs if it is still free
      const own = this.app.session.race.players[0]?.racer.id;
      if (!room.unified && me && !me.racer && own && room.phase === 'results' && !room.members.some(m => m.racer === own)) this.conn.send({ t: 'racer', id: own });
    } else if (!room.unified && !racing && room.phase !== 'lobby' && this.askRacer()) { goOn(); return; }
    if (name === 'onlineScreens' && prev?.code === room.code && prev.phase === room.phase) { s.onRoom(room); return; }
    switch (room.phase) {
      case 'lobby': {
        const home = room.public ? 'onlinePublic' : 'onlineRoom';
        if (this.inRace()) { this.toScene(() => { if (this.room) this.route(this.room); }); break; }
        // looking for a friend's room from our own: stay on the join screen until someone joins ours
        if (name === 'onlineJoin' && prev?.code === room.code && room.members.length < 2) break;
        const here = room.public ? ['onlinePublic', 'onlineRacers', 'onlineName'] : ['onlineRoom', 'onlineRacers', 'onlineRules'];
        if (here.includes(name) && prev?.code === room.code) { s.onRoom?.(room); break; }
        this.show(home);
        // Open the new room first. An invitation still takes its recipient straight to their racer.
        if (created || prev?.watching) break;
        if (this.askedRacer !== room.code && me && !me.racer) {
          this.askedRacer = room.code;
          // Keep the public search visible even if another player took the last racer.
          if (room.public) this.lastRacer(room); else this.openRacers();
        }
        break;
      }
      case 'track':
        if (this.inRace() || name === 'onlineResults') this.toScene(() => { if (room.unified) this.show('onlineTrack'); else if (this.asking) this.show('onlineRacers'); else if (!this.askRacer()) this.show('onlineTrack'); });   // (two messages during one wipe run this twice)
        else if (name === 'onlineTrack') s.onRoom(room);
        else this.show('onlineTrack');
        break;
      case 'race': {
        // a race that began on another version than ours (we just updated, or are about to): the room's own screen until it ends
        if (this.updating || me?.connected === false) {
          if (this.inRace()) break;
          const home = room.public ? 'onlinePublic' : 'onlineRoom';
          if ([home, 'onlineRacers'].includes(name) && prev?.code === room.code) s.onRoom(room); else this.show(home);
          break;
        }
        const n = room.race?.n;
        if (n == null || this.startedN === n || this.app.session?.net?.raceN === n) { this.retag(this.app.session, room); break; }
        this.startedN = n;
        if (name === 'onlineTrack' && prev?.phase === 'track' && s.roulette) s.roulette(room, () => this.startRace());
        else this.startRace();
        break;
      }
      case 'results':
        if (this.inRace() && !this.app.session.reported) break;   // the race calls raceDone itself on its next frame
        if (name === 'onlineResults' && !!prev?.watching === !!room.watching) s.onRoom(room); else this.showResults();
        break;
    }
  }

  /** Room messages that left the server before a choice got there still have the one before it: painting that would undo
      the choice on the screen, and the next change of the rules would be made from the old ones. So for a moment the choice
      stands. A track that the server still does not have after that was lost with the connection, and is sent once more. */
  standBy(room) {
    const { track: t, rules: r } = this.chosen, me = this.mine(room), now = performance.now();
    if (t && (t.code !== room.code || room.phase !== 'track')) this.chosen.track = null;
    else if (t && me && me.track !== t.id) {
      const late = now - t.at > STANDS_MS;
      if (late && t.again) this.chosen.track = null;
      else { if (late) { t.again = true; t.at = now; this.conn?.send({ t: 'track', id: t.id }); } me.track = t.id; }
    }
    if (r && (r.code !== room.code || room.phase !== 'lobby' || room.watching || now - r.at > STANDS_MS)) this.chosen.rules = null;
    else if (r) {
      // Keep only our unacknowledged changes. A friend's edits to other rules show immediately.
      for (const key of Object.keys(r.patch)) {
        if (room.rules[key] === r.patch[key]) delete r.patch[key];
        else room.rules[key] = r.patch[key];
      }
      if (!Object.keys(r.patch).length) this.chosen.rules = null;
    }
  }

  racerFlow() { this.app.flow = { mode: 'online', players: 1, racers: [], devices: ['any'] }; }
  openRacers() { this.racerFlow(); this.menus.open('onlineRacers'); }
  /** Outside the lobby: the picker, once per room, for a seat that has no racer. True if it came up. */
  askRacer() {
    const room = this.room, me = this.mine(room);
    if (!me || me.racer || !me.connected || this.updating || this.askedRacer === room.code) return false;
    this.askedRacer = room.code;
    if (this.lastRacer(room)) return false;
    this.asking = true; this.racerFlow(); this.show('onlineRacers');
    return true;
  }
  /** A public room quietly takes the last racer this player used, if it is free. False: ask (as a private room always does). */
  lastRacer(room) {
    const last = this.app.save.data.last.racer[0];
    if (!room.public || !RACER_BY_ID[last] || room.members.some(m => m.racer === last)) return false;
    this.conn.send({ t: 'racer', id: last });
    return true;
  }
  /** Done with the picker that came up by itself outside the lobby (a racer picked, or Back): on to what the room is doing. */
  doneAsking() { this.asking = false; this.menus.close(); this.route(this.room); }
  chooseRacer(r) {
    if (this.mine()?.racer === r.id) { this.menus.back(); return; }
    this.pendingRacer = r.id; this.conn.send({ t: 'racer', id: r.id });
  }

  /* ---------- the race ---------- */

  /** Keep local controls with their seats on a reload, including version handoffs. These
      hardware assignments belong to the tab (or app), never to other people in the room. */
  rememberDevices() {
    if (!this.room?.unified || !this.localDevices || this.room.watching) return;
    try {
      const store = P.native ? localStorage : sessionStorage;
      store.setItem('bk-room-controls', JSON.stringify({ code: this.room.code, id: this.you, controls: [...this.localDevices] }));
    } catch { /* a game with no storage keeps playing */ }
  }
  pruneDevices() {
    const local = new Set(drivers(this.room).filter(m => localSeat(this, m)).map(m => m.local || 'p1'));
    for (const key of this.localDevices.keys()) if (!local.has(key)) this.localDevices.delete(key);
  }
  restoreDevices() {
    if (!this.room?.unified || this.room.watching || this.localDevices?.size) return;
    try {
      const saved = JSON.parse((P.native ? localStorage : sessionStorage).getItem('bk-room-controls'));
      if (saved?.code !== this.room.code || saved.id !== this.you || !Array.isArray(saved.controls)) return;
      const devices = new Map(saved.controls);
      if (devices.size > 4) return;
      for (const [key, device] of devices) {
        if (typeof key !== 'string' || typeof device !== 'string' ||
            !/^p[1-4]$/.test(key) || !/^(any|kb[12]?|touch|pad[0-7]|phone[0-3])$/.test(device)) return;
      }
      this.localDevices = devices;
    } catch { /* storage unavailable or unreadable */ }
  }

  alone() {
    const r = this.room;
    return !!(r?.unified && !r.watching && !r.watchers && this.mine()?.racer && r.members.every(m => m.id === this.you || m.reclaimable));
  }

  // Keep the invitation live through track selection. The server checks who actually
  // joined when it accepts the final tap. A retained build must return to its own menu.
  startPrivate(command) {
    const solo = !keptAt && !P.update.kept;
    if (solo && !this.conn.ready && this.alone()) {
      const trackId = command.id || (command.replay ? this.room.last.trackId : this.pendingTrack);
      this.exit();
      return this.startSolo(trackId);
    }
    this.conn.send({ ...command, solo });
  }

  startSolo(trackId) {
    const A = this.app, M = this.menus, f = A.flow;
    f.cpus = true;
    M.close();
    // Keep a way back from the first-use motion prompt without rebuilding the
    // whole picker on every race. A failed download still needs a visible menu.
    M.stack.push({ name:'main', params:{} });
    const picker = f.cup ? 'setup' : 'tracks';
    if (!trackId || !trackReady(trackId)) M.open(picker);
    else M.stack.push({ name:picker, params:{} });
    if (f.cup) A.startCup(f.cup);
    else if (trackId) A.startSingle(trackId);
  }

  // Only update the proposed lineup. The paused race keeps its own seats.
  editLocalRace() {
    if (!this.solo || !this.app.editingPlayers) return;
    syncLocal(this, this.room, false);
    this.rememberDevices();
  }

  hasGuests() {
    return this.solo && (this.room.watchers > 0 || this.room.members.some(m => !localSeat(this, m) && m.connected));
  }

  publishGrid() {
    const g = this.app.gp;
    if (g && this.solo && this.room.solo?.canShare && this.conn?.ready)
      this.conn.send({ t:'shareRace', places:g.places });
  }

  shareRace() {
    if (!this.conn?.ready || !this.room.solo?.canShare) {
      this.app.menuNotice('Waiting for the room to reconnect.');
      return;
    }
    if (this.sharingRace) return;
    // Older clients wait as spectators until the room can move versions.
    // Use the normal lobby handoff before starting a race with them.
    if (this.room.queuedCount) return this.playTogether();
    this.sharingRace = true;
    this.conn.send({ t:'shareRace', start:true, places:this.app.gp?.places });
  }

  // Only a waiting guest needs progress. A reconnect catches up without a timer.
  soloStatus() {
    if (!this.friendsWaiting() || !this.conn.ready) return;
    const s = this.app.session, published = this.room.solo;
    if (!s || s.net || this.app.attract || !published || published.trackId !== s.config.trackId) return;
    const laps = s.race.laps, lap = Math.min(laps, Math.max(1, s.race.players[0].lap));
    const paused = s.paused, stage = s.reported ? 'results' : 'racing';
    if (lap !== published.lap || laps !== published.laps || paused !== published.paused || stage !== published.stage)
      this.conn.send({ t:'soloStatus', lap, laps, paused, stage });
  }

  finishSolo() {
    if (!this.solo) return;
    this.solo = this.sharingRace = false;
    this.clearNote();
    this.conn.send({ t:'soloDone' });
  }

  friendsWaiting() {
    return this.solo && (this.room.watchers > 0 || this.room.members.some(m => m.id !== this.you && m.connected));
  }

  // Leave a solo cup resumable with its original points. A shared cup starts
  // from the first track with everyone's choices.
  playTogether() {
    const A = this.app;
    A._leave();
    this.toScene(() => {
      if (!this.room) return this.menus.reset('main');
      this.finishSolo();
      this.menus.reset('privateRoom', { guest:true });
    });
  }

  async startRace() {
    const A = this.app, { code, race } = this.room || {}, id = race?.trackId;
    const current = () => this.room?.code === code && this.room?.phase === 'race' && this.room.race?.n === race?.n;
    // nearly always in long before this; the server gives everyone time to load
    if (id && current() && !trackReady(id)) {
      // The draw normally locks Back briefly. Hand it back while the file loads.
      const ok = await A.waitForTrack(id, { current, leave: () => this.roomClosed(null) });
      if (ok == null || !current()) return;
      if (!ok) return this.roomClosed('Track didn’t load. Give it another spin.');
    }
    if (!id || !current()) return;   // The second driver may have left during loading.
    A.menus.close(); A._turnOk = false; A._wake(true); A._lockLandscape(true);
    this.clearRace();
    return A.transition(async () => {
      let room;
      const session = await A._stage(() => {
        room = this.room;
        if (!current()) {
          A._wake(false); A._lockLandscape(false);
          if (room) this.route(room); else if (P.multiplayerRestricted) this.menus.reset('main'); else this.show('online');
          return null;
        }
        // a file that arrived since we said hello can be from a newer deploy: never race on a mix (src/core/version.js)
        if (raceVersion() !== this.conn.opts.race) { this.show(room.public ? 'onlinePublic' : 'onlineRoom'); this._old('mixed'); return null; }
        this.restoreDevices();
        this.rememberDevices();
        A.input.phones?.settle();
        const made = new RaceSession(A, { staged: true, net: { conn: this.conn, room, me: room.watching ? '' : this.you, NetRace: this.NetRace, devices: this.localDevices }, auto: this.auto, names: this.peopleIn(room), open: room.public });
        if (this.laps) made.race.laps = this.laps;
        return made;
      });
      if (!session || !current()) return;
      const def = TRACK_BY_ID[room.race.trackId], cs = room.cupState, cup = room.rules.mode === 'cup' && CUP_BY_ID[room.rules.cup];
      const cupLine = cup && cs ? translate(cup.name) + ' · ' + translate('Race {race} of {total}', { race: cs.index + 1, total: cs.tracks.length }) : '';
      const card = A.trackCard = h('div', { class: 'track-card' }, cupLine && h('div', { class: 'cup-line' }, cupLine), h('h1', {}, def.name), h('p', {}, def.tagline || ''));
      A.ui.appendChild(card);
      if (session.phase !== 'intro') setTimeout(() => { if (A.trackCard === card) A.onCountdown(); }, 2600);
      A.audio?.music?.(def.music || def.id);
      A.audio?.say?.('track_' + def.id, { force: true, delay: 0.7 });
      if (!session.panes.length) this.setBanner(room.queued ? 'Watching · Racing next if a spot opens' : room.watching ? translate('Live · {track}', { track: translate(def.name) }) : WATCHING);
    });
  }
  clearRace() { this.setBanner(null); }

  /** Music and sounds come from the screen that shows this kart. A phone that only steers on it is silent, in the room and
      in the race, until its driver brings the race back here or that screen goes away. */
  sound() { this.app.audio?.hush?.(this.steersElsewhere() && !(this.app.session?.net && this.app.session.showHere)); }
  /** This device is a controller for a screen that is there. */
  steersElsewhere() {
    const r = this.room, me = r && !r.watching && this.mine(r);
    return !!me?.screen && me.screen !== this.you && P.display.using !== 'external' && r.members.some(m => m.id === me.screen && m.connected);
  }

  /** Who drives which kart in this race, as everything in it names them (src/game/who.js): slot -> { name, color, away }.
      was: what the race has now. A color goes by place in the room, which moves when someone leaves, so it stays what they started in. */
  peopleIn(room, was = null) {
    return new Map(room.race.slots.filter(s => s.member).map(s => [s.slot, { name: this.nameOf(s.member, room), color: was?.get(s.slot)?.color || this.colorOf(s.member, room), away: this.isAway(s.member, room) }]));
  }
  /** Not at the wheel: their menu is open, their connection has dropped, or they have left. Something else drives their kart. */
  isAway(id, room) { const m = room.members.find(x => x.id === id); return !m || !m.connected || !!m.away; }

  /** A room message during the race: whoever went away, came back, or changed their name shows it, and make sure the server has us right. */
  retag(session, room) {
    if (!session?.names || session.net?.raceN !== room.race?.n) return;
    session.setPeople(this.peopleIn(room, session.names), room.public);
    const me = this.mine(room), racing = session.panes.length > 0;
    if (me && racing && !!me.away !== !!session.menuOpen && this.awaySent !== `${room.race.n}:${!!session.menuOpen}:${!!me.away}`) {
      this.awaySent = `${room.race.n}:${!!session.menuOpen}:${!!me.away}`;   // once per disagreement, so a refusal cannot loop
      this.conn.send({ t: 'away', on: !!session.menuOpen });
    }
  }

  /** Called by App.onRaceDone when the server has the results: the results over the finished race. */
  raceDone(session) {
    const A = this.app;
    if (session !== A.session) return;
    for (const hd of session.huds) hd.setVisible(false);
    session.board?.setVisible(false);
    session.touch?.setVisible(false); session.watchPause?.setVisible(false); A._lockLandscape(false); A._wake(false);
    this.clearRace();
    this.showResults();
    const lines = this.room?.watching ? [] : this.room?.last?.results.filter(r => session.race.karts[r.slot]?.isPlayer) || [], mine = lines[0];
    if (session.race.players.length) A.services?.onlineDone(session, lines, this.room);   // inside an app: achievements, for each player on this screen
    A.audio?.event?.('results', mine?.rank);
    A.audio?.music?.('results');
  }
  showResults() { if (this.room?.last) this.show('onlineResults'); }

  leaveRace() {
    const friends = this.room?.unified;
    if (friends) this.exit(); else this.leaveRoom();
    this.toScene(() => friends ? this.menus.reset('main') : this.show('online'));
  }

  /* ---------- screens ---------- */

  /** Hub: who you are, and the ways in. */
  s_online() {
    const M = this.menus, body = h('div', { class: 'ol-hub' });
    let near = null, waiting;
    const retry = () => h('div', { class: 'foot' }, M.btn('Try again', () => this.connect(), { cls: 'go', def: true }), M.btn('Back', () => M.back(), { back: true }));
    const draw = () => {
      if (this.state === 'connecting' && waiting) return;
      const punchline = waiting?.failure || 'All that net worth. Still no network.';
      waiting?.close(); waiting = null;
      if (this.state === 'connecting') {
        waiting = connecting();
        body.replaceChildren(waiting.el);
      } else if (this.state === 'failed' || this.state === 'idle') {
        body.replaceChildren(h('div', { class:'ol-state ol-link ol-offline' }, signalMark(),
          h('h2', { role:'status' }, 'Can’t connect'), h('p', { class:'ol-bid' }, punchline), retry()));
      } else if (this.state === 'elsewhere') {
        body.replaceChildren(h('div', { class: 'ol-state' }, h('h2', {}, 'You’re playing on another device'), h('div', { class: 'foot' }, M.btn('Play here', () => this.connect(), { cls: 'go', def: true }), M.btn('Back', () => M.back(), { back: true }))));
      } else if (this.state === 'stuck') {
        body.replaceChildren(h('div', { class: 'ol-state' }, h('h2', {}, 'Couldn’t update the game'), h('p', { class: 'ol-line' }, CHECK_CONNECTION), retry()));
      } else if (this.state === 'store') {
        // TestFlight and the App Store both identify as 'appstore' on fixed builds.
        const from = P.store === 'appstore' && canMove() === 'none' ? null : STORE_NAME[P.store];
        body.replaceChildren(h('div', { class: 'ol-state' }, h('h2', {}, 'Versions on different laps'), h('p', { class: 'ol-line' }, from ? translate('Try again shortly or check {store} for an update.', { store: translate(from) }) : translate('Try again shortly or check for an update.')), retry()));
      } else if (this.state === 'updating') {
        const { done = 0, total = 0 } = this.progress || {}, mb = n => (n / 1048576).toFixed(1);
        const state = body.querySelector('.ol-update') || h('div', { class: 'ol-state ol-update' }, h('h2', {}, 'Updating the game'), h('span', { class: 'ol-bar', role: 'progressbar', 'aria-label': 'Updating the game' }, h('i', {})), h('p', { class: 'ol-line' }));
        const bar = state.querySelector('.ol-bar'), pct = total ? Math.min(100, Math.round(done / total * 100)) : 0;
        bar.hidden = !total; bar.setAttribute('aria-valuenow', pct); bar.firstChild.style.setProperty('--p', pct + '%');
        state.querySelector('.ol-line').textContent = total && !this.progress.files ? translate('{done} of {total} MB', { done: mb(done), total: mb(total) }) : NBSP;
        if (state.isConnected) return;   // only the numbers moved: focus stays where it is
        body.replaceChildren(state);
      } else {
        const v = this.me.rating?.valuation ?? 0, t = tierOf(v);
        body.replaceChildren(...[
          h('div', { class: 'panel ol-id' },
            h('div', { class: 'ol-id-text' }, h('div', { class: 'ol-handle' }, handleName(this.me.handle)), h('div', { class: 'ol-tier' }, `${translate(t.name)} · ${fmtMoney(v)}`),
              h('span', { class: 'ol-bar', role: 'img', 'aria-label': t.next ? translate('Progress to {tier}', { tier: translate(t.next.name) }) : 'Top tier' }, h('i', { style: `--p:${Math.round(t.progress * 100)}%` }))),
            M.btn('Change name', () => M.open('onlineName'), { cls: 'small' })),
          this.notice && h('p', { class: 'ol-line ol-notice' }, this.notice),
          (near ||= this.near.list()).el,
          h('div', { class: 'ol-modes' },
            M.btn('Find a Race', () => this.find(), { cls: 'big c1', def:true, sub: 'Public race. At least two players. Your valuation is on the line.' })),
          h('div', { class: 'row ol-actions' }, M.btn('Join with a code', () => M.open('onlineJoin'), { cls: 'small' }),
            M.btn('Watch a race', () => M.open('onlineWatch'), { cls: 'small' }), M.btn('Rich List', () => M.open('onlineBoard'), { cls: 'small' }))].filter(Boolean));
      }
      const first = body.querySelector('[data-f][data-default]') || body.querySelector('[data-f]');
      if (M.screen?.el.contains(body) || !M.screen) M.focus(first || M.screen?.el.querySelector('.back'), false);
    };
    const head = M.header('Online', NBSP), line = head.querySelector('p');
    const onPresence = () => {
      line.textContent = activity(this.presence); line.hidden = !line.textContent;
      const find = body.querySelector('.ol-modes .c1 .btn-sub');
      if (find) {
        const wait = typicalWait(this.presence);
        find.textContent = wait ? translate('Public race for two or more. {wait}.', { wait }) : 'Public race. At least two players. Your valuation is on the line.';
      }
    };
    const el = h('div', {}, head, body);
    draw(); onPresence();
    return { el, refresh: draw, onPresence, onClose: () => { waiting?.close(); near?.close(); }, onBack: () => { this.exit(); } };
  }

  /** Watch a public race or enter an exact room code, without taking a seat. */
  s_onlineWatch() {
    const M = this.menus;
    const title = h('h2'), line = h('p');
    const live = M.btn('Watch live', () => this.watch(), { cls: 'go' });
    const find = M.btn('Find a race', () => this.find(), { cls: 'small' });
    const friends = M.btn('Watch friends', () => M.open('onlineJoin', { watch: true }), { cls: 'small', sub: 'Enter a room code' });
    const card = h('div', { class:'ol-intermission', hidden:true });
    let timer;
    const showCard = () => card.replaceChildren(intermission());
    const panel = h('div', { class: 'panel ol-match ol-broadcast' },
      h('div', { role: 'status' }, h('div', { class: 'ol-deadline' }, title), line), live, card);
    const el = h('div', {}, M.header('Watch a race', 'Follow a racer without taking a seat.'),
      h('div', { class: 'ol-hub' }, panel, h('div', { class: 'row ol-actions' }, friends, find)));
    const update = error => {
      const n = this.presence?.racing;
      live.hidden = !!error || n === 0;
      title.textContent = error || (n === 0 ? 'No public races live' : 'Public race');
      const waiting = this.presence?.waiting;
      const empty = !error && n === 0;
      // A heartbeat shouldn't reset the joke or announce it again. When the
      // next race goes live, put Watch live back without grabbing focus.
      if (empty && card.hidden) {
        card.hidden = false;
        showCard();
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) timer = setInterval(() => {
          if (!document.hidden) showCard();
        }, 8000);
      } else if (!empty && !card.hidden) {
        clearInterval(timer); card.hidden = true; card.replaceChildren();
      }
      line.textContent = empty && waiting ? (waiting === 1 ? 'One racer is waiting. Join them on the grid.' : translate('{count} racers are waiting. Join them on the grid.', { count: waiting })) :
        live.hidden ? 'Watch a friend’s room or join the queue to race.' :
        n ? translate(n === 1 ? '{count} player is racing now.' : '{count} players are racing now.', { count: n }) : 'Look for a public race in progress.';
      live.toggleAttribute('data-default', !live.hidden);
      friends.toggleAttribute('data-default', live.hidden);
      if (live.hidden && M.focusEl === live) M.focus(friends, false);
    };
    update();
    return { el, onPresence: () => update(), onError: update, onClose: () => clearInterval(timer), onBack: () => this.cancelWatch() };
  }

  cancelWatch() {
    if (this.asked !== 'watch' || this.room) return;
    this.conn?.send({ t: 'leave' });
    this.asked = null; this.leaving = true;
  }

  /** Stay with the same group through the vote, results, and next race. */
  s_onlineWatching() {
    const M = this.menus, room = this.room;
    if (!room?.watching) return this.s_online();
    const list = this.memberList(), title = h('h2'), line = h('p');
    const join = M.btn('Join as racer', () => room.unified ? this.preview(room.code) : this.join(room.code), { command: 'takeSeat', cls: 'go small', def: true });
    const leave = M.btn('Stop watching', () => M.back(), { cls: 'small' });
    const panel = h('div', { class: 'panel ol-match ol-broadcast' },
      h('div', { role: 'status' }, h('div', { class: 'ol-deadline' }, title), line), join);
    const head = M.header('Watching', room.public ? 'Public race' : translate('Room {code}', { code: room.code }));
    const invite = !room.public && P.form !== 'tv' ? this.invitation(room) : null;
    if (invite) { invite.share.classList.add('ol-screen-btn'); head.append(invite.share); }
    const tip = this.raceTip();
    const el = h('div', {}, head, h('div', { class: 'ol-lobby ol-viewers' }, panel, list.el, tip.el, h('div', { class: 'foot' }, leave)));
    const update = r => {
      if (r.unified) head.querySelector('p').textContent = roomTitle(this, r) + ' · ' + r.code;
      const roster = r.unified ? drivers(r) : r.members;
      list.update(r.unified ? {...r,members:roster} : r);
      list.el.classList.toggle('many', roster.length > 4);
      const voting = r.phase === 'track', full = r.unified ? noSeat(r) : r.full ?? r.members.length >= (r.capacity || 8);
      const alone = roster.filter(m => m.connected).length < (r.unified ? 1 : 2);
      tip.el.hidden = voting || r.members.length >= 2;
      title.textContent = r.solo ? 'Next race' : voting ? r.unified && !multiScreen(r) ? 'Choosing a track' : 'Racers are voting' : alone ? 'Waiting for racers' : 'On the starting grid';
      line.textContent = r.solo ? waitingStatus(this, r) : full ? 'All seats are taken. You’ll watch the next race.' :
        alone ? r.unified ? 'Join as a racer or wait for a friend to drive.' : 'The race needs two drivers. You can watch or take a seat.' : 'You’ll watch as soon as the race begins.';
      join.hidden = full;
      join.toggleAttribute('data-default', !full);
      leave.toggleAttribute('data-default', full);
      if (invite) invite.share.hidden = full;
      if (full && M.focusEl === join) M.focus(leave, false);
    };
    update(room);
    return { el, onRoom: update, onClose: tip.close, onError: msg => { line.textContent = msg; }, onBack: () => room.unified ? this.exit() : this.leaveRoom() };
  }

  /** Keep the public queue and its clock visible while choosing. The room's phase change closes the picker. */
  pickerStatus(head) {
    const status = h('div', { class: 'ol-picker-status' }, h('span'), h('b', { class: 'ol-count', role: 'timer' }));
    const tick = () => {
      const r = this.room;
      const left = !this.bye && this.conn?.ready && r?.until && ['lobby', 'track'].includes(r.phase) ? r.until - this.now() : null;
      const label = left != null ? (r.phase === 'track' ? 'Vote ends in' : 'Track vote in') : r?.public && r.phase === 'lobby' && !r.until ? 'Waiting for a rival' : '';
      const time = left == null ? '' : clockText(left);
      status.hidden = !label;
      if (status.firstChild.textContent !== label) status.firstChild.textContent = label;
      if (status.lastChild.textContent !== time) status.lastChild.textContent = time;
    };
    head.append(status); tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }

  s_onlineName() {
    const owner = this.me?.id;
    return namePicker(this.menus, h, {
      initial: this.me?.handle,
      clock: this.room?.public ? head => this.pickerStatus(head) : null,
      taken: async title => {
        const res = await api('/api/handle?title=' + title, { signal: AbortSignal.timeout(ASK_MS) });
        if (!res.ok) throw new Error('handle preview');
        return res.json();
      },
      save: async handle => {
        const res = await api('/api/handle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(handle), signal: AbortSignal.timeout(ASK_MS) });
        if (res.status === 409) return false;
        if (!res.ok) throw new Error('handle save');
        const saved = await res.json();
        if (this.me && this.me.id === owner && saved.id === owner) {
          this.me.handle = saved.handle;
          rememberPublic(this.app.save, saved.handle);
        }
        return true;
      },
    });
  }

  /** Join with a code: four boxes, twenty letters, and a delete key; typing works too. Or the camera: point it at
      a friend's room card and the code fills itself in. ({ scan: true } opens on the camera.) */
  s_onlineJoin({ code = '', error = null, scan = false, controller = false, watch = false, direct = false }) {
    const M = this.menus;
    let text = (code || '').slice(0, 4), stale = !!error, scanning = false, closed = false, waiting = false;
    const boxes = [0, 1, 2, 3].map(() => h('div', { class: 'ol-box' })), boxRow = h('div', { class: 'ol-boxes', 'aria-label': controller ? 'Controller code' : 'Room code' }, boxes);
    const photos = hasQRPhoto();
    let offHelp, help, picking, pickError, systemFailed = false;
    const err = h('p', { class: 'ol-err', role: 'status' }, error);
    const message = (msg, ok = false) => {
      if (err.textContent !== msg) err.textContent = msg || '';
      err.classList.toggle('ok', ok);
    };
    const cancelPick = () => {
      if (!picking) return;
      picking.abort(); picking = null; refreshHelp();
    };
    const say = (msg, bad = true) => {
      cancelPick();
      offHelp?.(); offHelp = help = pickError = null;
      message(msg, !bad); updateAction();
    };
    const draw = () => boxes.forEach((b, i) => { b.textContent = text[i] || ''; b.classList.toggle('on', i === Math.min(text.length, 3) && !(stale && text.length === 4)); });
    const submit = (c, by = { how: 'typed' }) => {
      if (waiting || closed) return;
      if (controller) {
        if (this._openController(c, say)) { text = ''; draw(); }
        return;
      }
      if (c === this.room?.code) { say('That’s your own room.'); stale = true; draw(); return; }
      const { screen, ...source } = by;
      this.joinedBy = source;
      if (watch) this.watch(c); else this.preview(c, screen);
    };
    const edit = () => {
      cancelPick();
      if (stale || help?.checking || help?.restored || (!help && !text)) say('');
      else if (pickError) { pickError = null; refreshHelp(); }
    };
    const add = c => {
      if (waiting || closed) return;
      scan = false;
      if (scanning) setScan(false);
      edit();
      if (stale) { text = ''; stale = false; }
      if (text.length >= 4) return;
      text += c; draw(); this.app.audio?.ui('move');
      if (text.length === 4) { say(''); submit(text); }
    };
    const del = () => { edit(); stale = false; text = text.slice(0, -1); draw(); this.app.audio?.ui('back'); };
    const keys = [...CODE_LETTERS].map((c, i) => h('button', { class: 'ol-key', 'data-f': true, 'data-default': i === 0, onclick: () => add(c) }, c));
    keys.push(h('button', { class: 'ol-key ol-del', 'data-f': true, 'aria-label': 'Delete a letter', onclick: del, html: BACKSPACE_SVG }));
    const keyGrid = h('div', { class: 'ol-keys' }, keys);

    /* the camera: a square viewfinder; every 150 ms its middle goes to the reader (qr-worker.js) until a room code turns up */
    const video = h('video', { muted: true, playsinline: true, autoplay: true, 'aria-hidden': 'true' });
    video.muted = true;
    const finder = h('div', { class: 'ol-scan', hidden: true }, video, h('span', { class: 'ol-finder' }));
    let stopCam;
    const read = found => {
      if (waiting || closed || this.app.pad) return;
      const invitation = readInvitation(found);
      if (!invitation || (watch && invitation.pad)) {
        pickError = controller ? 'That isn’t a controller code.' : 'That isn’t a room code.';
        message(pickError);
        return;
      }
      const { room, pad, screen } = invitation;
      if (!controller && pad) {
        setScan(false); say('');
        this._openController(pad, say);
      } else if (controller && room) {
        setScan(false); say('');
        this.enter({ room, how: 'scan', screen });
      } else take(pad || room, { how: 'scan', code: codeIn(found), screen });
    };
    /* a whole code at once: scanned, or pasted (src/platform/paste.js) */
    const take = (c, by) => {
      if (waiting || closed || this.app.pad) return;
      scan = false;
      setScan(false); text = c; stale = false; say(''); draw(); this.app.audio?.ui('select');
      submit(c, by);
    };
    const systemReady = () => help?.system && !systemFailed;
    const refreshHelp = () => {
      if (picking?.reading) return message('Reading photo…', true);
      const msg = systemReady() ? 'Camera access is off for the game. You can type the code or use Google’s scanner.' : help?.msg;
      message(pickError || msg, !pickError && help?.restored);
      updateAction();
    };
    const failed = reason => {
      if (!scanning || waiting || closed) return;
      setScan(false);
      if (reason === 'reader') {
        help = { msg: 'Can’t read QR codes. Try again or type the code.', reader: true };
        return refreshHelp();
      }
      offHelp = cameraHelp(reason, (msg, options) => {
        if (options?.restored && !help?.restored) { pickError = null; systemFailed = false; }
        help = { msg, ...options };
        refreshHelp();
      });
    };
    // Picking never counts as a live scan. A back press, a nearby invitation,
    // or editing the code invalidates any result still on its way from the OS.
    const pick = async system => {
      if (closed || waiting || scanning || this.app.pad) return;
      // Some browsers dismiss their file chooser without a cancel event.
      // A fresh tap can replace that chooser, never a running decoder or native sheet.
      if (picking && !picking.choosing) return;
      cancelPick();
      pickError = null;
      const op = picking = new AbortController();
      op.choosing = !system && !P.has('qrPhoto');
      let timer;
      const reading = () => {
        op.choosing = false;
        timer = setTimeout(() => { op.reading = true; refreshHelp(); }, 700);
      };
      op.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
      const result = await (system ? nativeQR('qr.scan') : choosePhoto(op.signal, reading));
      clearTimeout(timer);
      if (op.signal.aborted) return;
      picking = null;
      if (closed || waiting || this.app.pad) return;
      if (result.text) { updateAction(); return read(result.text); }
      // Dismissing the delegated scanner restores the game's camera action.
      // A first refusal can be retried. A lasting denial needs Settings.
      if (system) systemFailed = true;
      if (!result.cancelled) {
        pickError = system ? 'Google’s scanner is unavailable. You can type the code instead.'
          : result.reason === 'multiple' ? 'More than one QR code. Choose a photo with just one.'
          : result.reason === 'missing' ? 'No QR code found. Try another photo or type the code.'
          : result.reason === 'gesture' ? 'Tap or click Use photo to choose a picture.'
          : 'Couldn’t read that photo. Try another or type the code.';
      }
      refreshHelp();
    };
    const scanBtn = M.btn('Scan a QR code', () => {
      if (help?.open && !systemReady()) { cancelPick(); return help.open(); }
      if (systemReady()) return pick(true);
      setScan(!scanning);
    }, { cls: 'c1 ol-scan-btn', icon: h('span', { html: CAMERA_SVG }) });
    const photoBtn = M.btn('Use photo', () => pick(false), { cls: 'ol-photo-btn', icon: h('span', { html: PHOTO_SVG }) });
    const actions = h('div', { class: 'ol-qr-actions' }, scanBtn, photoBtn);
    const scanLabel = scanBtn.querySelector('.btn-label'), scanIcon = scanBtn.querySelector('.btn-ico > span');
    // Keep one camera action. Settings takes its place on a lasting refusal.
    const updateAction = () => {
      const system = systemReady(), settings = !system && !!help?.open;
      const camera = hasCamera(), recovery = help && !help.restored;
      scanBtn.hidden = !camera || !!(photos && help?.blocked && !settings && !system);
      photoBtn.hidden = !photos || (camera && !recovery) || (help?.reader && !P.has('qrPhoto'));
      actions.hidden = photoBtn.hidden && scanBtn.hidden;
      actions.classList.toggle('ol-recovery', !!help);
      actions.classList.toggle('ol-paired', !scanBtn.hidden && !photoBtn.hidden);
      scanBtn.disabled = !!help?.checking;
      photoBtn.classList.toggle('c1', scanBtn.hidden);
      scanBtn.classList.toggle('ol-camera-settings', settings);
      scanLabel.textContent = settings ? 'Open Settings' : system ? 'Scan with Google' : scanning ? 'Type the code' : 'Scan a QR code';
      scanIcon.innerHTML = settings ? SETTINGS_SVG : scanning ? KEYS_SVG : CAMERA_SVG;
      if ((M.focusEl === photoBtn && photoBtn.hidden) || (M.focusEl === scanBtn && scanBtn.hidden))
        M.focus(!scanBtn.hidden ? scanBtn : !photoBtn.hidden ? photoBtn : keys[0], false);
    };
    updateAction();
    const setScan = on => {
      scan = false;
      if (closed || on === scanning || (on && (waiting || this.app.pad))) return;
      scanning = on; finder.hidden = !on; keyGrid.hidden = on; boxRow.hidden = on;
      this.app.services.refreshState();
      updateAction();
      if (on) {
        // Keep a partly typed code if scanning is cancelled or denied.
        if (text.length === 4) { text = ''; stale = false; }
        say('');
        stopCam = scanQR(video, {
          starting: retry => say(retry ? 'Restarting camera…' : 'Starting camera…', false),
          ready: () => say(controller ? 'Point your camera at the code on the other screen.' : 'Point your camera at your friend’s room code.', false),
          read: found => { if (scanning) read(found); }, failed,
        });
        M.focus(scanBtn, false);
      } else {
        stopCam?.(); stopCam = null; say('');
        if (!M.focusEl || M.focusEl === scanBtn || M.focusEl.offsetParent === null) M.focus(keys[0], false);
      }
      draw();
    };
    // Wait for the menu to be mounted so app.state reports the new screen before capture.
    if (scan && !scanBtn.hidden) queueMicrotask(() => { if (scan) setScan(true); });

    // physical keys: letters type (D, M, P, R, S, and W would otherwise move, mute, or pause), Backspace deletes while there is something to delete
    const onKey = e => {
      if (this.app.pad || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const c = e.key.length === 1 ? e.key.toUpperCase() : '';
      if (waiting) {
        if (c && CODE_LETTERS.includes(c)) { e.preventDefault(); e.stopImmediatePropagation(); }
        return;
      }
      if (c && CODE_LETTERS.includes(c)) { e.preventDefault(); e.stopImmediatePropagation(); add(c); }
      else if (e.key === 'Backspace' && text.length) { e.preventDefault(); e.stopImmediatePropagation(); del(); }
    };
    addEventListener('keydown', onKey, true);
    draw();
    const head = M.header(controller ? 'Controller code' : watch ? 'Watch friends' : 'Join a room', controller ? 'Drive on the other screen.' : watch ? 'Enter a room code to watch without racing.' : 'Scan or enter a code to race or watch.');
    const entry = [boxRow, err, keyGrid, finder, actions];
    const form = h('div', { class:'ol-join' }, ...entry), el = h('div', {}, head, form);
    const near = controller ? null : this.near.list(watch, !watch, on => {
      if (on === waiting || closed) return;
      waiting = on;
      head.hidden = waiting;
      if (waiting) {
        cancelPick(); setScan(false);
        form.replaceChildren(near.el);
      } else form.append(...entry);
      form.classList.toggle('ol-asking', waiting);
      M.focus(waiting ? near.el.querySelector('button') : keys[0], false);
    });
    if (near) form.prepend(near.el);
    return {
      el, take, isScanning: () => scanning, stopScan: () => { cancelPick(); setScan(false); if (offHelp) say(''); }, onBack: () => {
        if (waiting) { near.dismiss(); return false; }
        this.previewing = this.pendingSeat = this.joining = null; if (watch) this.cancelWatch(); if (direct) this.exit();
      },
      onClose: () => { closed = true; cancelPick(); offHelp?.(); stopCam?.(); near?.close(); removeEventListener('keydown', onKey, true); },
      onError: msg => { if (waiting) near.dismiss(); setScan(false); say(msg); stale = true; draw(); },
    };
  }

  /** "Who is here": one row per member (color, face, name, tags), kept by member so that the name field on your own
      row in a friends' room keeps its focus and its text while the room updates around it. With changeRacer, your
      own row is your whole card: your racer, your name, and the buttons that change them. */
  memberList({ valuation = false, changeRacer = false } = {}) {
    const M = this.menus;
    const el = h('div', { class: 'join-list ol-members' }), rows = new Map();
    let name = null;   // your own, in a friends' room: what shows it, and the button that changes it
    const update = room => {
      const order = room.members.map(m => m.id);
      for (const id of [...rows.keys()]) if (!order.includes(id)) rows.delete(id);
      for (const m of room.members) {
        let row = rows.get(m.id);
        if (!row) {
          row = { el: h('div', { class: 'join-slot in ol-member' }), face: h('span'), who: h('span', { class: 'ol-who' }), line: h('b'), sub: h('small'), tags: h('span', { style: 'display:contents' }) };
          row.who.append(row.line, row.sub); row.el.append(row.face, row.who); rows.set(m.id, row);   // the tags end the second line, so a name has the whole first line
        }
        const color = this.colorOf(m.id, room), racer = RACER_BY_ID[m.racer], me = m.id === this.you;
        // during a race this list is only for someone waiting for the next one, with a newer version than the race: all who do count as not connected, and none of them is gone
        const away = !m.connected && room.phase !== 'race';
        row.el.style.setProperty('--pc', color); row.el.classList.toggle('away', away);
        const card = me && changeRacer;
        row.el.classList.toggle('mine', card); row.el.toggleAttribute('data-row', card && P.form === 'tv');   // (Menus._move)
        if (card && !row.btn) { row.btn = M.btn(racer ? 'Change racer' : 'Pick a racer', () => this.openRacers(), { cls: 'small', command: 'changeRacer' }); row.acts = h('div', { class: 'ol-acts' }, row.btn); row.el.appendChild(row.acts); }
        if (row.btn) row.btn.querySelector('.btn-label').textContent = racer ? 'Change racer' : 'Pick a racer';
        const face = racer ? h('img', { class: 'ol-face', src: racer.portrait, alt: '', style: `--rc:${hex(racer.color)}` }) : h('span', { class: 'ol-face empty' });
        if (row.faceKey !== m.racer) { row.face.replaceWith(face); row.face = face; row.faceKey = m.racer; }
        if (card && room.public && !row.rename) {
          row.rename = M.btn('Change name', () => M.open('onlineName'), { cls: 'small', command: 'onlineName' });
          row.acts.prepend(row.rename);
        }
        if (card && !room.public && !P.communicationRestricted) {
          if (!name) { name = roomName(M, { row: row.el, save: this.app.save, read: () => roomNameOf(this.app.save), send: n => { if (!P.communicationRestricted && this.room && !this.room.public) this.conn?.send({ t: 'name', name: n }); } }); row.line.append(name.el); row.acts.prepend(name.btn); }
          name.draw(handleName(m.handle));
        } else row.line.textContent = this.nameOf(m.id, room);
        const second = card ? (racer ? `${translate(racer.name)} · ${translate(racer.title)}` : room.public ? 'Random if you don’t pick' : 'No racer yet') : (me ? translate('{driver} (you)', { driver: translate(racer ? racer.name : 'Choosing a racer') }) : translate(racer ? racer.name : 'Choosing a racer')) + (valuation && m.valuation != null ? ` · ${fmtMoney(m.valuation)}` : '');
        if (card && room.public) row.btn.toggleAttribute('data-default', !row.btn.disabled);
        row.sub.replaceChildren(second, row.tags);
        row.tags.replaceChildren(...(away ? [h('span', { class: 'ol-tag away' }, 'Reconnecting')] : []));
      }
      // (a row that stays is never taken out, not even for a moment: the field in it would lose the keyboard)
      const want = order.map(id => rows.get(id).el);
      for (const r of [...el.children]) if (!want.includes(r)) r.remove();
      want.forEach((r, i) => { if (el.children[i] !== r) el.insertBefore(r, el.children[i] || null); });
    };
    return { el, update, done: () => name?.done() };
  }

  /** The code in a room's QR code: one for each room, recorded the first time it is shown. */
  _qrCode(room) {
    if (this.qrFor?.room !== room) { this.qrFor = { room, code: newCode() }; if (this.qrFor.code) track('qr', this.qrFor); }
    return this.qrFor.code;
  }

  // Sharing a display is independent of who owns the kart.
  screenButton() {
    const button = this.menus.btn('', () => this.menus.open('onlineScreens'), { cls: 'small ol-screen-btn', command: 'screens' });
    const update = r => {
      const m = this.mine(r);
      button.hidden = r.public || !m || !('screen' in m) || !['lobby', 'results'].includes(r.phase);
      if (button.hidden) return;
      const count = r.members.filter(g => g.screen === m.id).length;
      const label = !m.screen ? 'Screen · This device' : m.screen === m.id ? translate('Split screen · {count}/4', { count }) : translate('On {name}’s screen', { name: this.nameOf(m.screen, r) });
      button.querySelector('.btn-label').textContent = label;
      button.title = label;
    };
    return { button, update };
  }

  s_onlineScreens() {
    const M = this.menus, head = M.header('Where will you race?', 'You always drive your own kart.');
    const choices = h('div', { class: 'panel ol-screens' }), el = h('div', {}, head, choices);
    let pending, timer;
    const screenError = () => {
      pending = undefined; clearTimeout(timer);
      head.querySelector('p').textContent = 'Couldn’t switch screens. Choose an available screen.';
    };
    const onRoom = r => {
      const me = this.mine(r), current = me?.screen || 'own';
      if (pending === current) { M.back(); return; }
      const focused = M.focusEl?.dataset.screen;
      const choice = (id, label, sub, full = false) => {
        const active = id === current;
        const b = M.btn(label, () => {
          if (pending) return;
          if (active) { M.back(); return; }
          pending = id; timer = setTimeout(screenError, ASK_MS);
          this.conn.send({ t: 'screen', id });
        }, { cls: active ? 'big c1' : 'big', def: active, sub });
        selected(b, active);
        b.disabled = full && !active; b.dataset.screen = id;
        return b;
      };
      const count = id => r.members.filter(m => m.screen === id).length;
      const guests = r.members.filter(m => m.id !== this.you && m.screen === this.you);
      const local = choice('own', 'This device', guests.length ? 'Friends will see their races on their own devices.' : 'See the race and drive here.');
      const offer = choice(this.you, 'Split screen here', guests.length ? guests.map(g => this.nameOf(g.id, r)).join(', ') : 'Let up to three friends show their karts here.');
      const others = r.members.filter(m => m.id !== this.you && m.connected && m.screen === m.id).map(m => {
        const full = count(m.id) >= 4 && current !== m.id;
        const racer = RACER_BY_ID[m.racer]?.name;
        return choice(m.id, translate('{name}’s screen', { name: this.nameOf(m.id, r) }), full ? 'Full' : (racer ? translate(racer) + ' · ' : '') + translate('Use this device as a controller.'), full);
      });
      choices.replaceChildren(local, ...(innerWidth < 700 ? [...others, offer] : [offer, ...others]));
      if (M.screen?.el === el && focused) M.focus([...choices.children].find(b => b.dataset.screen === focused && !b.disabled) || choices.querySelector('[data-default]'), false);
    };
    onRoom(this.room);
    return { el, onRoom, screenError, onClose: () => clearTimeout(timer) };
  }

  /** Both kinds of room share the same address, QR zoom, and share sheet. */
  invitation(room) {
    const M = this.menus, code = room.code;
    const share = M.btn('Share link', async () => {
      const unsent = inviting(), i = newCode(), url = coded(roomUrl(code) + (locale === 'en' ? '' : '?hl=' + locale), i);   // each tap's link has a code of its own: who opened which
      if (P.has('share')) {   // inside an app: its own share sheet
        // no words beside the link: its card says who invites and the code, and so does the address where no card is shown
        const r = this.room || room, thumb = room.public || room.watching ? null : await api(`/r/${code}.jpg?hl=${locale}`, { signal: AbortSignal.timeout(3000) }).then(x => (x.ok ? x.blob() : null)).catch(() => null);
        const how = await P.share({ title: room.public ? translate('Join a public race in Billionaire Kart') : r.unified ? translate('Join {room} in Billionaire Kart', { room: roomTitle(this, r) }) : room.watching ? translate('Join room {code} in Billionaire Kart', { code }) : translate('{name} wants to race you', { name: this.nameOf(this.you, r) }), url, thumb, anchor: share });
        track('invite', { room: code, code: i || undefined, how: ['shared', 'copied'].includes(how) ? how : 'cancelled', via: how === 'shared' ? P.sharedWith : undefined, members: room.members.length });
        if (!['shared', 'copied', 'menu'].includes(how)) unsent();
        if (how === 'copied') say('Link copied'); else if (how !== 'shared' && how !== 'cancelled') say('Try again');
        return;
      }
      if (navigator.share) {
        let how = 'shared';
        try { await navigator.share({ url }); } catch (e) { how = 'cancelled'; unsent(); if (e.name !== 'AbortError') say('Try again'); }
        track('invite', { room: code, code: i || undefined, how, members: room.members.length });
        return;
      }
      let copied = true;
      try { await navigator.clipboard.writeText(url); } catch {
        const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = url; document.body.appendChild(ta); ta.select();
        try { copied = document.execCommand('copy'); } catch { copied = false; } ta.remove();
      }
      if (copied) track('invite', { room: code, code: i || undefined, how: 'copied', members: room.members.length }); else unsent();
      say(copied ? 'Link copied' : 'Try again');
    }, { cls: 'small', command: 'shareRoom' }), say = (text, b = share, word = 'Share link') => { const l = b.querySelector('.btn-label'); l.textContent = text; clearTimeout(b.t); b.t = setTimeout(() => { l.textContent = word; }, 2000); };
    /* the code as a QR code, for a friend in the same room to scan from the join screen (or their camera app);
       a tap shows it big, for scanning from across the table */
    const qr = h('button', { class: 'ol-qr', 'data-command': 'qr', 'data-f': true, 'aria-label': 'Show the QR code bigger', onclick: () => setBig(true) });
    const big = h('button', { class: 'ol-qr-big qr-big', hidden: true, 'data-back': true, 'aria-label': 'Close', onclick: () => setBig(false) }, h('span', { class: 'ol-qr-img qr-big-img' }), h('span', { class: 'qr-big-code' }, code));
    const setBig = on => { big.hidden = !on; if (on) inviting(); M.focus(on ? big : qr, false); };
    this.qr.then(encode => {
      if (!encode) { qr.hidden = true; return; }
      const screen = room.unified ? this.mine(room)?.screenHint || this.mine(room)?.label : null;
      qr.refreshCode = () => {
        const svg = qrSvg(encode, code, this._qrCode(code), screen);
        qr.innerHTML = svg; big.firstChild.innerHTML = svg;
      };
      qr.refreshCode();
    });
    return { share, say, qr, big, setBig };
  }

  inviteWays(code, share, say) {
    const M = this.menus;
    /* inside an app: its own ways to invite (Game Center friends, SharePlay, Steam), one button for each */
    const ways = h('div', { style: 'display:contents' }), drawWays = () => {
      const had = ways.contains(M.focusEl);
      ways.replaceChildren(...invites().map(({ kind, label }) => {
        const b = M.btn(label, async () => {
          const unsent = inviting(), how = await openInvite(kind, b);
          if (!['sent', 'menu'].includes(how)) unsent();
          track('invite', { room: code, how: how === 'sent' ? 'shared' : how === 'menu' ? 'menu' : 'cancelled', via: kind, members: this.room?.members.length });
          if (how === 'failed') say('Try again', b, label);
        }, { cls: 'small', command: kind === 'steam' ? 'steamInvite' : kind === 'gamecenter' ? 'gcInvite' : null });
        return b;
      }));
      if (had) M.focus(ways.querySelector('[data-f]') || share, false);
    };
    drawWays();
    const offWays = onInvites(drawWays);
    return { ways, offWays };
  }

  cupKey(room) {
    return `${room.code}:${room.cupState.tracks.join()}:${room.last.trackId}`;
  }

  // Keep the final standings up until Done, even as the room reconnects.
  cupFinish(room) {
    const cs = room.cupState, totals = cs.totals || {}, key = this.cupKey(room);
    const humans = new Map(listOf(room.last.results).filter(r => r.member).map(r => [r.racer, r.member]));
    const results = cupOrder(totals, cs.places || {}).map((id, i) => {
      const racer = RACER_BY_ID[id], who = humans.get(id);
      const tag = room.unified ? driverTag(this, room, room.members.find(m => m.id === who)) : !room.watching && who === this.you ? 'You' : '';
      return { racer, rank:i + 1, points:totals[id], places:cs.places?.[id], name:who ? this.nameOf(who, room) : translate(racer?.name) || id,
        alias:who && translate(racer?.name), tag, isPlayer:!!tag, color:this.colorOf(who, room) };
    });
    const done = this.menus.btn('Done', () => { this.standingsSeen = key; this.route(this.room); }, { cls:'go', def:true });
    const ended = cs.ended && ['Everyone else left', translate('Ended after race {race} of {total}', { race: cs.index + 1, total: cs.tracks.length })];
    const screen = finishScreen(this.menus, { results, final:true, online:true, cup:CUP_BY_ID[room.rules.cup],
      track:TRACK_BY_ID[room.last.trackId], ended, buttons:[done] });
    return { ...screen, onBack:() => { done.click(); return false; } };
  }

  s_onlineRoom() {
    const M = this.menus, room = this.room;
    if (!room) return this.s_online();
    const code = room.code;
    const { share, say, qr, big, setBig } = this.invitation(room);
    const { ways, offWays } = this.inviteWays(code, share, say);
    const list = this.memberList({ changeRacer: true }), members = list.el;
    /* alone in the room: the way into a friend's instead, gone as soon as anyone joins */
    const scanInstead = M.btn('Scan their code', () => M.open('onlineJoin', { scan: true }), { cls: 'small', icon: h('span', { html: CAMERA_SVG }) });
    scanInstead.hidden = !hasCamera();
    const instead = h('div', { class: 'panel ol-instead' }, h('h3', {}, 'Joining a friend?'),
      h('div', { class: 'ol-instead-btns' }, scanInstead, M.btn('Type their code', () => M.open('onlineJoin'), { cls: 'small' })));
    // the grid: your code and, while you are alone, the way into a friend's room beside it; who is here below
    // on a TV there is nothing to share from: the code and a larger QR code, for the phones in the room
    const tv = P.form === 'tv';
    const watch = M.btn('Watch only', () => this.watch(code), { cls: 'small', command: 'watchOnly' });
    const grid = h('div', { class: 'ol-room' },
      h('div', { class: 'panel ol-code-card' + (tv ? ' tv' : '') }, qr, h('div', { class: 'ol-code-side' }, h('div', { class: 'ol-code', 'aria-label': translate('Room code {code}', { code: code.split('').join(' ') }) }, code), !tv && share, ways, watch)),
      instead, members);
    const rules = h('span', { class: 'ol-line' });
    const display = this.screenButton();
    const rulesBtn = M.btn('Change rules', () => M.open('onlineRules'), { cls: 'small', command: 'rules' });
    const foot = h('div', { class: 'foot ol-foot' });
    const start = M.btn('Start', () => this.conn.send({ t: 'start' }), { cls: 'go', command: 'start' }), startLabel = start.querySelector('.btn-label');
    const tip = this.raceTip();
    let footShown;   // the line in place of Start, null for Start itself
    const update = r => {
      const racing = r.phase === 'race';
      list.update(r);
      instead.hidden = r.members.length > 1; grid.classList.toggle('alone', r.members.length < 2); members.classList.toggle('many', r.members.length > 4);
      rules.textContent = rulesLine(r.rules);
      rulesBtn.hidden = racing; watch.hidden = racing; display.update(r);
      tip.el.hidden = racing || r.members.length > 1;
      // alone, the next step is to share the code: a Start there would read as what opens the room to friends
      const alone = r.members.filter(m => m.connected).length < 2, ready = !alone && r.members.every(m => !m.connected || m.racer);
      start.disabled = !ready; startLabel.textContent = ready ? 'Start' : 'Waiting for everyone to pick a racer';
      share.toggleAttribute('data-default', alone);
      start.toggleAttribute('data-default', ready);
      const wait = racing ? WATCHING : alone ? 'Waiting for friends to join.' : null;
      if (footShown !== wait) {
        const had = M.focusEl && foot.contains(M.focusEl);
        foot.replaceChildren(wait ? h('p', { class: 'ol-wait' }, wait) : start);
        footShown = wait; if ((had && !wait) || (ready && !M.focusEl)) M.focus(start, false);
      }
      // (never while the player types their name)
      const typing = document.activeElement?.tagName === 'INPUT' && members.contains(document.activeElement);
      if (!typing && (M.focusEl?.disabled || (M.focusEl && (!M.focusEl.isConnected || M.focusEl.offsetParent === null) && M.focusEl !== big))) M.focus(M.screen?.el.querySelector('[data-f]:not(.back):not(:disabled)'), false);
    };
    const head = M.header('Race with Friends', 'Scan to join as a racer. Up to eight can race.');
    this.placePill(head);
    head.append(display.button);
    const el = h('div', {}, head,
      grid, h('div', { class: 'ol-spare' }, tip.el),
      h('div', { class: 'ol-bottom' }, h('div', { class: 'ol-rules-line' }, rules, rulesBtn), foot), big);
    update(room);
    return { el, onRoom: update, onError: msg => say(msg, watch, 'Watch only'), onClose: () => { this.placePill(); offWays(); list.done(); tip.close(); }, onBack: () => { if (!big.hidden) { setBig(false); return false; } this.leaveRoom(); } };
  }

  /** Leave time to read each tip. The vote clock gets the last few seconds to itself. */
  raceTip() {
    const el = h('div', { class: 'panel ol-tip' });
    const copy = (title, text) => h('div', {}, h('h3', {}, title), h('p', {}, text));
    const drifts = () => primaryInput() !== 'touch' || this.app.save.settings.touchHandling !== 'grip';
    const fitting = () => { let next = nextTip(); while (DRIFT_TIPS.includes(next) && !drifts()) next = nextTip(); return next; };
    let alone = false, joking = false, tip = fitting();
    const draw = () => {
      el.classList.toggle('ol-joke', joking);
      if (joking) {
        el.replaceChildren(copy(...soloJoke()));
        return;
      }
      const [item, title, text] = tip;
      const art = item ? h('img', { alt: '', src: itemIcon(item) }) : icon('wheel');
      el.replaceChildren(art, copy(title, text));
    };
    draw();
    const timer = setInterval(() => {
      if (document.hidden || !el.offsetWidth || (this.room?.until && this.room.until - this.now() <= 3000)) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      joking = alone && !joking && this.conn?.ready && !this.bye;
      if (!joking) tip = fitting();
      draw();
    }, 8000);
    const setAlone = value => {
      alone = value;
      if (!alone && joking) { joking = false; draw(); }
    };
    return { el, setAlone, close: () => clearInterval(timer) };
  }

  /** A public room waits for company, then counts down to the vote on the server's clock. */
  s_onlinePublic() {
    const M = this.menus, room = this.room;
    if (!room) return this.s_online();
    const head = M.header('Public race', translate('{cc}cc · AI racers fill open seats · Your valuation is on the line.', { cc: room.rules.cc }));
    this.placePill(head);
    const list = this.memberList({ valuation: true, changeRacer: true });
    const { share, qr, big, setBig } = this.invitation(room);
    share.classList.add('go');
    const invite = h('div', { class: 'panel ol-code-card ol-invite' }, qr, h('div', { class: 'ol-code-side' },
      h('h3', {}, 'Invite a friend'), h('div', { class: 'ol-code' }, room.code), P.form !== 'tv' && share));
    const status = h('p', { class: 'ol-activity' }), title = h('h2'), detail = h('p');
    const count = h('span', { class: 'ol-count', role: 'timer', 'aria-label': 'Time until the track vote' });
    const waitLabel = h('span'), wait = h('p', { class: 'ol-estimate' }, icon('clock'), waitLabel);
    const banner = h('div', { class: 'panel ol-match' }, status,
      h('div', { class: 'ol-deadline' }, title, count), wait, detail);
    const tip = this.raceTip();
    const lobby = h('div', { class: 'ol-lobby' }, h('div', { class: 'ol-search' }, banner, invite), list.el, tip.el);
    const el = h('div', {}, head, lobby, big);
    const tick = () => {
      const r = this.room;
      const timed = r?.phase === 'lobby' && r.until != null;
      const time = timed && !lobby.classList.contains('full') ? (!this.bye && this.conn?.ready ? clockText(r.until - this.now()) : '–:––') : '';
      if (count.textContent !== time) count.textContent = time;
      // Don't invite opening a picker with only a couple of seconds left. Keep its space until the vote.
      const closing = lobby.classList.contains('full') || (timed && r.until - this.now() <= 3000);
      const actions = list.el.querySelector('.mine .ol-acts');
      if (actions && actions.classList.contains('closing') !== closing) {
        if (closing && actions.contains(M.focusEl)) M.focus(null, false);
        actions.classList.toggle('closing', closing);
        for (const button of actions.querySelectorAll('button')) {
          button.disabled = closing;
          button.toggleAttribute('data-default', !closing && button === actions.lastElementChild);
        }
      }
    };
    const onPresence = () => {
      // A room can update just before the next head count. Never show "only you" above two names.
      const r = this.room, p = this.presence;
      if (!r) return;
      const here = r.members.filter(m => m.connected).length;
      const total = p && p.online + 1 >= here ? ' · ' + translate('{count} online', { count: p.online + 1 }) : '';
      status.textContent = here > 1 ? translate('{here} of {capacity} here', { here, capacity: r.capacity || 8 }) + total : activity(p, true) || 'Looking for players…';
      wait.hidden = r.phase !== 'lobby' || r.until != null || !p?.online;
      if (!wait.hidden) waitLabel.textContent = typicalWait(p) || 'No wait estimate yet';
    };
    const update = r => {
      list.update(r);
      const racing = r.phase === 'race', timed = !racing && r.until != null;
      const many = r.members.length > 4;
      list.el.classList.toggle('many', many);
      lobby.classList.toggle('crowded', r.members.length > 2);
      const spaces = Math.max(0, (r.capacity || 8) - r.members.length);
      const full = !racing && !spaces && r.members.every(m => m.connected);
      lobby.classList.toggle('full', full);
      invite.hidden = racing || !spaces;
      tip.el.hidden = racing || r.members.length > 2;
      tip.setAlone(r.phase === 'lobby' && !r.watching && !timed && r.members.length === 1);
      if (invite.hidden && !big.hidden) setBig(false);
      if (invite.hidden && invite.contains(M.focusEl)) M.focus(list.el.querySelector('.mine .btn:enabled'), false);
      status.hidden = racing;
      title.textContent = racing ? 'Race in progress' : full ? 'Grid full' : timed ? 'Track vote in' : 'Waiting for a rival';
      detail.textContent = racing ? 'You’re in the next race.' : full ? 'Track voting opens now.' :
        !timed ? 'The vote countdown starts when a second player joins.' :
        spaces ? translate(spaces === 1 ? '{count} seat open until the vote.' : '{count} seats open until the vote.', { count: spaces }) : 'Holding seats for returning players.';
      onPresence(); tick();
    };
    title.setAttribute('role', 'status');
    update(room);
    const timer = setInterval(tick, 250);
    return { el, onRoom: update, onPresence, onClose: () => { this.placePill(); clearInterval(timer); tip.close(); },
      onBack: () => { if (!big.hidden) { setBig(false); return false; } this.leaveRoom(); } };
  }

  /** The racer select, reused: other members' racers wear their color and cannot be chosen. */
  s_onlineRacers({ at = null }) {
    const M = this.menus, room = this.room;
    const taken = r => { const t = {}; for (const m of r?.members || []) if (m.racer && m.id !== this.you) t[m.racer] = this.colorOf(m.id, r); return t; };
    const takenBy = taken(room), key = JSON.stringify(takenBy);
    if (!this.app.flow?.racers) this.app.flow = { mode: 'online', players: 1, racers: [], devices: ['any'] };
    const def = M.s_racers({ player: 0, takenBy, title: 'Pick your racer', current: at || this.mine(room)?.racer, onChoose: r => this.chooseRacer(r) });
    def.el.classList.add('screen-racers');
    // somebody else took a racer or gave one up: the same screen again, still on the racer that was being looked at
    const tiles = [...def.el.querySelectorAll('.racer-tile')];
    def.onRoom = r => { if (JSON.stringify(taken(r)) !== key) M.open('onlineRacers', { at: RACERS[tiles.findIndex(t => t.classList.contains('sel'))]?.id }, { replace: true }); };
    if (this.asking || room?.public) {
      def.onClose = this.pickerStatus(def.el.querySelector('.menu-head'));
      if (this.asking) def.onBack = () => { this.doneAsking(); return false; };
    }
    return def;
  }

  /** Shared rules: every change goes to the server at once. */
  s_onlineRules() {
    const M = this.menus;
    const R = () => this.room?.rules || {};
    const send = patch => {
      if (!this.room) return;
      const rules = { ...R(), ...patch };
      if (rules.mode === 'cup' && !rules.cup) rules.cup = CUPS[0].id;
      if (rules.mode !== 'cup') rules.cup = null;
      if ('mode' in patch) patch.cup = rules.cup;
      this.room.rules = rules;
      this.chosen.rules = { patch: { ...this.chosen.rules?.patch, ...patch }, code: this.room.code, at: performance.now() };
      mark();
      this.conn.send({ t: 'rules', rules: patch });
    };
    const choices = (list, apply) => list.map(([value, label]) =>
      [value, h('button', { class: 'chip', 'data-f': true, onclick: () => apply(value) }, label)]);
    const buttons = list => list.map(([, button]) => button);
    const modeChips = choices([['single', 'Single races'], ['cup', 'Cup']], mode => send({ mode }));
    const cupCards = CUPS.map(cup => [cup.id, h('button', { class: 'card cup ol-cup', 'data-f': true,
      style: `--cc:${hex(cup.color)}`, onclick: () => send({ mode: 'cup', cup: cup.id }) },
      h('img', { class: 'cup-emblem', src: cup.emblem, alt: '' }), h('h2', {}, cup.name))]);
    const route = h('p', { class: 'cup-route', 'aria-live': 'polite' });
    const ccCards = CC_LIST.map(cc => [cc, engineCard(cc, () => send({ cc }))]);
    const cpuChips = choices([[true, 'On'], [false, 'Off']], cpus => send({ cpus }));
    const lvChips = choices(LEVELS, level => send({ level }));
    const nearChips = choices([[true, 'Nearby and invited'], [false, 'Invited only']], value => { this.near.shows = value; send({ nearby: value }); });
    const group = (title, list, cls = 'chips') => h('div', { class: cls, role: 'group', 'aria-label': title }, buttons(list));
    const cupsBox = h('div', { class: 'cup-choice' }, group('Cup', cupCards, 'ol-cups'), route);
    const lvBox = group('AI difficulty', lvChips, 'chips lv');
    const nearHint = h('p');
    const mark = () => {
      const r = R();
      for (const [list, value] of [[modeChips, r.mode], [cupCards, r.cup], [ccCards, r.cc], [cpuChips, r.cpus],
        [lvChips, r.level], [nearChips, r.nearby ?? this.near.shows]]) {
        for (const [id, button] of list) selected(button, value === id);
      }
      if (route.dataset.cup !== r.cup && CUP_BY_ID[r.cup]) {
        route.dataset.cup = r.cup;
        route.replaceChildren(...CUP_BY_ID[r.cup].tracks.map(id => h('span', {}, TRACK_BY_ID[id]?.name)));
      }
      nearHint.textContent = (r.nearby ?? this.near.shows) ? 'Players on your network can find this room.' : 'Friends need your room code or link.';
      cupsBox.hidden = r.mode !== 'cup'; lvBox.hidden = !r.cpus;
      if (M.focusEl && M.focusEl.offsetParent === null) M.focus(modeChips[r.mode === 'cup' ? 1 : 0][1], false);
    };
    const el = h('div', {}, M.header('Rules'),
      h('div', { class: 'ol-rules' },
        h('div', { class: 'rule-column' },
          h('section', {}, h('div', { class: 'format-row' }, sectionTitle('flag', 'Format'), group('Format', modeChips)), cupsBox),
          h('section', {}, sectionTitle('people', 'Who can join'), group('Who can join', nearChips), nearHint)),
        h('div', { class: 'rule-column' },
          h('section', {}, sectionTitle('speed', 'Engine class'), group('Engine class', ccCards, 'cards ol-cc')),
          h('section', {}, h('div', { class: 'cpu-row' }, sectionTitle('cpu', 'AI racers'), group('AI racers', cpuChips)), lvBox),
          M.btn('Done', () => M.back(), { cls: 'go', back: true }))));
    mark();
    modeChips[R().mode === 'cup' ? 1 : 0][1].dataset.default = '';
    return { el, onRoom: mark };
  }

  /** Track pick: everyone's picks as color chips on the cards, a countdown, then the roulette. */
  sharedTracks() {
    const M=this.menus, room=this.room;
    const shared=M.s_tracks(), grid=shared.el.querySelectorAll('.card.track'), head=shared.el.querySelector('.menu-head p');
    shared.el.classList.add('screen-tracks','pr-shared');
    const prior=room.highlight || this.app.save.data.last.track;
    let moving=false;
    const mark = id => {
      const b=grid[TRACKS.findIndex(t=>t.id===id)];
      if (!b || b===M.focusEl) return;
      this.room.highlight=id; moving=true; M.focus(b,false); moving=false;
    };
    grid.forEach((b,i)=>{
      b.toggleAttribute('data-default',TRACKS[i].id===prior);
      b.addEventListener('menufocus',()=>{
        head.textContent=drivers(this.room).length>1 ? 'Anyone here can pick the track.' : TRACKS[i].tagline;
        if(!moving && this.room.phase==='track' && this.room.highlight!==TRACKS[i].id) {
          this.room.highlight=TRACKS[i].id;
          this.conn.send({t:'highlight',id:TRACKS[i].id});
        }
      });
    });
    return {el:shared.el,highlight:mark,onRoom:r=>{if(multiScreen(r)) this.show('onlineTrack'); else refreshPeople(M,shared.el);},
      onBack:()=>{this.conn.send({t:'back'});return false;}};
  }

  s_onlineTrack() {
    const M = this.menus, room = this.room;
    if (!room) return this.s_online();
    if (room.unified && !multiScreen(room)) return this.sharedTracks();
    const locals = r => drivers(r).filter(m => localSeat(this,m));
    const turn = r => locals(r).find(m => !m.track) || locals(r).at(-1);
    const pub = room.public, line = 'Each vote gives its track one chance in the roulette.';
    const head = M.header('Vote for a track', line), sub = head.querySelector('p');
    this.placePill(head);
    this.placeNote(sub.parentElement);
    const count = h('div', { class: 'ol-count', 'aria-live': 'off' });
    head.appendChild(count);
    const ids = pub ? (room.offer || []).filter(id => TRACK_BY_ID[id]) : TRACKS.map(t => t.id);
    const cards = new Map();
    let rolling = false;
    const pick = id => {
      if (rolling) return;
      if (room.unified) {
        const p=turn(this.room);
        if (!p || p.track) return;
        p.track=id; mark(this.room); tick();
        this.conn.send({t:'track',pick:'vote',id,local:p.local || undefined}); return;
      }
      const me = this.mine(), was = me?.track; if (me) me.track = id; this.chosen.track = { id, was, code: this.room.code, at: performance.now() }; mark(this.room); tick(); this.conn.send({ t: 'track', id }); };
    const card = (id, name, { kids, ...thumb }) => {
      const dots = h('span', { class: 'ol-dots' });
      const b = h('button', { class: 'card track', 'data-f': true, onclick: () => pick(id) }, h('div', thumb, kids, dots), h('h2', {}, name));
      cards.set(id, { b, dots }); return b;
    };
    const list = ids.map(id => { const t = TRACK_BY_ID[id]; return card(id, t.name, { class: 'track-thumb', kids: [trackPicture(t), !t.thumb && h('span', {}, t.name[0])] }); });
    list.push(card('random', 'Random', { class: 'track-thumb ol-random', kids: [h('b', {}, '?'), h('small', {}, 'Let the market decide.')] }));
    const grid = h('div', { class: 'cards tracks ' + (pub ? 'ol-vote' : 'many ol-all') }, list);
    if (room.unified) grid.classList.add('pr-vote');
    const progress = room.unified ? voteProgress(this, grid, head.querySelector('h1')) : null;
    const mark = r => {
      const me = r.unified ? turn(r) : this.mine(r);
      for (const [id, { b, dots }] of cards) {
        dots.replaceChildren(...r.members.filter(m => m.connected && m.track === id).map(m => {
          const face = r.unified && RACER_BY_ID[m.racer];
          return h('i', {style:'--pc:' + this.colorOf(m.id,r)}, face &&
            h('img', {src:face.portrait, alt:'', title:this.nameOf(m.id,r)}));
        }));
        selected(b, me?.track === id);
      }
    };
    const tick = () => {
      const r = this.room, left = !rolling && !this.bye && r?.phase === 'track' && r.until ? r.until - this.now() : null;
      // Friends can browse at their own pace. The room starts its clock on
      // the first ballot, but only the last 20 seconds need a countdown.
      count.textContent = left == null || (r.unified && left > 20000) ? '' : clockText(left);
      const p = r?.unified && turn(r);
      const late = left != null && left < LATE_MS && !(r?.unified ? p?.track : this.mine(r)?.track);
      let text = late ? 'You haven’t picked yet.' : line;
      if (r?.unified) {
        text = rolling ? 'Each pick gets one chance.' : progress.update(r, p, left);
      }
      if (sub.textContent !== text) { sub.style.minHeight = late ? sub.offsetHeight + 'px' : ''; sub.textContent = text; }   // the shorter line takes the same room: no card moves under a finger
      head.classList.toggle('ol-late', late);
    };
    mark(room); tick();
    const timer = setInterval(tick, 250);
    const mineNow = this.mine(room)?.track;
    if (mineNow && cards.has(mineNow)) cards.get(mineNow).b.dataset.default = '';
    let hopT = null;
    // The server draws the ballot and resolves Random. Animate those two
    // decisions separately, even if someone also voted for the final course.
    const roulette = (r, done) => {
      rolling = true;
      clearInterval(timer);
      progress?.close();
      mark(r);
      const heading = head.querySelector('h1');
      heading.textContent = 'Track draw';
      sub.textContent = 'Each pick gets one chance.';
      count.textContent = '';
      grid.inert = true;
      grid.classList.add('ol-rolling');
      M.focus(null, false);
      const random = cards.get('random'), win = cards.get(r.race.trackId) || random;
      const courses = [...cards.values()].filter(card => card !== random);
      const tickets = [...cards.values()].flatMap(({ b, dots }) => [...dots.children].map(dot => ({ b, dot })));
      const surprise = win !== random && random.dots.childElementCount &&
        (r.race.randomPick ?? !win.dots.childElementCount);
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      for (const { b, dots } of cards.values()) {
        selected(b, false);
        b.classList.toggle('ol-out', tickets.length > 0 && !dots.childElementCount);
      }
      let lit;
      const light = card => {
        lit?.b.classList.remove('ol-hop');
        lit?.dot?.classList.remove('ol-ballot');
        lit = card;
        card.b.classList.add('ol-hop');
        card.dot?.classList.add('ol-ballot');
      };
      const finish = () => {
        light(win);
        win.b.classList.add('ol-won');
        sub.textContent = TRACK_BY_ID[r.race.trackId]?.name || 'Random';
        this.app.audio?.ui('select');
        hopT = setTimeout(done, 800);
      };
      // Stop one step before the target so the last hop is the reveal.
      const spin = (pool, target, steps, next) => {
        if (reduced || pool.length < 2) {
          light(target);
          hopT = setTimeout(next, 550);
          return;
        }
        let i = 0;
        const start = pool.indexOf(target) + pool.length - (steps % pool.length);
        const hop = () => {
          if (i === steps) return next();
          light(pool[(start + i) % pool.length]);
          this.app.audio?.ui('move');
          hopT = setTimeout(hop, 54 + 143 * (i++ / steps) ** 2);
        };
        hop();
      };
      const land = () => {
        if (!surprise) return finish();
        light(random);
        random.b.classList.add('ol-mystery');
        heading.textContent = 'Random!';
        sub.textContent = 'Which track?';
        this.app.audio?.ui('start');
        hopT = setTimeout(() => {
          random.b.classList.remove('ol-mystery');
          random.b.classList.add('ol-out');
          for (const { b } of courses) b.classList.remove('ol-out');
          spin(courses, win, 9, finish);
        }, 590);
      };
      const pool = tickets.length ? tickets : courses;
      const target = pool.find(card => card.b === (surprise ? random : win).b);
      if (!target) return finish();
      spin(pool, target, surprise ? 10 : 19, land);
    };
    const el = h('div', {}, head, grid, progress && progress.el);
    const onRoom = r => {
      if (rolling) return;
      if (r.unified && !multiScreen(r)) { this.show('onlineTrack'); return; }
      mark(r); tick();
    };
    return { el, noteAt: sub.parentElement, onRoom, roulette, onOpen:tick, onClose: () => { progress?.close(); this.placePill(); clearInterval(timer); clearTimeout(hopT); }, onBack: () => { if (rolling) return false; if (room.unified) { this.conn.send({t:'back'}); return false; } this.leaveRoom(); } };
  }

  /** Results: the server's finishing order; in a public room, everyone's valuation change and your own card. */
  s_onlineResults() {
    const M = this.menus, room = this.room, last = room?.last;
    if (!last) return this.s_online();
    const pub = room.public, cs = room.cupState, inCup = room.rules.mode === 'cup' && !!cs, track = TRACK_BY_ID[last.trackId];
    const results = listOf(last.results).sort((a, b) => a.rank - b.rank);
    const rows = results.map((r, i) => {
      const racer = RACER_BY_ID[r.racer];
      const tag = room.unified ? driverTag(this, room, room.members.find(m => m.id === r.member))
        : !room.watching && r.member && r.member === this.you ? 'you' : '';
      const me = !!tag;
      const name = translate(racer?.name) || r.racer, who = r.member ? this.nameOf(r.member, room) : 'AI', [first, second] = r.member && !pub ? [who, name] : [name, who];   // friends by their own name first
      const delta = pub && r.member && r.before != null && r.after != null ? r.after - r.before : null;
      return { ...r, racer, name:first, alias:second, tag, isPlayer:me, color:this.colorOf(r.member, room),
        estimated:r.estimated || r.time == null, delta, change:delta == null ? '' : fmtMoneyChange(delta) };
    });
    const mine = !room.watching && results.find(r => r.member === this.you);
    let card = null;
    if (pub && mine && mine.after != null) {
      const before = mine.before ?? mine.after, after = mine.after, t = tierOf(after), was = tierOf(before), d = after - before;
      card = h('div', { class: 'ol-val' },
        h('span', { class: 'trial-caption' }, 'Your valuation'),
        h('strong', {}, fmtMoney(after)),
        h('span', { class: 'ol-change' + (d > 0 ? ' up' : d < 0 ? ' down' : '') }, fmtMoneyChange(d)),
        t.index !== was.index && h('span', { class: 'ol-round' + (t.index < was.index ? ' down' : '') }, translate(t.index > was.index ? 'New round: {tier}' : 'Down round: {tier}', { tier: translate(t.name) })),
        h('span', { class: 'ol-tiername' }, t.name), h('span', { class: 'ol-tierline' }, t.line),
        h('span', { class: 'ol-bar', role: 'img', 'aria-label': t.next ? translate('Progress to {tier}', { tier: translate(t.next.name) }) : 'Top tier' }, h('i', { style: `--p:${Math.round(t.progress * 100)}%` })));
    }
    const lastOfCup = inCup && cs.index >= cs.tracks.length - 1;
    const next = M.btn(room.watching ? 'Race next' : lastOfCup ? 'See final standings' : 'Next race', () => {
      if (room.watching) { if(room.unified) this.preview(room.code); else this.join(room.code); return; }
      if (room.unified) { this.conn.send({t:'ready'}); return; }
      if (this.mine()?.ready) return; this.conn.send({ t: 'ready' }); const me = this.mine(); if (me) me.ready = true; update(this.room); }, { cls: 'go', def: true, sub: '0:00', command: room.watching ? 'takeSeat' : lastOfCup ? 'standings' : 'next' });
    const display = this.screenButton();
    const nextLabel = next.querySelector('.btn-label'), nextSub = next.querySelector('.btn-sub');
    nextSub.hidden = true;
    const leave = M.btn(room.watching ? 'Stop watching' : 'Leave', () => this.leaveRace(), { command: 'leaveRoom' });
    const update = r => {
      display.update(r);
      if (r.watching) {
        next.hidden = r.unified ? noSeat(r) : r.full ?? r.members.length >= (r.capacity || 8);
        next.toggleAttribute('data-default', !next.hidden);
        leave.toggleAttribute('data-default', next.hidden);
        if (next.hidden && M.focusEl === next) M.focus(leave, false);
        return;
      }
      const ready = !!this.mine(r)?.ready;
      // pressed: it looks and reads as waiting but keeps the focus, so a second press does nothing (never Leave)
      if (ready && nextSub.hidden) { next.setAttribute('aria-disabled', 'true'); nextLabel.textContent = 'Waiting for the others'; nextSub.hidden = false; }
      tick();
    };
    const tick = () => { const r = this.room; if (!nextSub.hidden) nextSub.textContent = !this.bye && r?.phase === 'results' && r.until ? clockText(r.until - this.now()) : ''; };
    const timer = setInterval(tick, 250);
    const screen = finishScreen(M, { results:rows, track, online:true, pub, watching:room.watching, card,
      cup:CUP_BY_ID[room.rules.cup], gp:inCup && { index:cs.index, count:cs.tracks.length, totals:cs.totals },
      buttons:[next, display.button, leave] });
    const { el, panel } = screen;
    const finish = room.unified && !room.watching ? privateFinish(this,panel,leave,next) : null;
    const refresh = r => { if (finish) finish(r); else update(r); };
    refresh(room); this.placeNote(panel);
    return { ...screen, noteAt: panel.querySelector('.finish-board') || panel, onRoom: refresh, onError: msg => { nextLabel.textContent = msg; }, onClose: () => { clearInterval(timer); screen.onClose(); }, onBack: () => false };
  }

  /** Rich List: everyone who has raced in public, by valuation, or by this week's gain. */
  s_onlineBoard() {
    const M = this.menus;
    let board = 'all', seq = 0, timer;
    const list = h('div', { class: 'res-table' }), meSlot = h('div', { class: 'ol-board-me' });
    const row = (r, me) => {
      const t = tierOf(r.current ?? r.valuation);
      return h('div', { class: 'res-row ol-brow' + (me ? ' me' : '') }, h('b', { class: 'res-rank' }, r.rank != null ? String(r.rank) : '–'),
        h('span', { class: 'res-name' }, handleName(r.handle), h('small', {}, t.name)),
        h('span', { class: 'res-total' }, board === 'week' ? fmtMoneyChange(r.valuation) : fmtMoney(r.valuation)));
    };
    const load = async () => {
      const n = ++seq;
      for (const [id, b] of chips) { b.classList.toggle('sel', id === board); b.setAttribute('aria-pressed', String(id === board)); }
      const active = chips.find(([id]) => id === board)[1], retry = list.contains(M.focusEl);
      if (retry) M.focus(active, false);
      const line = h('p', { class: 'ol-line' });
      list.replaceChildren(h('div', { class: 'ol-state ol-counting' },
        h('h3', { role: 'status' }, board === 'week' ? 'Loading this week’s gains…' : 'Loading all-time rankings…'), line));
      meSlot.replaceChildren();
      clearTimeout(timer);
      const quip = () => {
        if (!document.hidden) line.textContent = boardLine[board]();
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) timer = setTimeout(quip, 4200);
      };
      timer = setTimeout(quip, 2000);
      let data;
      try { const res = await api(`/api/leaderboard?board=${board}&limit=50`, { signal: AbortSignal.timeout(ASK_MS) }); if (!res.ok) throw 0; data = await res.json(); if (!Array.isArray(data?.rows)) throw 0; }
      catch {
        if (n !== seq) return;
        const again = M.btn('Try again', load, { cls: 'small' });
        list.replaceChildren(h('div', { class: 'ol-state' }, h('p', { class: 'ol-line' }, 'Rich List unavailable. The books are cooked.'), again));
        if (retry && M.focusEl === active) M.focus(again, false);
        return;
      } finally { if (n === seq) clearTimeout(timer); }
      if (n !== seq) return;
      const rows = listOf(data.rows).filter(r => Number.isFinite(r.valuation));
      list.replaceChildren(...(rows.length ? rows.map(r => row(r, r.me)) : [h('p', { class: 'ol-line' }, board === 'week' ? 'No rankings this week. First place is up for grabs.' : 'No rankings yet. You could be the entire Rich List.')]));
      const listed = rows.some(r => r.me);
      meSlot.replaceChildren(...(!listed && Number.isFinite(data.me?.valuation) && this.me ? [row({ rank: data.me.rank, handle: this.me.handle, valuation: data.me.valuation, current: this.me.rating?.valuation }, true)] : []));
      M.screen?._scrollCheck?.();
    };
    const chips = [['all', 'All time'], ['week', 'This week']].map(([id, label]) => [id, h('button', { class: 'chip', 'data-f': true, 'data-default': id === 'all', onclick: () => { if (board !== id) { board = id; load(); } } }, label)]);
    load();
    const el = h('div', {}, M.header('Rich List'), h('div', { class: 'chips' }, chips.map(([, b]) => b)), h('div', { class: 'panel ol-board' }, list), meSlot);
    return { el, onClose: () => { ++seq; clearTimeout(timer); } };
  }

  /** The pause menu online: the race goes on (nobody else stops, and a stand-in drives this player's kart), so it offers only Resume, Options, and Leave race. */
  s_onlinePause() {
    const M = this.menus, A = this.app, lost = A.padNotice(), room = this.room;
    const def = TRACK_BY_ID[A.session?.config?.trackId];
    const driving = A.session?.race.players.some(k => !k.finished);   // the race goes on behind the menu, with a stand-in at the wheel
    const viewer = !A.session?.race.players.length && !this.mine()?.displayOnly;
    const leave = M.btn(viewer ? 'Stop watching' : 'Leave race', () => this.leaveRace(), { cls: 'danger', sub: room?.public && driving ? 'Leaving counts as last place.' : null });
    const el = h('div', { class: 'screen-pause' }, h('div', { class: 'panel narrow' + (lost ? ' notice' : '') },
      lost ? [h('h1', {}, lost[0]), h('p', { class: 'turn-sub' }, lost[1]), M.btn('Resume', () => A.resume(), { def: true, cls: 'go' })]   // a controller dropped out (#353): the race goes on
        : [h('h1', {}, def?.name || 'Online'), driving && h('p', { class: 'turn-sub' }, 'Your kart is on autopilot.'), M.btn(viewer ? 'Resume watching' : 'Resume', () => A.resume(), { def: true, cls: 'go' })],
      A.canRescue() && M.btn('Rescue kart', () => { A.resume(); A.rescue(0); }),
      M.btn('Options', () => M.open('options')), leave));
    return { el, onBack: () => { A.resume(); return false; }, onAction: a => { if (a === 'pause') { A.resume(); return true; } } };
  }
}
