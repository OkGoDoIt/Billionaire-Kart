/* One viewfinder, with at most one live capture. A permission answer can arrive after
   anything else, even after the player has opened a second scan on the same screen. */
import P from '../platform/platform.js';

const FRAME_MS = 3000, DECODE_MS = 2500, OPEN_MS = 30000;
const stop = stream => stream?.getTracks().forEach(t => t.stop());

export async function hasCamera() {
  const media = navigator.mediaDevices;
  if (!media?.getUserMedia || !window.isSecureContext || P.form === 'tv' || P.platform === 'macos') return false;
  if (matchMedia('(pointer: coarse)').matches || !media.enumerateDevices) return true;
  try { return (await media.enumerateDevices()).some(d => d.kind === 'videoinput'); }
  catch { return true; } // Some browsers hide device details until the player asks to scan.
}

// The menu can stay open while a USB camera is connected or removed.
export function observeCamera(show) {
  let revision = 0;
  const check = async () => {
    const id = ++revision, ok = await hasCamera();
    if (id === revision) show(ok);
  };
  check();
  navigator.mediaDevices?.addEventListener?.('devicechange', check);
  return () => { revision++; navigator.mediaDevices?.removeEventListener?.('devicechange', check); };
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
      release();
      if (!active()) return; // foregrounding will open a new capture
      if (retried) return fail('interrupted');
      retried = true;
      start();
    };
    // An OS permission sheet can make the app inactive for as long as the player wants.
    let since = performance.now(), busy = false, sent = 0, muted = false, live = false;
    let fresh = false, lastTime = 0, discard = false;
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
      if (!active()) { since = sent = now; fresh = false; discard = busy; return; }
      if (!run.stream) { if (now - since > OPEN_MS) fail('interrupted'); return; }
      if (!run.stream.active || run.track.readyState === 'ended') return interrupted();
      if (busy && now - sent > DECODE_MS) return fail('reader');
      // WebKit may report dimensions and a successful play() without ever delivering a frame.
      if (!video.requestVideoFrameCallback) fresh = video.currentTime !== lastTime;
      const w = video.videoWidth, h = video.videoHeight, side = Math.min(w, h);
      if (!fresh || !usable() || !side) {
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
        const { buffer } = context.getImageData(0, 0, n, n).data;
        busy = true; sent = now; discard = false;
        run.worker.postMessage({ data: buffer, width: n, height: n }, [buffer]);
      } catch { fail('reader'); }
    };
    run.timer = setInterval(grab, 150);
    let stream;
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

  const sync = () => { if (hidden()) release(); else if (active()) start(); };
  const events = new AbortController(), { signal } = events;
  document.addEventListener('visibilitychange', sync, { signal });
  addEventListener('pagehide', () => { away = true; release(); }, { signal });
  addEventListener('pageshow', () => { away = false; sync(); }, { signal });
  const pause = P.on('pause', d => {
    if (d.reason === 'background' || d.reason === 'suspend') { suspended = true; release(); }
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
