/* Permission recovery belongs to the keypad. No probes that turn on a camera,
   no saved decisions, and no new capture until the player asks to scan again. */
import P from '../platform/platform.js';
import { request } from '../platform/bridge.js';

export async function browserCameraPermission() {
  if (P.native) return null; // A WebView's site decision isn't the OS decision.
  try { return await navigator.permissions?.query({ name: 'camera' }); }
  catch { return null; } // Not every browser implements this permission.
}

function websiteHelp() {
  const ua = navigator.userAgent;
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (P.os === 'ios') {
    if (standalone) return 'Camera blocked. Reopen the web app and allow access, or open the game in Safari.';
    if (/CriOS/.test(ua)) return 'Camera blocked. Tap the camera by the address bar, or turn on Camera in Settings › Apps › Chrome.';
    if (/FxiOS|EdgiOS|OPiOS/.test(ua) || !/Safari/.test(ua))
      return 'Camera blocked. Allow this site and turn on Camera for your browser in Settings › Apps.';
    return 'Camera blocked. In Safari, choose Page Menu › Website Settings › Camera › Allow.';
  }
  if (standalone) return 'Camera blocked. Allow this site in your browser’s camera settings, then reopen the game.';
  if (/Firefox\//.test(ua)) return 'Camera blocked. Clear the camera block beside the address bar, then scan again.';
  if (P.os === 'android') return 'Camera blocked. Check this site’s permissions and your browser’s Camera permission in Android Settings.';
  if (/Version\/.*Safari\//.test(ua) && !/Chrom/.test(ua))
    return 'Camera blocked. In Safari › Settings › Websites › Camera, allow this site.';
  return 'Camera blocked. Allow Camera beside the address bar. If already allowed, check your browser’s camera access in system settings.';
}

function appHelp(state) {
  const canOpen = state === 'denied';
  if (state === 'restricted') return [P.platform === 'ios' ? 'Camera restricted by Screen Time or device management. Type the code.'
    : 'Camera restricted by device policy. Type the code.'];
  if (state === 'prompt') return ['To scan, try again and allow camera access, or type the code.'];
  if (P.platform === 'ios') return [canOpen ? 'Camera access is off. Turn on Camera for Billionaire Kart.'
    : 'Check Settings › Apps › Billionaire Kart › Camera, or type the code.', canOpen];
  if (P.platform === 'android') return ['Camera access is off. In app settings, choose Permissions › Camera › Allow.', canOpen];
  if (P.os === 'windows') return ['In Settings › Privacy & security › Camera, allow desktop apps to access your camera.', canOpen];
  if (P.os === 'macos') return ['Allow Billionaire Kart in System Settings › Privacy & Security › Camera, then quit and reopen the game.', canOpen];
  return ['Check camera access in system privacy settings and the camera’s privacy switch, or type the code.'];
}

export function cameraHelp(reason, render) {
  const unavailable = reason === 'missing' ? 'No camera found. Type the code instead.'
    : 'Camera unavailable. Try again or type the code.';
  const policy = document.permissionsPolicy || document.featurePolicy;
  if (!P.native && policy?.allowsFeature?.('camera') === false) {
    render('Camera blocked on this page. Open the game directly in your browser or type the code.');
    return;
  }
  const events = new AbortController(), { signal } = events;
  let revision = 0, permission, blocked = false, opening = false, manual = false;
  const open = async () => {
    if (signal.aborted || opening) return;
    opening = true;
    const result = await request('camera.openSettings');
    opening = false;
    if (!result.ok && !signal.aborted) { manual = true; refresh(); }
  };
  const refresh = async () => {
    if (signal.aborted) return;
    const turn = ++revision;
    let state;
    if (P.has('cameraAccess')) {
      const answer = await request('camera.status', {}, { timeout: 1500 });
      state = answer.value?.state;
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
      if (blocked) return render(P.native && P.os === 'macos' ? 'Quit and reopen the game to use the camera.'
        : 'Camera allowed. Scan again when ready.', null, true);
      if (P.os === 'android' && reason !== 'missing') return render('Camera unavailable. Check Camera access in Quick Settings, or type the code.');
      return render(unavailable);
    }
    if (state === 'denied' || state === 'restricted') blocked = true;
    if (reason !== 'permission' && !blocked) return render(unavailable);
    if (!P.native) {
      if (state === 'prompt' && P.os !== 'ios') return render('Scan again and allow Camera. If no prompt appears, check this site’s camera permissions.');
      return render(websiteHelp());
    }
    const [message, settings] = appHelp(manual && state === 'denied' ? null : state);
    render(message, settings ? open : null);
  };
  render(reason === 'permission' ? 'Camera unavailable. You can type the code.' : unavailable);
  addEventListener('focus', refresh, { signal });
  addEventListener('pageshow', refresh, { signal });
  document.addEventListener('visibilitychange', refresh, { signal });
  const off = P.on('resume', refresh);
  refresh();
  return () => { events.abort(); off(); permission?.removeEventListener?.('change', refresh); };
}
