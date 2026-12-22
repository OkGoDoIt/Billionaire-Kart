/* Permission recovery belongs to the keypad. No probes that turn on a camera,
   no saved decisions, and no new capture until the player asks to scan again. */
import { locale, t } from '../i18n/index.js';
import P from '../platform/platform.js';
import { request } from '../platform/bridge.js';

export async function browserCameraPermission() {
  if (P.native) return null; // A WebView's site decision isn't the OS decision.
  try { return await navigator.permissions?.query({ name: 'camera' }); }
  catch { return null; } // Not every browser implements this permission.
}

// The device can still be in English. Quote just the controls named by this
// instruction, in tap order. The keypad's status accepts plain text only.
function withControls(source, translated = t(source)) {
  if (locale === 'en' || source === translated) return translated;
  const path = source.match(/\b(?:Page Menu|(?:System |Windows )?Settings|Permissions)(?: › [^,.]+)+/)?.[0];
  const action = source.match(/\b(Camera(?: access)?) in ((?:Quick )?Settings)\b/);
  const labels = path ? path.split(' › ') : [];
  if (action) {
    if (!path) labels.push(action[2]);
    labels.push(action[1]);
  } else {
    const single = source.match(/\b(?:Screen Time|Camera(?= beside| permission))\b/);
    if (single) labels.push(single[0]);
  }
  if (!labels.length || labels.every(label => translated.includes(label))) return translated;
  // Isolate the entire path in RTL text. The browser is chosen by the user.
  const controls = labels.map(label => label === 'your browser' ? '…' : label);
  return translated + '\n\u2066' + controls.join(' → ') + '\u2069';
}
const typeHere = detail => t('You can type the code here.') + ' ' + withControls(detail);

function websiteHelp() {
  const ua = navigator.userAgent;
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (P.os === 'ios') {
    if (standalone) return 'To scan, reopen the web app and allow camera access, or try your browser.';
    if (/CriOS/.test(ua)) return 'To scan, check the camera icon by the address bar or Settings › Apps › Chrome › Camera.';
    if (/FxiOS|EdgiOS|OPiOS/.test(ua) || !/Safari/.test(ua))
      return 'Scanning needs camera access for this site and your browser in Settings › Apps.';
    return 'To scan, you can allow camera access in Page Menu › Website Settings › Camera.';
  }
  if (standalone) return 'To scan, you can allow this site in your browser’s camera settings and reopen the game.';
  if (/Firefox\//.test(ua)) return 'To scan, you can clear the camera block beside the address bar and try again.';
  if (P.os === 'android') return 'To scan, check this site’s Camera permission and Settings › Apps › your browser › Permissions.';
  if (/Version\/.*Safari\//.test(ua) && !/Chrom/.test(ua))
    return 'To scan, you can allow this site in Settings › Websites › Camera.';
  return 'To scan, check Camera beside the address bar and browser access in system settings.';
}

// The button jumps straight to this app's settings. Include the full route
// for people navigating there by hand, including the older iOS 17 location.
function iosHelp(initial) {
  const parts = ['To scan, you can turn on Camera in Settings ›',
    /OS 17[_\d]/.test(navigator.userAgent) ? '' : 'Apps ›', 'Billionaire Kart.'].filter(Boolean);
  const text = initial ? t(initial) : parts.map(part => t(part)).join(' ');
  return text === initial ? text : withControls(parts.join(' '), text);
}

function appHelp(state) {
  if (state === 'restricted') return P.platform === 'ios' ? 'Screen Time or device management restricts camera access.'
    : 'Your device restricts camera access.';
  if (state === 'prompt') return 'If you’d like to scan instead, try again and allow camera access.';
  if (P.platform === 'ios') return iosHelp();
  if (P.platform === 'android') return 'For QR scanning, you can allow camera access in app settings under Permissions › Camera.';
  if (P.os === 'windows') return 'To scan, check camera access in Windows Settings › Privacy & security › Camera.';
  if (P.os === 'macos') return 'To scan, allow the game in System Settings › Privacy & Security › Camera, then quit and reopen it.';
  return 'To scan, check your camera’s privacy switch and system privacy settings.';
}

export function cameraHelp(reason, render) {
  const unavailable = reason === 'missing' ? 'No camera found. You can type the code.'
    : reason === 'blank' ? (P.os === 'android'
      ? withControls('Camera preview is black. You can type the code or check Camera access in Quick Settings.')
      : 'Camera preview is black. You can try again or type the code.')
    : 'Camera unavailable. Try again or type the code.';
  const policy = document.permissionsPolicy || document.featurePolicy;
  if (!P.native && policy?.allowsFeature?.('camera') === false) {
    render(typeHere('This page blocks the camera. To scan, try opening the game directly in your browser.'), { blocked: true });
    return () => {};
  }
  const events = new AbortController(), { signal } = events;
  let revision = 0, permission, blocked = false, opening = false, manual = false, triedSettings = false;
  const open = async () => {
    if (signal.aborted || opening) return;
    opening = triedSettings = true;
    const result = await request('camera.openSettings');
    opening = false;
    if (!result.ok && !signal.aborted) { manual = true; refresh(); }
  };
  const refresh = async () => {
    if (signal.aborted) return;
    const turn = ++revision;
    let state, system = false;
    if (P.has('cameraAccess')) {
      const answer = await request('camera.status', {}, { timeout: 1500 });
      state = answer.value?.state;
      system = answer.value?.scanner === true && P.has('qrSystem');
    } else if (!P.native) {
      const status = await browserCameraPermission();
      if (turn !== revision || signal.aborted) return;
      if (permission !== status) {
        permission?.removeEventListener?.('change', refresh);
        permission = status;
        permission?.addEventListener?.('change', refresh);
      }
      state = permission?.state;
    }
    if (turn !== revision || signal.aborted) return;
    // A capture that fails despite a grant (busy device, shutter, privacy
    // switch) isn't a refusal. A *new* grant after denial is a reason to retry.
    if (state === 'granted') {
      if (blocked) return render(P.native && P.os === 'macos' ? 'You can type the code now or reopen the game to scan.'
        : 'Camera access is on. You can scan now.', { restored: true });
      if (!P.native && reason === 'permission')
        return render(typeHere('This site has permission. To scan, check your browser’s camera access in system settings.'));
      if (P.platform === 'android' && reason !== 'missing' && reason !== 'blank') return render(typeHere('To scan, check Camera access in Quick Settings.'));
      return render(unavailable);
    }
    if (state === 'denied' || state === 'restricted') blocked = true;
    if (reason !== 'permission' && !blocked) return render(unavailable);
    if (!P.native) {
      // WebKit can still say 'prompt' after a refusal. Only treat it as a
      // reset if we actually saw the site move out of the blocked state.
      if (state === 'prompt' && blocked) return render(typeHere('To scan, try again and allow camera access when asked.'));
      return render(typeHere(websiteHelp()), { blocked: state === 'denied' });
    }
    const canOpen = state === 'denied' && !manual;
    if (P.platform === 'ios' && canOpen && !triedSettings)
      return render(iosHelp('Camera access is off. You can type the code or turn on Camera in Settings to scan it.'), { open });
    render(typeHere(appHelp(state)), {
      open: canOpen ? open : null, blocked: state === 'restricted' || state === 'denied',
      system: system && (state === 'denied' || state === 'prompt'),
    });
  };
  render(reason === 'permission' ? 'Camera unavailable. You can type the code.' : unavailable, { checking: true });
  // Phones already report the app's lifecycle. A single trip to Settings can
  // also cause focus, visibility, and page events in the same WebView.
  if (!P.native || P.platform === 'desktop') {
    addEventListener('focus', refresh, { signal });
    addEventListener('pageshow', refresh, { signal });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); }, { signal });
  }
  const off = P.on('resume', () => { if (!P.audioHeld) refresh(); });
  refresh();
  return () => { events.abort(); off(); permission?.removeEventListener?.('change', refresh); };
}
