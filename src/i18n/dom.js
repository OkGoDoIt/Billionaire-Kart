import { choice, storedChoice, chooseLanguage, languages, locale, loadLanguage, t, translating } from './index.js';

// Keep the original for callers that send menu labels to a paired controller.
// Translation is text-only. It cannot add markup, touch URLs, or edit input values.
const originals = new WeakMap();
const excluded = 'script,style,code,pre,textarea,[translate=no],[contenteditable],.logo-top,.logo-main,.who-name,.who-name+small,.pj-name,.ol-name,.name-line,.qr-big-code,.hud-speed b,.hud-time,.trial-clock-time';
const attributes = ['aria-label', 'aria-description', 'aria-valuetext', 'placeholder', 'title', 'alt'];
export function sourceText(node) {
  if (node.nodeType === 3) {
    const entry = originals.get(node);
    return entry && node.data === entry.output ? entry.input : node.data;
  }
  return Array.from(node.childNodes, sourceText).join('');
}

function translated(input) {
  const text = input.trim();
  if (!text || !/[a-z]/i.test(text)) return input;
  const device = /^Controller (\d+)$/.exec(text);
  if (device) return input.replace(text, () => t('Controller {number}', { number: device[1] }));
  const target = t(text.replace(/\s+/g, ' '));
  return target === text.replace(/\s+/g, ' ') ? input : input.replace(text, () => target);
}

function localize(node) {
  if (node.nodeType === 3) {
    if (!/[a-z]/i.test(node.data) || node.parentElement?.closest(excluded)) return;
    const input = node.data;
    if (originals.get(node)?.output === input) return;
    const output = translated(input);
    if (input !== output) {
      originals.set(node, { input, output });
      node.data = output;
    }
  } else if (node.nodeType === 1 && !node.closest(excluded)) {
    for (const key of attributes) {
      const input = node.getAttribute(key);
      if (!input) continue;
      const output = translated(input);
      if (input !== output) node.setAttribute(key, output);
    }
    if (node.matches('meta[name=description],meta[name^="twitter:"][name$=":title"],meta[name^="twitter:"][name$=":alt"],meta[name^="twitter:"][name$=":description"],meta[property$=":description"],meta[property$=":title"],meta[property$=":alt"]')) {
      node.content = translated(node.content);
    }
  }
}

export function translateTree(root) {
  if (!translating()) return;
  localize(root);
  if (!root.firstChild) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, node =>
    node.nodeType === 1 && node.matches(excluded) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
  while (walker.nextNode()) localize(walker.currentNode);
}

// A + 文 stays recognizable even if the current language and its fonts are
// unfamiliar. Draw the two letters so this also works on a TV without CJK fonts.
export const languageIcon = '<svg aria-hidden="true" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M3 22 10 5l7 17M6 16h8"/><path d="M24 12v4m-6 0h14m-3 0c-1 7-5 12-12 15m3-11c2 5 6 9 12 11"/></svg>';

export function languageButton(open) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'language-shortcut';
  button.translate = false;
  button.title = t('Language') + ' · ' + languages[locale];
  button.setAttribute('aria-label', button.title);
  button.innerHTML = languageIcon;
  // Show what actually loaded even when Automatic is selected or a pack failed.
  button.append(languageBadge(locale));
  button.addEventListener('click', event => { event.stopPropagation(); open(); });
  return button;
}

// Keep the recovery choices at the start, then group familiar scripts.
const marks = {
  en: ['EN','sky'], es: ['ES','gold'], de: ['DE','hot'], fr: ['FR','sky'],
  id: ['ID','gold'], it: ['IT','mint'], pl: ['PL','hot'], 'pt-BR': ['PT','mint'],
  tr: ['TR','sky'], vi: ['VI','gold'], ru: ['Рус','mint'], uk: ['Укр','sky'],
  ar: ['ع','mint'], hi: ['हि','gold'], th: ['ก','sky'], ko: ['한','mint'], ja: ['あ','hot'],
  'zh-Hans': ['简','gold'], 'zh-Hant': ['繁','mint'],
};
function languageBadge(tag) {
  const badge = document.createElement('span');
  const [letters, color] = marks[tag] || [tag.toUpperCase(), 'sky'];
  badge.setAttribute('aria-hidden', 'true');
  badge.className = 'language-badge';
  badge.style.setProperty('--tint', 'var(--' + color + ')');
  badge.textContent = letters;
  return badge;
}

function languageOptions() {
  const ordered = [...new Set([...Object.keys(marks), ...Object.keys(languages)])];
  return [['auto', t('Automatic')], ...ordered.filter(tag => languages[tag]).map(tag => [tag, languages[tag]])];
}

// The site and game use identical choices. Gamepad focus and dialog dismissal
// belong to their respective screens.
export function languageRows(close) {
  return languageOptions().map(([tag, name]) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.translate = false;
    row.lang = tag === 'auto' ? locale : tag;
    row.setAttribute('aria-pressed', String(tag === choice));
    const label = document.createElement('span');
    label.dir = 'auto';
    label.textContent = name;
    if (tag !== 'auto') row.append(languageBadge(tag));
    else if (choice === 'auto') {
      const current = document.createElement('small');
      current.textContent = languages[locale];
      label.append(current);
    }
    row.append(label);
    row.onclick = () => tag === choice && tag === storedChoice() && (tag === 'auto' || tag === locale) ? close() : chooseLanguage(tag);
    return row;
  });
}

export function languagePicker() {
  const select = document.createElement('select');
  select.className = 'language-picker';
  select.translate = false;
  select.setAttribute('aria-label', t('Language'));
  for (const [tag, name] of languageOptions()) {
    const option = new Option(name, tag, false, tag === choice);
    option.lang = tag === 'auto' ? locale : tag;
    option.dir = 'auto';
    select.add(option);
  }
  select.addEventListener('change', () => chooseLanguage(select.value));
  return select;
}

let started;
export function startPage(beforeTraversal, preference, options) {
  if (typeof document === 'undefined') return Promise.resolve();
  return started ??= start(beforeTraversal, preference, options);
}
async function start(beforeTraversal, preference, options) {
  await loadLanguage(preference, { site: !!beforeTraversal, ...options });
  const root = document.documentElement;
  root.lang = locale;
  const manifest = document.querySelector('link[rel=manifest]');
  if (manifest && root.dataset.previews?.split(' ').includes(locale)) {
    manifest.href = new URL('manifest.' + locale + '.webmanifest', manifest.href);
  }
  if (locale === 'ar') root.dir = 'rtl';
  if (locale !== 'en') {
    root.style.setProperty('--you-label', JSON.stringify(t('You')));
    root.style.setProperty('--go-label', JSON.stringify(t('GO')));
  }
  await beforeTraversal?.();
  document.querySelector('[data-language-picker]')?.append(languagePicker());
  if (!translating()) return;
  translateTree(root);
  // Dynamic menus receive fresh text even when a view reuses an existing node.
  // Don't subscribe to animation styles, class changes, or value changes.
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) if (node.isConnected) translateTree(node);
      } else if (record.target.isConnected) localize(record.target);
    }
    observer.takeRecords(); // Ignore our own text and attribute changes.
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true, attributeFilter: attributes });
}
