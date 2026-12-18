/* One photo chosen by the player. The native photo pickers send back only QR
   text. On the web and in Electron the file never leaves this page. */
import P from '../platform/platform.js';
import { request } from '../platform/bridge.js';

export function hasQRPhoto() {
  if (P.form === 'tv' || P.form === 'handheld' || P.platform === 'macos') return false;
  return P.has('qrPhoto') || ((!P.native || P.platform === 'desktop') &&
    window.isSecureContext && !!window.Worker && !!window.File && !!URL.createObjectURL);
}

const cancelled = { cancelled: true };
const unavailable = { reason: 'unavailable' };
const unreadable = { reason: 'unreadable' };

export async function nativeQR(cmd) {
  const result = await request(cmd, {}, { timeout: 600000 });
  return result.ok && result.value ? result.value : unavailable;
}

// Leave capture unset. On phones the chooser may offer Take Photo, but it
// must also allow a saved screenshot and must never force a second camera.
function pickFile(signal) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*'; input.hidden = true;
    document.body.append(input);
    const finish = value => {
      signal.removeEventListener('abort', cancel);
      input.remove();
      resolve(value);
    };
    const cancel = () => finish(cancelled);
    signal.addEventListener('abort', cancel, { once: true });
    input.oncancel = cancel;
    input.onchange = () => finish(input.files?.[0] || cancelled);
    try {
      // WebKit can silently ignore showPicker() on a hidden file input.
      // A controller-generated click may also lack a browser user gesture.
      if (navigator.userActivation?.isActive === false) return finish({ reason: 'gesture' });
      input.click();
    } catch (e) { finish(e.name === 'NotAllowedError' ? { reason: 'gesture' } : unavailable); }
  });
}

export async function choosePhoto(signal, reading = () => {}) {
  if (signal.aborted) return cancelled;
  if (P.has('qrPhoto')) {
    reading();
    return nativeQR('qr.photo');
  }
  const file = await pickFile(signal);
  if (signal.aborted) return cancelled;
  if (!(file instanceof File)) return file;
  // Some file providers omit the MIME type. Only accept raster photos, even
  // when the chooser lets the user override its image filter.
  const format = file.type ? file.type.replace(/^image\//i, '') : file.name.split('.').pop();
  if (!file.size || file.size > 32 * 1024 * 1024 || !/^(jpe?g|png|webp|gif|avif|hei[cf]|bmp)$/i.test(format)) return unreadable;
  reading();

  // Use the entire oriented image. The QR can be in the corner of a screenshot.
  const image = new Image(), canvas = document.createElement('canvas');
  let url;
  const clear = () => image.removeAttribute('src');
  signal.addEventListener('abort', clear, { once: true });
  const timer = setTimeout(clear, 15000);
  try {
    url = URL.createObjectURL(file);
    image.src = url;
    await image.decode();
    if (signal.aborted) return cancelled;
    const w = image.naturalWidth, h = image.naturalHeight;
    if (!w || !h || w * h > 64000000) return unreadable;
    const scale = Math.min(1, 1600 / Math.max(w, h));
    const width = canvas.width = Math.round(w * scale), height = canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height).data.buffer;
    return readPhoto({ data, width, height, photo: true }, signal);
  } catch { return signal.aborted ? cancelled : unreadable; }
  finally {
    signal.removeEventListener('abort', clear);
    clearTimeout(timer); clear();
    if (url) URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

function readPhoto(frame, signal) {
  return new Promise(resolve => {
    let worker;
    const finish = result => {
      clearTimeout(timer); signal.removeEventListener('abort', cancel);
      worker?.terminate(); resolve(result);
    };
    const cancel = () => finish(cancelled);
    signal.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => finish(unavailable), 6000);
    try {
      worker = new Worker(new URL('./qr-worker.js', import.meta.url));
      worker.onmessage = e => finish(e.data);
      worker.onerror = worker.onmessageerror = e => { e.preventDefault(); finish(unavailable); };
      worker.postMessage(frame, [frame.data]);
    } catch { finish(unavailable); }
  });
}
