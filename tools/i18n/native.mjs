/* Native, store and announcer vocabulary. node tools/i18n/native.mjs --write refreshes
   the two source inventories. The native builds also call this to compile their own tiny
   dictionaries. Keep store copy out of menu resources, and never translate wire ids. */
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, join, dirname } from 'node:path';
import assert from 'node:assert/strict';
import { VOICE } from '../../src/content/audio-manifest.js';
import { languages, matchLanguage, validEntry } from '../../src/i18n/index.js';
import { aptMessages, linuxInstaller } from './native-installer.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Windows can check out the same multiline metadata with CRLF line endings.
const read = p => readFileSync(resolve(root, p), 'utf8').replaceAll('\r\n', '\n');
const unique = a => [...new Set(a)].sort();
const all = (text, pattern) => [...text.matchAll(pattern)].map(m => m[1]);
const write = (file, content) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};
const swift = f => read('apps/apple/' + f + '.swift');
const desktop = f => read('apps/desktop/' + f + '.js');

// The files supplied to accessibility APIs and UIKit/AppKit menus are separate
// from the strings SwiftUI, Siri, Spotlight and Shortcuts look up automatically.
const apple = ['Shared/WaysIn', 'Shared/IconMenu', 'Shared/ExternalDisplay', 'iOS/GameViewController',
  'iOS/MenuBar', 'iOS/RoomCall', 'Widgets/RoomActivityView', 'Mac/MainMenu', 'Mac/ShareMenu', 'Mac/GameViewController']
  .flatMap(f => all(swift(f), /bkText\("([^"]+)"/g));
const phrases = all(swift('Shared/AppShortcuts'), /"([^"]*\\\(\.applicationName\)[^"]*)"/g)
  .map(line => line.replaceAll('\\(.applicationName)', '{app}').replaceAll('\\(\\.$track)', '{track}'));
assert.ok(phrases.length);
const [storeTracks, directTracks] = swift('Shared/TrackChoice').split('#if STORE_EDITION')[1].split('#else')
  .map(part => all(part, /^\s*\.\w+: "([^"]+)"/gm));
const tv = all(read('apps/apple/TV/Sources/GameController.m'), /NSLocalizedString\(@"([^"]+)"/g);
apple.push(...all(swift('Shared/GameCommand'), /"([A-Z][^"]*)"/g),
  ...all(swift('Mac/MainMenu'), /(?:menu|item|game)\((?:"\w+", )?"([A-Z][^"]+)"/g),
  ...all(swift('Shared/Intents'), /"([A-Z][^"]*)"/g).map(s => s.replaceAll('\\(\\.$track)', '{track}')),
  ...all(swift('Widgets/Widgets'), /(?:displayName|Label)\("([^"]+)"/g),
  ...all(swift('Shared/AppShortcuts'), /shortTitle: "([^"]+)"/g),
  ...all(swift('Shared/ExternalDisplay').split('static func backLabel(')[1].split('var backLabel:')[0], /"([A-Z][^"]*)"/g),
  'Up', 'Down', 'Left', 'Right', '{amount}% left', '{amount}% right');
const settings = all(read('apps/apple/iOS/Settings.bundle/Root.plist'), /<key>(?:Title|FooterText)<\/key>\s*<string>([^<]+)<\/string>/g);
const info = [...read('apps/apple/iOS/Info.plist').matchAll(/<key>(NS\w+UsageDescription|UIApplicationShortcutItemTitle)<\/key>\s*<string>([^<]+)<\/string>/g)]
  .map(([, id, value]) => [id === 'UIApplicationShortcutItemTitle' ? value : id, value]);

// Android's format strings allow positional arguments in any order. Author the same
// named fields as the web game and let aapt check the types at build time.
const argumentsByName = {
  update_line: ['provider'], update_no_store: ['provider'], shortcut_room_long: ['room'],
  shortcut_cup_long: ['cup', 'race', 'races'], shortcut_trial: ['track'], shortcut_trial_best: ['track', 'time'],
  room_open: ['code'], room_here: ['count'], room_joined: ['name'], app_new_line: ['version'],
};
const xml = read('apps/android/app/src/main/res/values/strings.xml');
const android = [...xml.matchAll(/<string name="([^"]+)">([^<]+)<\/string>|<plurals name="([^"]+)">([\s\S]*?)<\/plurals>/g)]
  .map(([, id, text, plural, items]) => {
    id ||= plural;
    text ||= items.match(/<item quantity="other">([^<]+)<\/item>/)[1];
    const tokens = {};
    const source = text.replaceAll("\\'", "'").replace(/%(\d+)\$[sd]/g, (token, i) => {
      const name = argumentsByName[id]?.[i - 1];
      assert.ok(name, 'Name the new Android argument ' + id + ' ' + token);
      tokens[name] = token;
      return '{' + name + '}';
    });
    return { id, source, tokens, plural: !!plural };
  });
assert.equal(android.length, all(xml, /<(?:string|plurals) name="([^"]+)">/g).length, 'missed Android resource');

const electron = ['main', 'window', 'windows', 'mac', 'mac-update', 'attention', 'linux-entry', 'details']
  .flatMap(f => all(desktop(f), /\bt\('([^']+)'/g));
electron.push(...all(desktop('linux-entry'), /field\('Comment', '([^']+)'/g),
  ...all(desktop('linux-entry'), /\['\w+', '([A-Z][^']+)'\]/g));
electron.push(...all(desktop('window').split('function menuTemplate')[1].split('const template =')[0] +
  desktop('window').split('const template =')[1].split('// Hidden groups')[0], /'([A-Z][^']*)'/g).filter(s => !s.startsWith('Cmd+')));
export const presence = read('apps/desktop/steam/rich-presence.vdf');
const steam = all(presence, /"#\w+"\s+"([^"]+)"/g);
const prompts = [...read('apps/desktop/scripts/installer.iss').matchAll(/^en\.(\w+)=(.+)$/gm)].map(m => m.slice(1));
const snap = read('apps/desktop/linux/snapcraft.yaml');
export const snapFields = {
  summary: snap.match(/^summary: (.+)$/m)[1],
  description: snap.match(/^description: \|\n((?:  .+\n)+)/m)[1].trim().replace(/\n +/g, ' '),
};
export const dragText = 'Drag Billionaire Kart to Applications.';
const macUsage = [...read('apps/desktop/scripts/package.mjs').matchAll(/(NS\w+UsageDescription): '([^']+)'/g)].map(m => m.slice(1));
const metadata = [...steam, ...aptMessages, ...Object.values(snapFields), dragText,
  ...macUsage.map(([, source]) => source),
  ...prompts.map(([, source]) => source),
  ...all(read('apps/desktop/linux/launch.sh'), /say="([^"]+)"/g),
  ...all(read('apps/desktop/scripts/deb.mjs'), /', ' ([A-Z][^']+)'/g)];
export const kits = ['apps/apple/iOS/BillionaireKart.gamekit/gameCenterResources.json', 'editions/store/gameCenterResources.json'].map(p => JSON.parse(read(p)).resources);
for (const gamekit of kits) for (const [kind, groups] of Object.entries(gamekit)) if (kind.endsWith('Localizations')) {
  for (const group of Object.values(groups)) for (const loc of group) if (loc.locale === 'en-US') {
    for (const key of ['name', 'description', 'beforeEarnedDescription', 'afterEarnedDescription']) if (loc[key]) metadata.push(loc[key]);
  }
}
const listing = read('apps/apple/AppStore/listing.md').split('## Age rating')[0];
const descriptions = all(listing, /```text\n([\s\S]+?)\n```/g);
assert.equal(descriptions.length, 2);
export const listingFields = {
  subtitle: listing.match(/\| Subtitle [^|]+\| ([^|]+?) \|/)[1],
  promotionalText: listing.match(/^## Promotional text.*\n\n(.+)$/m)[1],
  keywords: listing.match(/^## Keywords.*\n\n(.+)$/m)[1],
  ios: descriptions[0], mac: descriptions[1],
};
metadata.push(...Object.values(listingFields).flatMap(s => s.split(/\n+/)).map(s => s.replace(/^• /, '')));

// Store drafts use the same paragraphs as App Store Connect where the source
// matches. Keep platform-specific differences and owner-review fields separate.
export const betaFallback = read('apps/apple/scripts/testflight.mjs').match(/const whatsNew = .*\|\| '([^']+)'/)[1];
const draft = read('docs/native/steam.md').split('## The store page (draft)')[1].split('\n### Pictures')[0];
const requirements = [...draft.split('**System requirements**')[1].matchAll(/^\| (\w+) \| (.+?) \| (.+?) \|$/gm)];
assert.deepEqual(requirements.map(r => r[1]), ['System', 'Memory', 'Graphics', 'Storage', 'Network']);
export const storeDraft = {
  short: draft.match(/^\| Short description \| (.+) \|$/m)[1],
  about: all(draft.split('**About this game**')[1].split('**System requirements**')[0], /^> ?(.*)$/gm)
    .map(s => s.replace(/^\*\*(.+)\*\*$/, (_, heading) => heading.toUpperCase()).replaceAll("'", '’')),
  requirements: requirements.map(([, field, windows, linux]) => ({ field, windows, linux })),
  content: draft.match(/^\*\*Content:\*\* (.+)$/m)[1],
  disclosure: draft.match(/\*\*AI, for the content survey:\*\* "([^"]+)"/)[1].replace(/\s+/g, ' '),
};
assert.ok(storeDraft.about.length);
metadata.push(betaFallback, storeDraft.short, storeDraft.disclosure, storeDraft.content,
  ...storeDraft.about.filter(Boolean).map(s => s.replace(/^- /, '')),
  ...storeDraft.requirements.flatMap(r => [r.windows, r.linux]));

const native = unique([...apple, ...tv, ...phrases, ...storeTracks, ...directTracks, ...settings, ...info.map(i => i[1]),
  ...android.map(a => a.source), ...electron, ...metadata]);
const lines = Object.fromEntries([...read('tools/gen-audio.mjs').split('const VOICE_LINES = [')[1].split('];')[0]
  .matchAll(/\['([^']+)', '([^']+)'\]/g)].map(m => m.slice(1)));
assert.deepEqual(Object.keys(lines).sort(), Object.keys(VOICE).sort(), 'announcer script and audio manifest disagree');
const voice = unique([...Object.values(lines), ...directTracks.map(s => s + '!'), ...storeTracks.map(s => s + '!')]);

function checkSources(update) {
  const start = JSON.parse(read('tools/i18n/start.json'));
  const shell = unique([...apple, ...tv, ...settings, ...info.map(i => i[1]), ...android.map(a => a.source), ...electron,
    ...prompts.filter(([key]) => key === 'DesktopShortcut').map(([, source]) => source)])
    .filter(key => !start.includes(key) && !key.includes('{count} players here'));
  for (const [surface, rows] of Object.entries({ native, voice, shell })) {
    const path = join(root, surface === 'shell' ? 'tools/i18n' : 'i18n/sources', surface + '.json');
    const data = JSON.stringify(rows, null, 2) + '\n';
    if (update) write(path, data);
    else assert.ok(read(path) === data, path + ' needs node tools/i18n/native.mjs --write');
    console.log(surface + ':', rows.length, 'unique strings');
  }
  linuxInstaller(readCatalogs(), update);
}

export function readCatalogs() {
  const catalogs = {};
  for (const tag of Object.keys(languages)) {
    const file = join(root, 'i18n/locales', tag, 'native.json');
    if (tag === 'en') continue;
    // Store listings, achievements and voice shortcuts share many messages
    // with the game. Keep the shell-specific overrides authoritative.
    const entries = {};
    for (const name of readdirSync(dirname(file)).sort()) {
      if (!name.endsWith('.json') || name === 'native.json') continue;
      for (const [key, target] of Object.entries(JSON.parse(read(join(dirname(file), name))))) {
        if (native.includes(key)) entries[key] = target;
      }
    }
    if (existsSync(file)) Object.assign(entries, JSON.parse(read(file)));
    for (const [key, target] of Object.entries(entries)) {
      assert.ok(validEntry(key, target), file + ': invalid text or changed fields in ' + key);
      assert.ok(typeof target === 'string' || android.some(a => a.plural && a.source === key), file + ': unexpected plural in ' + key);
      for (const text of typeof target === 'string' ? [target] : Object.values(target)) {
        assert.ok(!/[\r\n\0]/.test(text), file + ': line break or NUL in ' + key);
      }
    }
    if (Object.keys(entries).length) catalogs[tag] = entries;
  }
  return catalogs;
}

const quoted = s => JSON.stringify(s);
const shortcut = line => line.replaceAll('{app}', '${applicationName}').replaceAll('{track}', '${track}');
const values = keys => unique(keys).map(s => [s, s]);
const strings = (file, rows, dict, transform = s => s) => {
  const body = rows.map(([key, source]) =>
    quoted(transform(key)) + ' = ' + quoted(transform(dict[source] || source)) + ';').join('\n');
  if (body) write(file, body + '\n');
};

export function appleResources(folder, target, store, catalogs) {
  const app = target === 'ios' || target === 'mac';
  const tracks = store ? storeTracks : directTracks;
  const locales = { en: {}, ...catalogs };
  // Electron ships regional folders such as es_419 and zh_TW. macOS can pick
  // those first, where the Direct installer also writes the Finder name.
  if (target === 'electron' && existsSync(folder)) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.endsWith('.lproj')) continue;
      const name = entry.name.slice(0, -'.lproj'.length);
      const tag = matchLanguage(name);
      if (tag && locales[tag]) locales[name] = locales[tag];
    }
  }
  for (const [tag, dict] of Object.entries(locales)) {
    const path = join(folder, tag + '.lproj');
    if (target === 'electron') {
      strings(join(path, 'InfoPlist.strings'), macUsage, dict);
      continue;
    }
    const labels = target === 'tv' ? tv : [...apple, ...tracks];
    strings(join(path, 'Localizable.strings'), values(labels), dict, s => s.includes('{track}') && !s.includes('{time}') ? shortcut(s) : s);
    if (app) strings(join(path, 'AppShortcuts.strings'), values(phrases), dict, shortcut);
    if (target === 'ios') {
      strings(join(path, 'InfoPlist.strings'), info, dict);
      if (store) strings(join(folder, 'Settings.bundle', tag + '.lproj', 'Root.strings'), values(settings), dict);
    }
  }
}

const escapeXml = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('"', '\\"').replace(/^([@?])/, '\\$1');

export function androidResources(folder, catalogs) {
  const available = ['en'];
  for (const [tag, dict] of Object.entries(catalogs)) {
    const rows = [];
    for (const { id, source, tokens, plural } of android) {
      const value = dict[source];
      if (!value) continue;
      const format = s => escapeXml(s.replaceAll('%', '%%').replace(/\{(\w+)\}/g, (_, name) => tokens[name]));
      if (!plural) rows.push('  <string name="' + id + '">' + format(value) + '</string>');
      else {
        rows.push('  <plurals name="' + id + '">');
        for (const [quantity, text] of Object.entries(typeof value === 'string' ? { other: value } : value)) {
          rows.push('    <item quantity="' + quantity + '">' + format(text) + '</item>');
        }
        rows.push('  </plurals>');
      }
    }
    if (!rows.length) continue;
    available.push(tag);
    const qualifier = tag.startsWith('zh-') ? 'b+' + tag.replace('-', '+') : tag === 'pt-BR' ? 'pt' : tag === 'id' ? 'in' : tag;
    write(join(folder, 'values-' + qualifier, 'strings.xml'), '<resources>\n' + rows.join('\n') + '\n</resources>\n');
  }
  write(join(folder, 'xml/bk_locales.xml'), '<locale-config xmlns:android="http://schemas.android.com/apk/res/android">\n' +
    available.map(tag => '  <locale android:name="' + tag + '"/>').join('\n') + '\n</locale-config>\n');
}

export function desktopResources(folder, catalogs) {
  const out = {};
  for (const [tag, dict] of Object.entries(catalogs)) {
    const entries = unique(electron).filter(key => dict[key]).map(key => [key, dict[key]]);
    if (entries.length) out[tag] = Object.fromEntries(entries);
  }
  write(join(folder, 'native-words.json'), JSON.stringify(out) + '\n');
}

// Inno Setup has different sets of translations in different 6.x releases.
// Keep the localized shortcut and save-retention message if the compiler
// falls back to English for its own system messages.
export function installerResources(folder, compiler, catalogs) {
  const inno = {
    es:['Spanish','0C0A'], 'zh-Hans':['ChineseSimplified','0804'], 'zh-Hant':['ChineseTraditional','0404'],
    vi:['Vietnamese','042A'], th:['Thai','041E'], ru:['Russian','0419'], fr:['French','040C'],
    'pt-BR':['BrazilianPortuguese','0416'], de:['German','0407'], ja:['Japanese','0411'], pl:['Polish','0415'],
    ko:['Korean','0412'], tr:['Turkish','041F'], uk:['Ukrainian','0422'], it:['Italian','0410'],
    id:['Indonesian','0421'], hi:['Hindi','0439'], ar:['Arabic','0401'],
  };
  const names = ['[Languages]'], options = ['[LangOptions]'], system = ['[Messages]'], messages = ['[CustomMessages]'];
  for (const [tag, words] of Object.entries(catalogs)) {
    const [name, id] = inno[tag], code = tag.replace('-', '');
    const file = existsSync(join(compiler, 'Languages', name + '.isl')) ? 'Languages\\' + name + '.isl' : 'Default.isl';
    names.push('Name: "' + code + '"; MessagesFile: "compiler:' + file + '"');
    options.push(code + '.LanguageName=' + languages[tag], code + '.LanguageID=$' + id);
    if (tag === 'ar') options.push(code + '.RightToLeft=yes');
    for (const [key, source] of prompts) {
      const value = words[source] || source;
      assert.ok(!/[\r\n{}]/.test(value), tag + ' invalid installer message');
      assert.deepEqual(value.match(/%./g), source.match(/%./g), tag + ' changed Inno placeholders');
      (key === 'ConfirmUninstall' ? system : messages).push(code + '.' + key + '=' + value);
    }
  }
  write(join(folder, 'installer-languages.iss'), '\ufeff' + [...names, ...options, ...system, ...messages].join('\r\n') + '\r\n');
}

// Node resolves symlinks in the module URL but can leave them in argv[1].
// Older Node 22 and 24 releases don't expose import.meta.main.
if (import.meta.main ?? (process.argv[1] && existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url)))) {
  const [mode, folder, target, edition] = process.argv.slice(2);
  const catalogs = readCatalogs();
  if (mode === '--android') androidResources(folder, catalogs);
  else if (mode === '--apple') appleResources(folder, target, edition === 'store', catalogs);
  else if (mode === '--desktop') desktopResources(folder, catalogs);
  else checkSources(mode === '--write');
}
