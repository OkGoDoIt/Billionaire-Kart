/* Broad functional checks for the preference chain, malformed downloads, pack
   isolation, substitutions, cross-locale game identity, and spoken cue fallback. */
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compile, launchCopy } from './packs.mjs';
import { digest, lines, storeLines, recordingFile, scripts } from './voices.mjs';
import { browserLanguages, loadLanguage, languages, languageOrder, locale, matchLanguage, screenLabel, t, translating, validEntry } from '../../src/i18n/index.js';
import { words } from '../../src/content/handles.js';
import { handleName, displayTitle, handlePart } from '../../src/i18n/handles.js';
import { challengeLines, verdict } from '../../src/ui/challenge.js';
import { feedLine } from '../../src/ui/symbols.js';
import { Announcer, scriptFor } from '../../src/audio/announcer.js';
import { VOICE } from '../../src/content/audio-manifest.js';
import { TRACKS } from '../../src/content/tracks.js';
import { ITEMS } from '../../src/race/items.js';
import { RACERS } from '../../src/content/racers.js';
import { keyLabel, keyName } from '../../src/core/keyboard.js';

assert.deepEqual(browserLanguages({language:'vi-VN',languages:[]}), ['vi-VN']);
assert.deepEqual(browserLanguages({language:'en-US',languages:['es-MX','vi','en-US']}), ['es-MX','vi','en-US']);
assert.deepEqual(languageOrder('auto', ['vi-VN'], ['en-US']), ['vi','en']);
assert.deepEqual(languageOrder('auto', ['en-US'], ['vi-VN']), ['en','vi']);
assert.deepEqual(languageOrder('auto', ['fr-CA','es-MX'], ['de','en-US','fr']), ['fr','es','de','en']);
assert.deepEqual(languageOrder('auto', [], ['xx','en-GB','es']), ['en','es']);
assert.deepEqual(languageOrder('en', ['es'], ['fr']), ['en']);
for (const [key, tag] of Object.entries({zh:'zh-Hans', 'zh-TW':'zh-Hant', 'zh-HK':'zh-Hant', 'zh-MO':'zh-Hant',
  'zh-Hans-TW':'zh-Hans', 'zh-Hant-CN':'zh-Hant', 'pt_PT':'pt-BR', 'es-419':'es', 'in-ID':'id', 'th-TH-u-nu-thai':'th'})) assert.equal(matchLanguage(key), tag);
for (const bad of ['../../foo','constructor', {}, null, 'x-fake']) assert.equal(matchLanguage(bad), undefined);
assert.equal(validEntry('Join {room}', 'Rejoindre {name}'), false);
assert.equal(validEntry('Join {room}', 'Rejoindre {room} {room}'), false);
assert.equal(validEntry('Join {room}', { few: '{room}' }), false);
const res = data => ({ ok:true, json:async () => data });
const tried = [];
const request = async url => {
  tried.push(url.pathname.split('/').at(-1));
  if (tried.length === 1) throw Error('offline');
  if (tried.length === 2) return res([]);
  return res({ 'Join {room}':'Играть в {room}', 'Bad {key}':'No slot',
    '{count} players': { one: '{count} игрок', few: '{count} игрока', many: '{count} игроков', other:'{count} игрока' } });
};
await loadLanguage('auto', { device:['zh-HK','fi','de'], browser:['ru','fr'], request });
assert.deepEqual(tried, ['zh-Hant.json','de.json','ru.json']);
assert.equal(t('Join {room}',{room:'$&{foo}'}), 'Играть в $&{foo}');
assert.equal(t('Bad {key}', { key:'test' }), 'Bad test');
for (const [count, word] of [[1,'игрок'], [3,'игрока'], [11,'игроков'], [21,'игрок']]) assert.equal(t('{count} players',{count}), count + ' ' + word);
// A reordered sentence must still show a name verbatim and never execute markup.
await loadLanguage('es', { request:async () => res({
  'Beat {points}':'Meta: {points}', '{count} point':'{count} punto', '{count} points':'{count} puntos',
  'Seed Round Cup':'Copa Capital Semilla', 'Challenge beaten by {gap}':'Victoria por {gap}',
  '{name} got you with {item}':'Con {item} te dio {name}<b>', Coin:'<img>',
}) });
const goal = { mode:'cup', cup:'seed', points:1, cc:150, cupDef:{ name:'Seed Round Cup' } };
assert.deepEqual(challengeLines(goal), ['Meta: 1 punto', 'Copa Capital Semilla · 150cc']);
assert.deepEqual(verdict(goal, { cupId:'seed', points:5 }), { beat:true, text:'Victoria por 4 puntos' });
assert.equal(feedLine('{name} got you with {item}', { first:'{item}<Bob>' }, 'Coin'),
  'Con &lt;img&gt; te dio <b><span class="who-name">{item}&lt;Bob&gt;</span></b>&lt;b&gt;');
await loadLanguage('es', { request:async () => ({ ok:false }) });
assert.equal(locale, 'en');
assert.equal(t('Join {room}', {room:'Dave'}), 'Join Dave');
await loadLanguage('es', { timeout:10, request:(_, {signal}) => new Promise((resolve,reject) => signal.addEventListener('abort',reject)) });
assert.equal(locale, 'en');
const retained = [];
await loadLanguage('auto', { device:['vi-VN', 'es'], pad:true, request:async url => {
  retained.push(url.pathname.split('/').at(-1));
  return url.pathname.endsWith('.pad.json') ? {ok:false} : res({ Start:'Bắt đầu' });
} });
assert.deepEqual(retained, ['vi.pad.json','vi.json']);
assert.equal(t('Start'), 'Bắt đầu');

// Lines put right in an app from a store lie over what it shipped with, English included. A bad line, or a bad file, changes
// nothing, and a browser never asks for them.
const shipped = { 'Quick Race':'Carrera rápida', 'Join {room}':'Entrar en {room}', Options:'Opciones', Start:'Empezar' };
const fixed = {
  es: { 'Quick Race':'Carrera exprés', 'Join {room}':'Entrar en {name}', Options:'<img src=x>Opciones', Start:' ', 'A new line':'Una línea nueva' },
  en: { 'Quick Race':'Fast Race', 'Join {room}':'Join', Options:'Options</b>', Start:{ other:'Go' } },
};
async function correct(tag, live) {
  const asked = [];
  await loadLanguage(tag, { request:async url => {
    asked.push(url.pathname.split('/').at(-1));
    return asked.at(-1) !== 'live.json' ? res(shipped) : live ? { ok:true, json:async () => JSON.parse(live) } : { ok:false, json:async () => { throw Error('404'); } };
  } });
  return [asked, ['Quick Race','Join {room}','Options','Start','A new line'].map(line => t(line))];
}
const spanish = [...Object.values(shipped), 'A new line'], english = [...Object.keys(shipped), 'A new line'];
globalThis.BKShell = { mode:'bundled' };
try {
  assert.deepEqual(await correct('es', JSON.stringify(fixed)), [['es.json','live.json'], ['Carrera exprés', ...spanish.slice(1)]]);
  assert.deepEqual(await correct('en', JSON.stringify(fixed)), [['live.json'], ['Fast Race', ...english.slice(1)]]);
  assert.ok(translating());   // or nothing on the page would change
  for (const live of ['{}', '{"en":{', 'null', '[]', '{"es":7,"en":null}', undefined]) {
    assert.deepEqual((await correct('es', live))[1], spanish, 'es: ' + live);
    assert.deepEqual((await correct('en', live))[1], english, 'en: ' + live);
    assert.ok(!translating());
  }
} finally { delete globalThis.BKShell; }
assert.deepEqual(await correct('es', JSON.stringify(fixed)), [['es.json'], spanish]);
assert.deepEqual(await correct('en', JSON.stringify(fixed)), [[], english]);

const titles = new Set([...words.title, ...words.first.flatMap(f => words.last.map(l => f + ' ' + l))]);
const folder = mkdtempSync(join(tmpdir(), 'bk-i18n-'));
const json = p => JSON.parse(readFileSync(p));
assert.deepEqual(new Set(json('i18n/sources/voice.json')), scripts);
const source = name => json('i18n/sources/' + name + '.json');
const gameKeys = new Set(['game','scenery','pad'].flatMap(source));
const siteKeys = source('public');
const padKeys = new Set(['pad','pad-host'].flatMap(source));
function requireKeys(tag, surface, pack, keys) {
  const missing = keys.filter(key => !Object.hasOwn(pack, key));
  assert.equal(missing.length, 0, tag + ' ' + surface + ' omits ' + missing.length + ' messages, starting with ' + missing[0]);
}
try {
  const state = () => JSON.stringify([RACERS,TRACKS,ITEMS]);
  const original = state();
  for (const edition of ['', 'store']) {
    const root = join(folder, edition || 'web');
    compile('.', root, edition);
    for (const file of ['index.html','manifest.webmanifest']) copyFileSync(file,join(root,file));
    const originalManifest = json('manifest.webmanifest'), manifests = launchCopy(root);
    assert.ok(!readFileSync(join(root,'index.html'),'utf8').includes('/* launch copy */'));
    const excluded = edition ? 'regularOnly' : 'storeOnly';
    const other = new Set(['game-editions','scenery-editions'].flatMap(name => source(name)[excluded]));
    // Only the regular edition can offer to install the web app.
    if (edition) for (const key of json('tools/i18n/install.json')) other.add(key);
    const required = [...gameKeys].filter(key => !other.has(key));
    for (const tag of Object.keys(languages)) {
      if (tag === 'en') continue;
      const pack = json(join(root,'i18n/packs',tag + '.json'));
      requireKeys(tag, edition || 'web', pack, required);
      const filename = 'manifest.' + tag + '.webmanifest', manifest = manifests[filename];
      assert.equal(manifest.lang, tag);
      assert.equal(manifest.description, pack[originalManifest.description]);
      for (const key of ['start_url','scope','id','icons']) assert.deepEqual(manifest[key], originalManifest[key]);
      assert.equal(new URL(manifest.related_applications.find(app => app.platform === 'webapp').url).pathname, '/' + filename);
      assert.deepEqual(manifest.related_applications.find(app => app.platform === 'play'), originalManifest.related_applications.find(app => app.platform === 'play'));
      // A native build points to the matching remote pack. Check every take
      // against the current script, including the two alternate course names.
      const hash = pack['@voice'];
      assert.match(hash, /^[a-f0-9]{64}$/);
      const file = join(folder, 'web/i18n/packs/voices', hash + '.json');
      assert.equal(digest(readFileSync(file)), hash);
      const clips = json(file), script = edition ? storeLines : lines;
      assert.deepEqual(Object.keys(clips).sort(), Object.keys(script).sort());
      for (const [id, source] of Object.entries(script)) {
        const take = readFileSync(recordingFile('.',tag,pack[source]));
        assert.ok(take.equals(Buffer.from(clips[id], 'base64')), tag + '/' + id);
      }
      if (edition) assert.equal(existsSync(join(root,'i18n/packs/voices')),false);
      assert.equal(await loadLanguage(tag,{request:async () => res(pack)}), tag);
      // A translated keycap must not invalidate a learned driving hint or
      // send the English name of the keypad operation into an instruction.
      assert.equal(keyLabel('Space'), pack.Space);
      assert.equal(keyLabel('NumpadEnter'), pack.Num + ' ' + pack.Enter);
      assert.equal(keyLabel('NumpadMultiply'), pack.Num + ' ×');
      assert.equal(keyName('NumpadMultiply'), 'Num Multiply');
      for (const key of ['Language','Options','Quick Race','Tap to start','WRONG WAY']) assert.ok(pack[key], tag + ': ' + key);
      if (tag === 'es') {
        assert.equal(screenLabel('Blue phone'), 'teléfono · Azul');
        assert.equal(screenLabel('Extra 3 TV'), 'TV · Extra 3');
        assert.equal(screenLabel('Blue Moon'), 'Blue Moon');
      }
      const present = edition ? ['WeWere Memorial','Cupertino Circuit'] : ['WeWork Memorial','Apple Park'];
      const absent = edition ? ['WeWork Memorial','Apple Park'] : ['WeWere Memorial','Cupertino Circuit'];
      for (const key of present) assert.ok(pack[key] && pack[key + '!'], tag + ': ' + key);
      for (const key of absent) assert.ok(!pack[key] && !pack[key + '!'] && !pack[key.toUpperCase()], tag + ': ' + key);
      for (const id of Object.keys(VOICE)) {
        const source = scriptFor(id);
        if (!edition || id !== 'track_wework-memorial') assert.ok(pack[source], tag + ': ' + id);
      }
      // Names are chosen and claimed in the canonical English banks. Display
      // words are context-specific, and must not erase those distinctions.
      if (!edition) {
        const pad = json(join(root, 'i18n/packs',tag + '.pad.json'));
        requireKeys(tag, 'standalone controller', pad, [...padKeys]);
        assert.equal(Object.keys(pad).length, padKeys.size);
        for (const key of ['@voice', 'WRONG WAY', 'Tap to start']) assert.equal(pad[key], undefined);
        for (const key of ['Start', 'Pair', 'GO', 'Race again', 'Change track', 'See final standings', 'Replay cup', 'Main menu',
          'Race {track}', 'Players', 'Add players', '@title Thought Leader', '{first} {last}', ...RACERS.map(r => r.name),
          ...TRACKS.map(t => t.name), ...Object.values(ITEMS).flatMap(i => [i.name, i.desc])]) {
          assert.ok(pad[key] && pad[key] === pack[key], tag + ' controller: ' + key);
        }
        for (const key of ['WeWere Memorial', 'Cupertino Circuit', ...json('tools/i18n/aliases.json')])
          assert.ok(pad[key], tag + ' controller missing Store key ' + key);
        const site = json(join(root, 'i18n/packs',tag + '.site.json'));
        requireKeys(tag, 'website', site, siteKeys);
        assert.equal(site['@voice'],undefined);
        assert.equal(site.Language,pack.Language);
        assert.equal(site.Automatic,pack.Automatic);
        assert.equal(site['WRONG WAY'],undefined);
        assert.equal(site['@title Thought Leader'],pack['@title Thought Leader']);
        assert.ok(!Object.hasOwn(site, '@title Supplement Stack'));
      } else assert.equal(existsSync(join(root, 'i18n/packs',tag + '.pad.json')), false);
      if (pack['@title Thought Leader'] && pack['{first} {last}']) {
        const names = new Map();
        for (const entry of titles) {
          const source = edition && entry === 'Macro Doser' ? 'Supplement Stack' : entry;
          const name = (source !== entry ? handlePart('title', source) : displayTitle(source)).normalize('NFC').toLocaleLowerCase(tag);
          assert.ok(!names.has(name), tag + ': ' + entry + ' and ' + names.get(name) + ' display as ' + name);
          names.set(name, entry);
        }
        assert.equal(handleName({title:1, number:72}), displayTitle('Serial Founder') + ' #72');
        assert.equal(pack[edition ? '@title Macro Doser' : '@title Supplement Stack'],undefined);
      }
      assert.equal(state(),original);
    }
  }
  const announcer = new Announcer();
  const spoken = [];
  globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  const voices = [{ lang: 'ar-SA', localService: false }];
  globalThis.speechSynthesis = { getVoices: () => voices, speak: u => spoken.push(u), cancel() {} };
  assert.equal(announcer.play('go',0,.7,assert.fail),false);
  voices.push({ lang: 'ar-SA', localService:true });
  let fallback = 0;
  assert.equal(announcer.play('go',0,.7,() => ++fallback), true);
  assert.equal(spoken[0].text,t('Go!'));
  assert.equal(spoken[0].voice,voices[1]);
  spoken[0].onerror();
  assert.equal(fallback,1);
  announcer.play('go',.01,.7,assert.fail);
  announcer.stop();
  await new Promise(resolve => setTimeout(resolve,30));
  assert.equal(spoken.length,1);
} finally { rmSync(folder,{recursive:true,force:true}); }
console.log('i18n: detection, overrides, fallbacks, plural rules, game data, and announcer OK across both editions');
