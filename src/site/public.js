// Start once per visitor page. Redirects, the protected privacy policy, and
// the admin site don't use this entry point.
import { startPage } from '../i18n/dom.js';
import { t, locale } from '../i18n/index.js';
import { inlineSelector, inlineSource, inlineParts, schemaCopy, textCopy, homeLabel } from './copy.js';

const picker = document.querySelector('.foot nav') || document.querySelector('body > footer') || document.querySelector('.read > main');
if (picker) picker.dataset.languagePicker = '';

await startPage(() => {
  if (locale === 'en') return;
  if (document.body.classList.contains('home')) {
    for (const node of document.querySelectorAll('.track [aria-label], .track [title], .track [alt], .racer, .racer [alt]')) {
      for (const attr of ['aria-label', 'title', 'alt']) {
        const original = node.getAttribute(attr);
        if (original) node.setAttribute(attr, homeLabel(original, t));
      }
    }
    // English hides the word “Track” on narrow cards. Give translators a
    // single short label so they can choose their own noun and word order.
    const guide = t('Track guide');
    if (guide !== 'Track guide') for (const link of document.querySelectorAll('.guide-link')) link.textContent = guide;
  }
  const og = document.querySelector('meta[property="og:locale"]');
  if (og) {
    const active = new Intl.Locale(locale).maximize();
    og.content = active.language + '_' + active.region;
  }
  for (const paragraph of document.querySelectorAll(inlineSelector)) {
    const source = inlineSource(paragraph);
    if (!source) continue;
    paragraph.translate = false;
    const translated = t(source);
    if (translated === source) continue;
    const parts = inlineParts(translated, paragraph.children);
    if (parts) paragraph.replaceChildren(...parts.map(part => {
      if (typeof part === 'string') return part;
      if (part.label != null) part.el.textContent = part.label;
      return part.el;
    }));
  }
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      script.textContent = JSON.stringify(schemaCopy(JSON.parse(script.textContent), t, locale));
    } catch { /* Invalid structured data mustn't prevent the page opening. */ }
  }
});

// Only fetch a plain-text souvenir if requested. Preserve the destination for
// link copying, alternate clicks, offline failures, and any unlocalized file.
if (locale !== 'en') for (const link of document.querySelectorAll('a[href$="pit-wall.txt"], a[href$="model-card.txt"]')) {
  link.addEventListener('click', async event => {
    if (event.defaultPrevented || event.button || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    const original = link.href;
    try {
      const response = await fetch(original, { signal: AbortSignal.timeout(5000) });
      if (!response.ok || !response.headers.get('content-type')?.includes('text/plain')) throw new Error();
      const translated = textCopy(await response.text(), t);
      const url = URL.createObjectURL(new Blob([translated], { type: 'text/plain;charset=utf-8' }));
      location.assign(url);
    } catch { location.assign(original); }
  });
}
