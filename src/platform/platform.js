/* P: what the game asks of the device it runs on (architecture 4.2). One object for the browser and the apps: in a
   browser (no BKShell) P.native is false, P.has() is false for everything, P.on() never fires, and every method runs
   the browser code the game used before. Inside an app the same calls go through the bridge (./bridge.js) when the
   app offers the capability. Imports nothing from the game or its screens. */
import { shell, has, request, notify, on as onEvent, audioState, linkWaiting } from './bridge.js';
import { padAsMac } from './browser.js';
import { formFactor, racingCursor } from './device.js';
import { onRemoteSave } from './store.js';
import edition from '../core/edition.js';

const g = typeof window !== 'undefined' ? window : null;

/* game-level event names -> the app's event names */
const EVENTS = {
  stall: 'problems.stall',
  pause: 'app.pause', resume: 'app.resume', statistics: 'statistics.changed', back: 'app.back', link: 'link.open', updateProgress: 'update.progress',
  insets: 'screen.insets', window: 'window.changed', display: 'display.changed', displayInput: 'display.input', pads: 'pads.changed', services: 'services.changed', device: 'device.changed', screenshot: 'app.screenshot', motion: 'motion.ask', otherAudio: 'audio.otherPlaying',
};

/** Today's platform rule (src/ui/install.js installContext), for a browser. */
function browserPlatform() {
  if (!g) return 'desktop';
  const ua = g.navigator?.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua) || (g.navigator && padAsMac(g.navigator))) return 'ios';
  return /Android/.test(ua) ? 'android' : 'desktop';
}

let preferGamepad = false;
let lastState = '', lastStateObj = null, stateSent = false, lastBack = null, external = null, displayUsing = 'device', windowMode = 'windowed', wakeLock = null, wakeAsked = false;
const toBase64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});
const download = (blob, name) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};

const P = {
  native: !!shell,
  // Screen Time applies before Game Center signs in. The app refreshes these on account and settings changes.
  multiplayerRestricted: shell?.multiplayerRestricted === true,
  communicationRestricted: shell?.communicationRestricted === true,
  /** 'bundled': this page runs from the device, inside an app. 'live': an app from before updates loaded the website. 'web': a browser. */
  mode: shell ? (shell.mode === 'bundled' ? 'bundled' : 'live') : 'web',
  platform: shell ? String(shell.platform || '') : 'web',
  os: shell ? String(shell.os || '') : browserPlatform(),
  get form() { return formFactor(); },
  /** Back is a button (or a gesture) of the device itself, so every screen owes it an answer: Android, and any TV. */
  get systemBack() { return !!shell && (P.platform === 'android' || P.form === 'tv'); },
  /** Where the app came from ('appstore', 'play', 'direct', …); '' in a browser. */
  store: shell ? String(shell.store || '') : '',
  /** Which edition of the game this copy is: '' for the game itself, 'store' for the one the App Store gets. The build
      sets it (tools/build-site.mjs --edition), so it is the same in the app and in a browser that looks at the copy. */
  edition,
  version: shell ? (shell.shellVersion ?? null) : null,
  /** A game link opened the app (src/platform/links.js takes it once the title is up). */
  get openedByLink() { return (typeof shell?.launchUrl === 'string' && !!shell.launchUrl) || linkWaiting(); },
  /** What the player is listening to can change before the title has its audio engine. */
  get otherAudio() { return audioState.other; },
  get audioHeld() { return audioState.holds.size > 0; },
  /** The site, which is also the game's server; '' in an app that has none to talk to (the desktop app's self-test). */
  liveOrigin: shell && shell.mode === 'bundled' ? String(shell.liveOrigin || '') : shell?.liveOrigin || g?.location?.origin || '',
  has,

  /** Listen for a game-level event ('pause', 'resume', 'back', 'link', 'updateProgress', 'insets', 'window', 'display',
      'pads', 'services', 'device', 'motion', 'otherAudio', 'saveChanged'). Returns a function that stops listening. Never fires in a browser. */
  on(name, fn) {
    if (name === 'saveChanged') return onRemoteSave(fn);
    const ev = EVENTS[name];
    return ev && shell ? onEvent(ev, fn) : () => {};
  },

  /** Say this page is the game, once, on import. */
  hello() { notify('app.hello', { contract: 1, web: '', mode: P.mode }); },

  /** The screen the player is on ({ screen, mode?, room? }); sent only when it differs from the last one. */
  state(s) {
    // the race hands over the same object every frame: nothing new, so no JSON at all (callers never change one they sent)
    if (!shell || s === lastStateObj || !s || typeof s.screen !== 'string') return false;
    lastStateObj = s;
    const text = JSON.stringify(s);
    if (text === lastState) return false;
    lastState = text; stateSent = true;
    racingCursor(s.screen === 'race');   // a desktop app hides the mouse pointer while racing
    notify('app.state', s);
    return true;
  },
  /** Whether the game has a use for the system Back button now (anything but the title). Sent with every state. */
  backHandling(on) {
    if (!shell) return;
    on = !!on;
    if (on === lastBack && !stateSent) return;
    lastBack = on; stateSent = false;
    notify('app.setBackHandling', { on });
  },

  /** Full screen: the app's window control where it has one, else the browser's Fullscreen API. */
  fullscreen: {
    get supported() {
      if (shell) return has('window');
      return !!(g && g.document.fullscreenEnabled);
    },
    isOn() { return shell ? windowMode === 'fullscreen' : !!(g && g.document.fullscreenElement); },
    set(on) {
      if (shell) { if (has('window')) { windowMode = on ? 'fullscreen' : 'windowed'; notify('window.setMode', { mode: windowMode }); } return; }
      try {
        const d = g.document;
        if (on && !d.fullscreenElement) d.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {});
        else if (!on && d.fullscreenElement) d.exitFullscreen?.();
      } catch { /* not supported here */ }
    },
  },
  /** Hold the screen sideways ('landscape') or let it turn ('any'); `upright`: the phone is being held that way now, for an
      app whose system would leave the screen sideways. True if the lock is really held by the app. */
  orientation(lock, upright = false) {
    if (has('orientation')) { notify('screen.orientation', { lock: lock === 'landscape' ? 'landscape' : 'any', ...(upright && { upright: true }) }); return has('orientation.lock'); }
    try { if (lock === 'landscape') g.screen.orientation?.lock?.('landscape')?.catch(() => {}); else g.screen.orientation?.unlock?.(); } catch { /* not supported here */ }
    return false;
  },
  /** While racing, keep the system's bars and gestures out of the way (apps only). */
  chrome(racing) { if (has('chrome')) notify('screen.chrome', { racing: !!racing }); },
  /** Keep the screen awake while racing. */
  async keepAwake(on) {
    if (has('keepAwake')) { notify('screen.keepAwake', { on: !!on }); return; }
    try {
      if (on && !wakeLock && !wakeAsked && g.navigator.wakeLock) {
        wakeAsked = true;
        try { wakeLock = await g.navigator.wakeLock.request('screen'); } finally { wakeAsked = false; }
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
      else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch { /* unsupported or denied */ }
  },
  /** Share a link or a picture (image: a Blob or File; thumb: a picture that only the share sheet itself shows, beside a link's title; anchor: the button pressed). 'shared' | 'cancelled' | 'copied' | 'unavailable'.
      The game's Share buttons (ui/share.js sharePrepared, the menus, the online room) each keep their own browser
      path, which differ from the plain fallback below in its words and its last resort: they call P.share only when
      P.has('share'). The fallback is for a caller with no browser path of its own. */
  async share({ title, text, url, image, thumb, anchor } = {}) {
    if (has('share')) {
      const args = {};
      if (title) args.title = String(title); if (text) args.text = String(text); if (url) args.url = String(url);
      // the button pressed (an Element), for the iPad's popover to point at
      const box = anchor?.getBoundingClientRect?.();
      if (box && box.width > 0) args.anchor = { x: Math.round(box.left), y: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height) };
      if (image) { try { args.image = { mime: image.type || 'image/jpeg', base64: await toBase64(image), name: image.name || 'billionaire-kart.jpg' }; } catch { return 'unavailable'; } }
      if (thumb) { try { args.thumb = { mime: thumb.type || 'image/jpeg', base64: await toBase64(thumb) }; } catch { /* the sheet goes without */ } }
      const r = await request('share.open', args);
      P.sharedWith = r.ok && typeof r.value.via === 'string' ? r.value.via.slice(0, 100) : undefined;
      // 'menu': the app showed a menu and cannot know what was picked, so nothing is said of it, as when it was cancelled
      return r.ok ? ({ cancelled: 'cancelled', menu: 'cancelled', copied: 'copied' }[r.value.result] || 'shared') : r.error.code === 'cancelled' ? 'cancelled' : 'unavailable';
    }
    const nav = g?.navigator;
    const data = image ? { files: [image instanceof File ? image : new File([image], 'billionaire-kart.jpg', { type: image.type || 'image/jpeg' })] } : { title, text, url };
    if (nav?.share && (!image || nav.canShare?.(data))) {
      try { await nav.share(data); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
    }
    if (url) { try { await nav.clipboard.writeText(url); return 'copied'; } catch { /* no clipboard */ } }
    return 'unavailable';
  },
  /** Where the last share went, when the app's system said ("com.whatsapp/…", "com.apple.UIKit.activity.Message"). */
  sharedWith: undefined,
  /** A reel goes to its own activity sheet, never in the challenge link. */
  async shareVideo(file, anchor) {
    if (!has('shareVideo') || !file.size || file.size > 12 * 1024 * 1024) return false;
    try {
      const box = anchor.getBoundingClientRect();
      const r = await request('share.video', {
        mime: file.type, base64: await toBase64(file),
        anchor: { x: Math.round(box.left), y: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height) },
      });
      return r.ok || r.error.code === 'cancelled';
    } catch { return false; }
  },
  /** Save a picture to the device. 'saved' | 'failed' | 'denied'. */
  async saveImage(blob, name = 'billionaire-kart.jpg') {
    if (has('saveImage')) {
      try {
        const r = await request('media.saveImage', { mime: blob.type || 'image/jpeg', base64: await toBase64(blob), name });
        return r.ok ? 'saved' : r.error.code === 'denied' ? 'denied' : 'failed';
      } catch { return 'failed'; }
    }
    try { download(blob, name); return 'saved'; } catch { return 'failed'; }
  },
  /** Open a web page in the system browser. */
  openExternal(url) {
    if (has('openExternal')) return request('app.openExternal', { url: String(url) });
    try { g.open(url, '_blank', 'noopener'); } catch { /* blocked */ }
    return Promise.resolve({ ok: true, value: {} });
  },
  /** Quit the app (desktop apps only). */
  quit() { if (has('quit')) notify('app.quit', {}); },
  /** The app's window (desktop apps with the 'window' capability). */
  window: {
    async get() {
      if (!has('window')) return null;
      const r = await request('window.get', {});
      if (r.ok && (r.value.mode === 'windowed' || r.value.mode === 'fullscreen')) windowMode = r.value.mode;
      return r.ok ? r.value : null;
    },
    setMode(m) { if (has('window') && (m === 'windowed' || m === 'fullscreen')) { windowMode = m; notify('window.setMode', { mode: m }); } },
  },
  /** A newer copy of the game for the device (apps with 'updates'; docs/native/offline-updates.md). */
  update: {
    /** Fetch the version the site serves now. 'ready' (use() loads it), 'current' (this is it), 'failed', or 'store'
        (only a new app can help). With `kept` ({ race, at }), not that one but the version the site keeps in the folder
        `at` (apps with 'updates.kept'). onProgress(done, total) in bytes. A download may take minutes; the app itself
        gives up on a connection that stops. */
    async get(onProgress, kept = null) {
      if (!has('updates')) return 'store';
      if (kept && !has('updates.kept')) return 'failed';
      const off = onProgress ? P.on('updateProgress', d => onProgress(+d.done || 0, +d.total || 0)) : () => {};
      const r = await request('update.get', kept || {}, { timeout: 15 * 60000 });
      off();
      return r.ok && ['ready', 'current', 'store'].includes(r.value.result) ? r.value.result : 'failed';
    },
    /** This page is a kept version, loaded for a race online: use() with nothing new asked for goes back to the usual one. */
    kept: shell?.kept === true,
    /** Load the version that is ready, opening `url` (a game link) in it. */
    use(url = null) { notify('update.use', url ? { url: String(url) } : {}); },
  },
  /** The app's own on-screen keyboard for a text field: over the field, typing into it (Steam Deck), or over the whole
      screen, answering with { value } once the player is done (Apple TV). Ten minutes: a name is slow with a remote. */
  textInput(opts = {}) { return has('textInput') ? request('ui.textInput', opts, { timeout: 600000 }) : Promise.resolve({ ok: false, error: { code: 'unsupported', message: '' } }); },
  /** A second screen the game can move to (Play on TV). */
  display: {
    get external() { return external; },
    /** Which screen the game shows on now: 'device' or 'external'. */
    get using() { return displayUsing; },
    /** Touch still belongs to the local seat when the app has a separate handset controller. */
    get handset() { return displayUsing === 'external' && has('display.controller') && !preferGamepad; },
    get touchAvailable() { return displayUsing === 'device' || this.handset; },
    use(target, gamepad = false) {
      if (!has('externalDisplay')) return;
      if (target === 'external') preferGamepad = gamepad;
      notify('display.use', { target: target === 'external' ? 'external' : 'device' });
    },
  },
  /** The game services instance (Game Center and others), set by the game once it exists. */
  services: null,
  /** What the app knows of its device that a page cannot: the model, the system's version, Wi-Fi or mobile data, Low Power
      Mode, how hot it runs, how the last run ended (apps with 'deviceInfo'; docs/analytics.md lists the fields).
      Null in a browser and in an app without it. */
  async deviceInfo() {
    if (!has('deviceInfo')) return null;
    const r = await request('device.info', {});
    return r.ok ? r.value : null;
  },
  /** What the app saw go wrong before this page began, or while it ran before (docs/problems.md, "From the apps"): how the
      page before this one ended, a crash of the app itself, a hang. Sent by the tally, which then says which it took; what
      no page takes the app sends by itself, unless statistics are turned off. */
  problems: Array.isArray(shell?.problems) ? shell.problems.filter(p => p && typeof p.id === 'string' && typeof p.kind === 'string').slice(0, 20) : [],
  problemsTaken(ids) { if (has('problems')) notify('problems.taken', { ids }); },
  /** The trail (src/core/flight.js) of the page or the run before this one, where it did not end as it should, as the app kept it. */
  lastTrail: typeof shell?.trail === 'string' ? shell.trail : null,
  keepTrail: has('problems') ? text => notify('problems.trail', { text }) : null,
  frameSample: has('frameHistory') ? sample => notify('problems.sample', sample) : null,
  // Only an explicit choice or migration may write the iOS preference. Deletion also stops problem reports.
  // undefined until this document's hello is answered, null for a device without a choice yet.
  statistics: undefined,
  setStatistics(on, migrate = false) { if (has('statistics')) notify('statistics.set', { on, migrate }); },
  shareProblems(on) { if (has('problems')) notify('problems.sharing', { on: !!on }); },
  /** What the tally should know about an app visit (merged into the visit's context); nothing in a browser. */
  context() {
    if (!shell) return {};
    return { standalone: true, browser: 'app', app: P.os, app_form: P.form, app_store: String(shell.store || ''), app_version: P.version, app_build: shell.shellBuild ? String(shell.shellBuild).slice(0, 20) : undefined, bundled: P.mode === 'bundled', edition: edition || undefined };
  },
};
if (shell) {
  onEvent('statistics.changed', d => {
    // A queued event may be older than a Settings change made while the page loaded.
    if (d.initial !== true && P.statistics === undefined) return;
    if (typeof d.on === 'boolean' || (d.initial && d.on === null)) P.statistics = d.on;
  });
  onEvent('display.changed', d => {
    external = d.external && typeof d.external === 'object' ? d.external : null;
    if (!external || (displayUsing === 'external' && d.using !== 'external')) preferGamepad = false;
    displayUsing = external && d.using === 'external' ? 'external' : 'device';
  });
  onEvent('window.changed', d => { if (d.mode === 'windowed' || d.mode === 'fullscreen') windowMode = d.mode; });
  // the app's safe-area insets (Android cutouts and bars, TV overscan) replace the browser's env(safe-area-inset-*)
  const insets = i => {
    if (!i || typeof i !== 'object' || !g?.document) return;
    const root = g.document.documentElement.style;
    for (const k of ['t', 'r', 'b', 'l']) if (Number.isFinite(i[k]) && i[k] >= 0) root.setProperty('--safe-' + k, Math.round(i[k] * 100) / 100 + 'px');
  };
  insets(shell.insets);
  onEvent('screen.insets', insets);
  P.hello();
}

export default P;
