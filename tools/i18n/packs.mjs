/* Compile only the data a player can see. Store builds must never carry the
   replaced originals, even as lookup keys. Authoring files stay out of releases. */
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audioPacks } from './voices.mjs';
import { gzipSync } from 'node:zlib';
import { languages, matchLanguage, validEntry } from '../../src/i18n/index.js';

// The retry button must still make sense if main.js, a dependency, or the
// translation request itself failed. Only these six labels ship inline.
const startup = ['Loading Billionaire Kart', "The game didn't load.", 'Reload', 'Try again',
  '3D graphics are unavailable. Try another browser.', '3D graphics are unavailable. Try restarting the app.'];
export function launchCopy(out) {
  const read = p => JSON.parse(readFileSync(join(out,p),'utf8'));
  const labels = {en:startup}, manifest=read('manifest.webmanifest'), manifests={};
  for (const tag of Object.keys(languages)) {
    if (tag==='en') continue;
    const pack=read('i18n/packs/'+tag+'.json');
    labels[tag]=startup.map(key=>pack[key]);
    const description=pack[manifest.description];
    if (![...labels[tag],description].every(value=>typeof value==='string' && value.length))
      throw Error('Missing launch or installation copy for '+tag);
    const url='manifest.'+tag+'.webmanifest';
    const related=manifest.related_applications.map(item=>item.platform==='webapp'
      ? {...item,url:new URL(url,item.url).href,id:manifest.id} : item);
    manifests[url]={...manifest,lang:tag,dir:tag==='ar'?'rtl':'ltr',description,related_applications:related};
  }
  const file=join(out,'index.html'), html=readFileSync(file,'utf8');
  const marker='/* launch copy */ null';
  if(!html.includes(marker)) throw Error('Missing boot translation marker');
  // matchLanguage only depends on the available language keys. Reuse the same
  // matcher before the module graph loads, including both Chinese scripts.
  const data=JSON.stringify(labels).replaceAll('<','\\u003c');
  // The compiler itself may be checked out with Windows line endings.
  const matcher=String(matchLanguage).replaceAll('\r\n','\n');
  writeFileSync(file,html.replace(marker,()=>`(() => {const languages=${data};return [languages,${matcher}]})()`));
  return manifests;
}

export function compile(root, out, edition = '', report = false) {
  const base = join(root, 'i18n'), read = p => JSON.parse(readFileSync(join(base, p), 'utf8'));
  const source = name => read('sources/' + name + '.json');
  const store = edition === 'store';
  const exclude = store ? 'regularOnly' : 'storeOnly';
  const voice = store ? ['Apple Park!', 'WeWork Memorial!'] : ['Cupertino Circuit!', 'WeWere Memorial!'];
  const omit = new Set([...source('game-editions')[exclude], ...source('scenery-editions')[exclude], ...voice]);
  const game = new Set(['game','scenery','voice','pad'].flatMap(source));
  const controller = new Set(['pad', 'pad-host'].flatMap(source));
  // Public pages show the leaderboard and a language picker. Leave the
  // game's HUD, menus, announcer, and course textures out of their download.
  const site = new Set([...source('public'), 'Language', 'Automatic', 'Close', 'GO', 'Racer', '{first} {last}',
    ...[...game].filter(k => /^@(first|last|title) /.test(k))]);
  const all = new Set([...game, ...site]);
  const dest = join(out, 'i18n/packs');
  mkdirSync(dest, { recursive: true });
  for (const tag of Object.keys(languages)) {
    const folder = join(base, 'locales', tag);
    if (tag === 'en' || !existsSync(folder)) continue;
    const messages = Object.create(null), web = Object.create(null), pad = Object.create(null);
    // Shared words, such as “Rich List”, can already have an approved shell
    // translation. A game- or site-specific translation takes precedence.
    const native = Object.create(null);
    for (const name of readdirSync(folder).sort()) {
      if (!name.endsWith('.json')) continue;
      // The Store shell never offers to install the web app from a browser.
      if (store && name === 'install.json') continue;
      const data = read('locales/' + tag + '/' + name);
      for (const [key, target] of Object.entries(data)) {
        if (!validEntry(key, target)) throw Error(tag + '/' + name + ' invalid translation: ' + key);
        // The standalone web controller can also receive a store game's
        // aliases. Never ship this combined vocabulary inside an app.
        if (!store && controller.has(key) && name !== 'native.json') pad[key] = target;
        if (name === 'native.json') {
          if (game.has(key) && !omit.has(key) && typeof target === 'string') native[key] = target;
          continue;
        }
        if (name === 'links.json' && !game.has(key)) continue;
        if (omit.has(key) || !all.has(key)) continue;
        if (Object.hasOwn(web, key) && JSON.stringify(web[key]) !== JSON.stringify(target))
          throw Error(tag + '/' + name + ' conflicts with another batch: ' + key);
        web[key] = target;
        if (game.has(key)) messages[key] = target;
      }
    }
    for (const [key, target] of Object.entries(native)) {
      messages[key] ??= target;
      web[key] ??= target;
      if (controller.has(key)) pad[key] ??= target;
    }
    const save = (path, data) => {
      const file = JSON.stringify(data);
      writeFileSync(join(dest, tag + path + '.json'), file);
      return gzipSync(file).length;
    };
    const voiceHash = audioPacks(root, dest, tag, store);
    if (voiceHash) messages['@voice'] = voiceHash;
    const bytes = save('', messages);
    if (!store) {
      save('.site', Object.fromEntries(Object.entries(web).filter(([k]) => site.has(k))));
      save('.pad', pad);
    }
    if (report) console.log(tag, Object.keys(web).length, 'entries,', bytes, 'gzip bytes for the game');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  compile(process.cwd(), process.cwd(), '', true);
}
