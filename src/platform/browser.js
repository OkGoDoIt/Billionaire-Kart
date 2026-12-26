// Use only signals the browser already supplies. The result selects a guide,
// never a particular installer, processor, OS version, or store.
/** An iPad says it is a Mac, and touch gave it away until Macs had touchscreens too (November 2026). A browser on a real Mac
    names macOS when asked; no browser on an iPad has anything to ask. Safari on a Mac reports no touch. */
export const padAsMac = ({ userAgentData, maxTouchPoints = 0, platform = '' } = navigator) => platform === 'MacIntel' && maxTouchPoints > 1 && !/^macOS$/i.test(userAgentData?.platform || '');

export function device({ userAgent: ua = '', userAgentData, maxTouchPoints = 0, platform = '' } = navigator) {
  const hint = userAgentData?.platform || '';
  // These can advertise the underlying OS (even Android AND iPhone on a Windows Phone).
  if (/Windows Phone|Xbox|PlayStation|Nintendo|CrOS|\bQuest\b|Oculus/i.test(ua) || /Chrome OS/i.test(hint)) return 'other';
  if (/Smart[- ]?TV|Android TV|GoogleTV|AppleTV|HbbTV|Tizen|Web[0O]S|CrKey|\bAFT\w+|\bTV\b/i.test(ua)) return 'tv';
  if (/Steam ?Deck/i.test(ua)) return 'steam';
  if (/iPhone|iPad|iPod/i.test(ua) || /^i(Pad)?OS$/i.test(hint)) return 'ios';
  // Desktop-mode Android tablets can present a Linux UA. iPadOS Safari can look like macOS.
  if (/Android/i.test(ua) || /^Android$/i.test(hint)) return 'android';
  if (/Macintosh/i.test(ua) && !/^macOS$/i.test(hint) && (maxTouchPoints > 1 || /Mobile\//i.test(ua))) return 'ios';
  if (/^macOS$/i.test(hint)) return 'mac';
  if (/^Windows$/i.test(hint)) return 'windows';
  if (/^Linux$/i.test(hint)) return 'linux';
  if (hint) return 'other';
  if (/Windows NT|Win64|Win32/i.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
  if (/Linux/i.test(ua)) return 'linux';
  if (platform === 'MacIntel' && maxTouchPoints > 1) return 'ios';
  return 'other';
}

/** A browser inside another app, which cannot install anything. An app's own web view leaves "Safari/" out on an iPhone and says
    "wv" on Android; some apps put a browser's words back, and only their name tells (Threads is "Barcelona"). */
export function inAppBrowser(ua = navigator.userAgent || '') {
  return /FBAN|FBAV|FB_IAB|Instagram|Barcelona|MicroMessenger|Zalo|Snapchat|TikTok|musical_ly|BytedanceWebview|LinkedInApp|KAKAOTALK|\bLine\//.test(ua)
    || /; wv\)/.test(ua) || /iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua);
}

// Shared with the game's installation sheet. Private browsers can block storage.
const key = 'bk-install';
function readInstall() {
  try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
}
export const installed = () => !!readInstall().installed;
export function markInstalled() {
  try { localStorage.setItem(key, JSON.stringify({ ...readInstall(), installed: true })); } catch {}
}
