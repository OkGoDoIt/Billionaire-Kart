/* One viewfinder, with at most one live capture. A permission answer can arrive after
   anything else, even after the player has opened a second scan on the same screen. */
import P from '../platform/platform.js';
import { ROOM_RE, SITE, roomOf, screenIn, siteOrigin } from '../core/server.js';
import { browserCameraPermission } from './camera-access.js';

const FRAME_MS = 3000, DECODE_MS = 2500, OPEN_MS = 30000;
const stop = stream => stream?.getTracks().forEach(t => t.stop());

// Device lists may be empty until permission is restored. Keep Scan reachable
// even after a refusal or a USB camera change. Only a scan can confirm hardware.
export function hasCamera() {
  return P.form !== 'tv' && P.platform !== 'macos' && window.isSecureContext
    && (!!navigator.mediaDevices?.getUserMedia || P.has('cameraAccess'));
}

// Neither a camera nor a selected image can navigate to a URL. Recognize only
// game invitations, including legacy room and Game Center party links.
export function readInvitation(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  const text = value.trim();
  if (ROOM_RE.test(text.toUpperCase())) return { room: text.toUpperCase() };
  let u;
  try { u = new URL(text.replace(/^bkart:\/\/open\//i, 'https://' + SITE + '/')); } catch { return null; }
  if (u.username || u.password || (u.origin !== siteOrigin() && u.origin !== 'https://' + SITE)) return null;
  const q = u.searchParams, path = u.pathname;
  const fields = q.getAll('room').length + q.getAll('c').length;
  if (path === '/pad/') {
    const pad = u.hash.slice(1).toUpperCase();
    return !fields && ROOM_RE.test(pad) ? { pad } : null;
  }
  if (u.hash || (fields === 0 ? !/^\/r\/[a-z]{4}\/?$/i.test(path) :
    fields !== 1 || !/^\/(play\/?)?$/.test(path))) return null;
  const room = roomOf(u.href);
  return room ? { room, screen: screenIn(q) } : null;
}

function allBlack(pixels) {
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i] || pixels[i + 1] || pixels[i + 2]) return false;
  return true;
}

export function scanQR(video, { starting, ready, read, failed }) {
  let current, closed = false, away = false, suspended = false, retried = false;
  const hidden = () => document.hidden || away || suspended;
  const active = () => !hidden() && !P.audioHeld;
  const release = () => {
    const run = current;
    current = null;
    if (!run) return;
    clearInterval(run.timer);
    run.events.abort();
    if (run.frame != null) video.cancelVideoFrameCallback?.(run.frame);
    run.worker?.terminate();
    stop(run.stream);
    video.pause();
    video.srcObject = null;
  };
  const fail = reason => { close(); failed(reason); };
  const start = async () => {
    if (closed || current || !active()) return;
    const run = current = { events: new AbortController() };
    const { signal } = run.events;
    starting(retried);
    const interrupted = () => {
      if (current !== run) return;
      // Revoking access can end the track before the permission change event.
      if (run.permission?.state === 'denied') return fail('permission');
      release();
      if (!active()) return; // foregrounding will open a new capture
      if (retried) return fail('interrupted');
      retried = true;
      start();
    };
    // An OS permission sheet can make the app inactive for as long as the player wants.
    let since = performance.now(), busy = false, sent = 0, muted = false, live = false;
    let fresh = false, lastTime = 0, discard = false, blackSince = 0;
    const usable = () => active() && !muted && !run.track.muted && run.track.enabled
      && run.track.readyState === 'live' && run.stream.active && !video.paused && video.readyState >= 2;
    const frame = () => {
      if (current !== run) return;
      fresh = usable();
      run.frame = video.requestVideoFrameCallback(frame);
    };
    const grab = () => {
      if (current !== run) return;
      const now = performance.now();
      if (!active()) { since = sent = now; blackSince = 0; fresh = false; discard = busy; return; }
      if (!run.stream) { if (now - since > OPEN_MS) fail('interrupted'); return; }
      if (!run.stream.active || run.track.readyState === 'ended') return interrupted();
      if (busy && now - sent > DECODE_MS) return fail('reader');
      // WebKit may report dimensions and a successful play() without ever delivering a frame.
      if (!video.requestVideoFrameCallback) fresh = video.currentTime !== lastTime;
      const w = video.videoWidth, h = video.videoHeight, side = Math.min(w, h);
      if (!fresh || !usable() || !side) {
        if (!usable()) blackSince = 0;
        if (now - since > FRAME_MS) interrupted();
        return;
      }
      since = now;
      if (busy) return;
      fresh = false;
      lastTime = video.currentTime;
      if (!live) { live = true; ready(); }
      const n = Math.min(side, 640), { canvas, context } = run;
      try {
        if (canvas.width !== n || canvas.height !== n) canvas.width = canvas.height = n;
        context.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, n, n);
        const pixels = context.getImageData(0, 0, n, n).data;
        // A privacy switch or a stalled preview can keep delivering frames.
        // Check for pure black, not a dark scene, and don't reopen the camera.
        if (allBlack(pixels)) {
          blackSince ||= now;
          if (now - blackSince > FRAME_MS) fail('blank');
          return;
        }
        blackSince = 0;
        const { buffer } = pixels;
        busy = true; sent = now; discard = false;
        run.worker.postMessage({ data: buffer, width: n, height: n }, [buffer]);
      } catch { fail('reader'); }
    };
    run.timer = setInterval(grab, 150);
    let stream;
    if (!navigator.mediaDevices?.getUserMedia) return fail('missing');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
        facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 },
      } });
    } catch (e) {
      if (current !== run) return;
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') return fail('permission');
      if (e.name === 'NotFoundError') return fail('missing');
      if (P.native && (e.name === 'NotReadableError' || e.name === 'AbortError')) return interrupted();
      return fail('interrupted');
    }
    if (current !== run) return stop(stream);
    run.stream = stream;
    if (hidden()) return release();
    since = performance.now();
    const [track] = stream.getVideoTracks();
    if (!track || track.readyState === 'ended') return interrupted();
    run.track = track;
    if (!P.native) browserCameraPermission().then(status => {
      if (current !== run || !status) return;
      run.permission = status;
      const changed = () => {
        if (current === run && status.state !== 'granted') fail('permission');
      };
      status.addEventListener?.('change', changed, { signal });
      if (status.state === 'denied') changed();
    });
    track.addEventListener('ended', interrupted, { signal });
    stream.addEventListener('inactive', interrupted, { signal });
    track.addEventListener('mute', () => { muted = true; fresh = false; discard = busy; }, { signal });
    track.addEventListener('unmute', () => { muted = false; }, { signal });
    try {
      run.canvas = document.createElement('canvas');
      run.context = run.canvas.getContext('2d', { willReadFrequently: true });
      if (!run.context) return fail('reader');
      const worker = run.worker = new Worker(new URL('./qr-worker.js', import.meta.url));
      worker.onerror = worker.onmessageerror = e => { e.preventDefault(); if (current === run) fail('reader'); };
      worker.onmessage = e => {
        busy = false;
        if (current === run && !discard && usable() && e.data) read(e.data);
      };
    } catch { return fail('reader'); }
    try {
      video.srcObject = stream;
      if (video.requestVideoFrameCallback) run.frame = video.requestVideoFrameCallback(frame);
      await video.play();
    } catch { interrupted(); }
  };

  // A browser can hide the tab for its permission sheet. Keep the pending
  // answer so a refusal can't cause a second request on return.
  const hide = () => { if (current?.stream) release(); };
  const sync = () => { if (hidden()) hide(); else if (active()) start(); };
  const events = new AbortController(), { signal } = events;
  document.addEventListener('visibilitychange', sync, { signal });
  addEventListener('pagehide', () => { away = true; release(); }, { signal });
  addEventListener('pageshow', () => { away = false; sync(); }, { signal });
  const pause = P.on('pause', d => {
    if (d.reason === 'background' || d.reason === 'suspend') { suspended = true; hide(); }
  });
  const resume = P.on('resume', d => {
    if (d.reason === 'background' || d.reason === 'suspend') suspended = false;
    sync();
  });
  function close() {
    closed = true;
    events.abort(); pause(); resume(); release();
  }
  start();
  return close;
}
