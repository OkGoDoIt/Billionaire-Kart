// Start once per visitor page. Redirects, the protected privacy policy, and
// the admin site don't use this entry point.
import { startPage, languageButton, languageIcon, languageRows } from '../i18n/dom.js';
import { t, locale, languages, linkLanguage } from '../i18n/index.js';
import { textCopy } from './copy.js';
import { prepareCopy } from './localize.js';
import { shareLanguage } from '../i18n/share-language.js';

// A copied link can show a Spanish card to a Vietnamese reader. Start with
// the normal keys, so the reader's choice also wins for titles and re-shares.
for (const field of document.head.querySelectorAll('[data-share-source]')) {
  if (field.localName === 'title') field.textContent = field.dataset.shareSource;
  else field.content = field.dataset.shareSource;
  delete field.dataset.shareSource;
}

const picker = document.querySelector('.foot nav') || document.querySelector('body > footer') || document.querySelector('.read > main');
if (picker) picker.dataset.languagePicker = '';
const preview = linkLanguage();
const guide = document.querySelector('select#platform') && document.querySelector('main');
let finish;
await startPage(async () => {
  if (!guide) { finish = prepareCopy(); return; }
  const { watchGuide } = await import('./guide-localize.js');
  watchGuide(guide, preview && previewLink);
});
finish?.();
if (document.documentElement.dataset.previews) shareLanguage(locale, preview);

// The closed control names the language on the page. The native menu keeps
// the reader's actual preference, including Automatic and unavailable packs.
const select = picker?.closest('footer')?.querySelector('select.language-picker');
if (select) {
  const control = document.createElement('label');
  control.className = 'footer-language';
  control.translate = false;
  control.innerHTML = languageIcon;
  const name = document.createElement('span');
  name.className = 'language-name';
  name.dir = 'auto';
  name.textContent = languages[locale];
  select.setAttribute('aria-label', t('Language') + ' · ' + name.textContent);
  select.replaceWith(control);
  control.append(name, select);
}

// A preview on the landing page should carry through Play and the guides.
// Never append it to a share URL, an external site, or a player's saved choice.
function previewLink(link) {
  const raw = link.getAttribute('href');
  if (!raw || raw.startsWith('#') || link.hasAttribute('download')) return;
  const url = new URL(link.href);
  if (url.origin !== location.origin || !/^\/(?:play|pad\/|(?:quiz|tracks|support|download)\/(?:[a-z0-9-]+\/)?)?$/.test(url.pathname)) return;
  url.searchParams.set('lang', preview);
  link.setAttribute('href', raw.split(/[?#]/, 1)[0] + url.search + url.hash);
}
if (preview) for (const link of document.links) previewLink(link);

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
    list.append(...languageRows(() => dialog.close()));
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
