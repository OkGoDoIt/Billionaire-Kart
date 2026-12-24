/* Language is presentation state local to this device. This module also runs in the Node simulator.
   No simulation, save, room, or analytics module should rely on translated values. */
export const languages = Object.freeze({
  en: 'English', es: 'Español', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文',
  vi: 'Tiếng Việt', th: 'ไทย', ru: 'Русский', fr: 'Français', 'pt-BR': 'Português (Brasil)',
  de: 'Deutsch', ja: '日本語', pl: 'Polski', ko: '한국어', tr: 'Türkçe', uk: 'Українська',
  it: 'Italiano', id: 'Bahasa Indonesia', hi: 'हिन्दी', ar: 'العربية',
});
const key = 'bk-language';
export let locale = 'en', choice = 'auto', requestedLanguage = 'auto';
export let languageOverride;
let pack = Object.create(null), plurals;

export function matchLanguage(tag) {
  if (typeof tag !== 'string' || !tag || tag.length > 100) return;
  try {
    const lang = new Intl.Locale(tag.replaceAll('_', '-'));
    if (lang.language === 'zh') return lang.maximize().script === 'Hant' ? 'zh-Hant' : 'zh-Hans';
    if (lang.language === 'pt') return 'pt-BR';
    if (Object.hasOwn(languages, lang.language)) return lang.language;
  } catch { /* Bad preference. Continue to the next language. */ }
}

// Prefer the ordered language list. Some web views only supply the singular
// property. The formatting locale is a last resort, never a vote against a
// preferred language. A place alone cannot tell us what someone can read.
export function browserLanguages(browser = globalThis.navigator) {
  const tags = [...(Array.isArray(browser?.languages) ? browser.languages : []), browser?.language];
  if (!tags.some(matchLanguage)) {
    try { tags.push(Intl.DateTimeFormat().resolvedOptions().locale); } catch { /* English fallback */ }
  }
  return [...new Set(tags.filter(Boolean))];
}

export function languageOrder(preference, device = [], browser = []) {
  const tags = preference && preference !== 'auto' ? [preference] :
    [device, browser].flatMap(list => Array.isArray(list) ? list : []);
  return [...new Set([...tags.map(matchLanguage).filter(Boolean), 'en'])];
}

// Keep a requested region for speed and measurement preferences even when
// the wording comes from a shared pack, e.g. es-US and es-MX.
export function languageTag(raw) {
  if (raw === 'auto') return raw;
  if (matchLanguage(raw)) return new Intl.Locale(raw.replaceAll('_', '-')).toString();
}
export function linkLanguage() {
  return languageTag(new URLSearchParams(globalThis.location?.search).get('lang'));
}
export const readChoice = () => linkLanguage() || storedChoice();
export function storedChoice() {
  try { return matchLanguage(localStorage.getItem(key)) || 'auto'; } catch { return 'auto'; }
}

// A page reload reconstructs all cached sign textures and menus in one language.
// Only offer it from outside a live game. Use the URL if persistence is unavailable.
export function chooseLanguage(tag) {
  if (tag !== 'auto' && !Object.hasOwn(languages, tag)) return;
  const url = new URL(location.href);
  try {
    if (tag === 'auto') localStorage.removeItem(key);
    else localStorage.setItem(key, tag);
    url.searchParams.delete('lang');
  } catch { url.searchParams.set('lang', tag); }
  if (url.href === location.href) location.reload();
  else location.replace(url.href);
}

const variable = /\{([A-Za-z_][A-Za-z_0-9]*)\}/g;
export function variables(line) { return [...line.matchAll(variable)].map(m => m[1]).sort().join('|'); }
export function validEntry(source, target) {
  const slots = variables(source);
  const ok = line => typeof line === 'string' && !!line.trim() && variables(line) === slots;
  if (typeof target === 'string') return ok(target);
  return !!target && typeof target === 'object' && !Array.isArray(target) && Object.hasOwn(target, 'other') &&
    Object.entries(target).every(([k, v]) => /^(zero|one|two|few|many|other)$/.test(k) && ok(v));
}

/** Is there anything to show in place of the English in the code? */
export const translating = () => locale !== 'en' || Object.keys(pack).length > 0;

export function t(source, args) {
  if (typeof source !== 'string') return source;
  let line = pack[source] ?? source;
  if (typeof line === 'object') line = line[plurals.select(args?.count)] ?? line.other;
  return args ? line.replace(variable, (slot, name) => Object.hasOwn(args, name) ? String(args[name]) : slot) : line;
}

// Room and QR identities always use the server's original “Blue TV” label.
// Show the color as a separate identifier so it does not have to agree with
// the gender or case of each device in all the supported languages.
export function screenDevice(kind) {
  switch (kind) {
    case 'phone': return t('phone');
    case 'computer': return t('computer');
    case 'tablet': return t('tablet');
    case 'screen': return t('screen');
    case 'browser': return t('browser');
    case 'handheld': return t('handheld');
    default: return t(kind);
  }
}
export function screenLabel(label) {
  if (!label || locale === 'en') return label;
  const match = /^(Blue|Gold|Green|Red|Purple|Orange|Pink|Silver|Extra (\d+)) (TV|Mac|iPad|phone|handheld|tablet|PC|computer|browser|screen)$/.exec(label);
  if (!match) return t(label);
  const [, color, extra, device] = match;
  const colors = { Blue:t('Blue'), Gold:t('Gold'), Green:t('Green'), Red:t('Red'), Purple:t('Purple'),
    Orange:t('Orange'), Pink:t('Pink'), Silver:t('Silver') };
  return screenDevice(device) + ' · ' + (extra ? t('Extra {number}', {number:extra}) : colors[color]);
}

// Facts and buttons can use a bare name. Spanish headlines and challenges
// read as sentences, so restore the article where the course needs one.
export function trackInSentence(source) {
  const name = t(source);
  if (locale !== 'es' || !name) return name;
  if (/^(Circuito|Rally|Ascenso|Autódromo|Memorial|Gran Premio) /.test(name)) return 'el ' + name;
  if (/^Colinas /.test(name)) return 'las ' + name;
  if (/^Colonia /.test(name)) return 'la ' + name;
  return name;
}

// Canvas uses a CSS font string, but cannot resolve the page's custom
// properties. Use the same extended alphabet as the menus and load both
// subsets before measuring text that will become a permanent texture.
/* (always in quotes: a bare name that ends in a digit is no font at all, and the canvas would keep the last sign's) */
export function canvasFont(font) {
  return locale === 'vi' ? font.replaceAll('Luckiest Guy', 'Bangers').replace(/(["']?)\bFredoka\b\1/g, '"Baloo 2"') : font;
}
export function prepareLettering() {
  if (locale !== 'vi' || !globalThis.document?.fonts) return;
  return Promise.all(['40px "Bangers"', '600 20px "Baloo 2"'].map(f =>
    document.fonts.load(f, 'Việt').catch(() => {})));
}

// The worker is installed only *after* a first game launch. Put that
// successful, validated pack in the same scoped cache as the offline shell.
// An installed worker already captures subsequent loads, and versioned
// multiplayer copies and bundled shells have their own asset policies.
async function rememberFirstPack(url, res, messages) {
  if (!globalThis.navigator?.serviceWorker || navigator.serviceWorker.controller ||
      !globalThis.caches || globalThis.BKShell?.mode === 'bundled' ||
      !/^https?:$/.test(url.protocol) || ['localhost','127.0.0.1','[::1]'].includes(url.hostname) ||
      res.redirected || res.status !== 200 || /\b(no-store|private)\b/i.test(res.headers.get('Cache-Control') || '')) return;
  const scope = new URL('../../', import.meta.url);
  if (/\/v\/[0-9a-f]+\/$/.test(scope.pathname)) return;
  const cache = await caches.open('billionaire-kart:' + scope.href);
  await cache.put(url.href, Response.json(messages));
  if (/\/vi(?:\.pad)?\.json$/.test(url.pathname)) {
    const fonts = ['baloo-2-latin-wght', 'baloo-2-vietnamese-wght', 'bangers-latin-400', 'bangers-vietnamese-400'];
    await cache.addAll(fonts.map(name => new URL('assets/fonts/' + name + '-normal.woff2', scope)));
  }
}

// Lines put right since this copy of the game was made: { "<language>": { "<line in the code>": "<line>" } }. Only an app from
// a store ever gets some (docs/native/live-updates.md). The file is there and empty otherwise. English has no pack of its
// own, so its corrections are all there is.
async function corrections(tag, request, signal) {
  if (globalThis.BKShell?.mode !== 'bundled') return [];
  try {
    const res = await request(new URL('../../i18n/live.json', import.meta.url), { signal, cache: 'no-cache' });
    return Object.entries((await res.json())[tag]).filter(([source, target]) => validEntry(source, target) && !/<[a-z/!]/i.test(JSON.stringify(target)));
  } catch { return []; }   // none for this language, or a broken file: the game's own lines
}

export async function loadLanguage(preference = linkLanguage(), {
  device = globalThis.BKShell?.languages, browser = browserLanguages(),
  request = globalThis.fetch, timeout = 3000, site = false, pad = false,
} = {}) {
  // Only an explicit launch link follows this player through an in-game version change.
  languageOverride = languageTag(preference);
  requestedLanguage = languageOverride || storedChoice();
  choice = matchLanguage(requestedLanguage) || 'auto';
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout);
  // An older retained game may only have its full language pack. Prefer
  // that version's words over falling back to another language.
  const suffixes = site ? ['.site.json'] : pad ? ['.pad.json', '.json'] : ['.json'];
  try {
    for (const tag of languageOrder(requestedLanguage, device, browser)) {
      if (tag === 'en' || controller.signal.aborted) break;
      for (const suffix of suffixes) {
        try {
          const url = new URL('../../i18n/packs/' + tag + suffix, import.meta.url);
          const res = await request(url, { signal: controller.signal, cache: 'no-cache' });
          if (!res.ok) continue;
          const data = await res.json();
          if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
          const messages = Object.create(null);
          for (const [source, target] of Object.entries(data)) if (validEntry(source, target)) messages[source] = target;
          if (!Object.keys(messages).length) continue;
          for (const [source, target] of await corrections(tag, request, controller.signal)) if (source in messages) messages[source] = target;
          plurals = new Intl.PluralRules(tag);
          pack = messages;
          if (!site) rememberFirstPack(url, res, messages).catch(() => {});
          return locale = tag;
        } catch { /* Offline, malformed, or missing. Try the next preference within the same deadline. */ }
      }
    }
    const lines = Object.create(null);
    for (const [source, line] of await corrections('en', request, controller.signal)) if (typeof line === 'string') lines[source] = line;
    pack = lines;
    return locale = 'en';
  } finally { clearTimeout(timer); }
}

// A photo finish can separate two identical clock readings. Format the
// entire gap before embedding it in a verdict, story, or challenge.
export const fmtGap = seconds => seconds < .001 ? t('less than 1 ms')
  : seconds < 1 ? t('{time} ms', { time: Math.round(seconds * 1000) })
    : t('{time} s', { time: seconds.toFixed(1) });
export const points = count => t(count === 1 ? '{count} point' : '{count} points', { count });
