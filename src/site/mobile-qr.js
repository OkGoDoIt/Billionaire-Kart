// The receiving phone needs its own installation instructions. Never transfer
// the computer's platform overrides, campaign tags, or a versioned APK link.
import './public.js';
import { locale, t } from '../i18n/index.js';
import { device, STORES } from './stores.js';
import { qrSvg } from '../ui/qr.js';

function computer() {
  if (navigator.maxTouchPoints !== 0 || navigator.userAgentData?.mobile ||
      !matchMedia('(hover: hover) and (pointer: fine)').matches) return false;
  if (/Mobile|Tablet|Silk\//i.test(navigator.userAgent)) return false;
  return ['mac', 'windows', 'linux'].includes(device()) || /\bCrOS\b/.test(navigator.userAgent);
}

function destination(platform, actions) {
  // A single direct store offer can skip the guide once the same URL has
  // been verified for the game's results screen. Never skip setup steps.
  const verified = STORES.find(s => s.id === platform)?.url;
  const primary = actions.querySelector('a#primary[href]');
  if (verified && primary?.href === verified && !primary.closest('[hidden], [inert], [aria-disabled=true], [aria-hidden=true]') &&
      primary.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })) return verified;
  return 'https://billionaire-kart.okgodoit.com/download/' + platform + '/';
}

async function mobileQr() {
  const platform = /^\/download\/(ios|android)\/(?:index\.html)?$/.exec(location.pathname)?.[1];
  const actions = document.querySelector('main .actions');
  if (!platform || !actions || !computer()) return;

  const url = destination(platform, actions), svg = await qrSvg(url);
  const scan = platform === 'ios' ? 'Scan with your iPhone or iPad' : 'Scan with your Android device';
  const row = document.createElement('div');
  row.className = 'mobile-qr';
  row.innerHTML = `<button type="button" class="code" aria-label="Enlarge QR code" aria-haspopup="dialog">${svg}</button>
    <div>${scan}<br><button type="button" class="copy" aria-live="polite">Copy link</button></div>`;
  const copy = row.querySelector('.copy');
  copy.onclick = async () => {
    // A copied guide can have a localized unfurl. Its redirect leaves the
    // receiving phone's language alone. A QR code keeps the direct URL.
    const shared = url.endsWith('/download/' + platform + '/') && locale !== 'en' &&
      document.documentElement.dataset.previews?.split(' ').includes(locale) ? url + locale + '.html' : url;
    try {
      await navigator.clipboard.writeText(shared);
      copy.textContent = 'Copied!';
      setTimeout(() => { copy.textContent = 'Copy link'; }, 2000);
    } catch { window.prompt(t('Copy link'), shared); }
  };
  const code = row.querySelector('.code');
  // Four whole pixels per square keep longer store links scannable in WebKit.
  code.style.width = code.querySelector('svg').viewBox.baseVal.width * 4 + 'px';
  code.onclick = () => {
    const big = document.createElement('dialog');
    big.className = 'mobile-qr-big';
    big.setAttribute('aria-label', scan);
    big.innerHTML = `<button type="button" aria-label="Close QR code">${scan}${svg}</button>`;
    big.onclick = () => big.close();
    big.onkeydown = e => { if (e.key === 'Escape') e.stopPropagation(); }; // Leave the guide open.
    big.onclose = () => big.remove();
    document.body.append(big);
    big.showModal();
  };
  actions.after(row);
}

mobileQr().catch(() => {}); // Optional enhancement. Keep the normal buttons if the QR encoder fails.
