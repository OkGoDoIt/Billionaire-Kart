import { locale, linkLanguage } from './index.js';

// A browser can use either the address bar or the canonical link for sharing.
// hl selects the sender's artwork only. lang remains a deliberate launch override.
export function shareLanguage(language = locale, requested = linkLanguage()) {
  const address = new URL(location.href);
  const canonical = document.querySelector('link[rel=canonical]');
  const update = (url, show) => {
    if (show && language !== 'en') url.searchParams.set('hl', language);
    else if (url.searchParams.has('hl')) url.searchParams.delete('hl');
  };
  if (canonical) {
    const url = new URL(canonical.href);
    url.searchParams.delete('lang');
    update(url, true);
    canonical.href = url.href;
  }
  update(address, !requested || requested === 'auto');
  if (address.href !== location.href) {
    try { history.replaceState(history.state, '', address); } catch { /* embedded reader */ }
  }
}

// Only the public web entry pages have these cards. Bundled and retained
// copies must leave their launch URLs and offline manifests alone.
export function playCard(pairingCode = '') {
  const card = document.getElementById('bk-cards');
  if (!card) return;
  shareLanguage();
  // A phone can share the canonical URL. Keep a validated controller code
  // in its fragment only, out of preview requests and og:url.
  const canonical = document.querySelector('link[rel=canonical]');
  canonical.hash = pairingCode || '';
  const url = canonical.href.split('#')[0];
  const labels = JSON.parse(card.textContent);
  const translated = locale !== 'en' && labels[locale];
  const image = new URL('/assets/site/og' + (translated ? '.' + locale : '') + '.jpg', url).href;
  for (const [name, value] of Object.entries({ ...(translated || labels.en), image })) {
    for (const tag of document.querySelectorAll(`meta[property="og:${name}"],meta[name="twitter:${name}"]`))
      tag.content = value;
  }
  document.querySelector('meta[property="og:url"]').content = url;
  const description = document.querySelector('meta[name="description"]');
  if (description) description.content = (translated || labels.en).description;
}
