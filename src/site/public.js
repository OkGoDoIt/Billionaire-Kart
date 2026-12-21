// Start once per visitor page. Redirects, the protected privacy policy, and
// the admin site don't use this entry point.
import { startPage, languageButton, languageOptions } from '../i18n/dom.js';
import { t, locale, choice, chooseLanguage } from '../i18n/index.js';
import { inlineSelector, inlineSource, inlineParts, schemaCopy, supportAnswers, textCopy, homeLabel } from './copy.js';

const picker = document.querySelector('.foot nav') || document.querySelector('body > footer') || document.querySelector('.read > main');
if (picker) picker.dataset.languagePicker = '';
let answers;

await startPage(() => {
  if (locale === 'en') return;
  if (document.querySelector('main.sheet > details')) answers = supportAnswers(document.querySelector('main.sheet'));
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
});

if (locale !== 'en') {
  const metadata = source => answers?.get(source)?.() ?? t(source);
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      script.textContent = JSON.stringify(schemaCopy(JSON.parse(script.textContent), metadata, locale));
    } catch { /* Invalid structured data mustn't prevent the page opening. */ }
  }
}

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

// The corner shortcut opens the choices in one tap. Keep the footer's native
// select for readers who are already at the bottom of the page.
const hero = document.querySelector('.home .hero');
if (hero) {
  const shortcut = languageButton(() => {
    const dialog = document.createElement('dialog');
    dialog.className = 'site-languages';
    dialog.translate = false;
    dialog.setAttribute('aria-labelledby', 'language-heading');
    const close = document.createElement('button');
    close.className = 'language-close';
    close.textContent = '×';
    close.setAttribute('aria-label', t('Close'));
    close.onclick = () => dialog.close();
    const title = document.createElement('h2');
    title.id = 'language-heading';
    title.textContent = t('Language');
    const list = document.createElement('div');
    for (const [tag, name] of languageOptions()) {
      const row = document.createElement('button');
      row.textContent = name;
      row.lang = tag === 'auto' ? locale : tag;
      row.dir = 'auto';
      row.setAttribute('aria-pressed', String(tag === choice));
      row.onclick = () => tag === choice ? dialog.close() : chooseLanguage(tag);
      list.append(row);
    }
    dialog.append(close, title, list);
    dialog.addEventListener('click', e => {
      if (e.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => { dialog.remove(); shortcut.focus({ preventScroll:true }); });
    document.body.append(dialog);
    dialog.showModal();
  });
  shortcut.setAttribute('aria-haspopup', 'dialog');
  hero.prepend(shortcut);
}
