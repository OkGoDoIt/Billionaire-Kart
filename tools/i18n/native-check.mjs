/* Round-trip resources through the same generators the native packages use. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { appleResources, androidResources, desktopResources, installerResources, readCatalogs, kits } from './native.mjs';
import { proposals } from './native-proposals.mjs';
import { languages, loadLanguage } from '../../src/i18n/index.js';
import locale from '../../apps/desktop/locale.js';
import menus from '../../apps/desktop/window.js';
import attention from '../../apps/desktop/attention.js';
import { descriptions, manifest } from '../../apps/desktop/scripts/msix.mjs';
import { finish } from '../../apps/desktop/linux/finish.mjs';

const folder = mkdtempSync(join(tmpdir(), 'bk-native-i18n-'));
const read = relative => readFileSync(join(folder, relative), 'utf8');
const catalogs = {
  fr: { 'Quick Race': 'Course rapide', 'View': 'Affichage', '{name} joined {room}': '{room} accueille {name}',
    'Time Trial: {track}, {time}': 'Objectif {time} sur {track}', 'Room {code} is open': 'Salle {code} ouverte & prête',
    '{count} players here': { one: '{count} pilote', other: '{count} pilotes' },
    'Race on {track} in {app}': 'Lance {app} sur {track}', 'Cupertino Circuit': 'Circuit de Cupertino' },
  'zh-Hant': { 'Quick Race': '快速比賽' }, 'zh-Hans': { 'Quick Race': '快速比赛' },
  'pt-BR': { 'Quick Race': 'Corrida rápida' },
};
try {
  appleResources(folder, 'ios', true, catalogs);
  const strings = read('fr.lproj/Localizable.strings');
  assert.match(strings, /"Cupertino Circuit" = "Circuit de Cupertino"/);
  assert.doesNotMatch(strings, /Apple Park|WeWork/);
  assert.ok(read('fr.lproj/AppShortcuts.strings').includes('Lance ${applicationName} sur ${track}'));
  assert.ok(read('fr.lproj/InfoPlist.strings').includes('Course rapide'));
  androidResources(folder, catalogs);
  assert.ok(read('values-fr/strings.xml').includes('Objectif %2$s sur %1$s'));
  assert.ok(read('values-fr/strings.xml').includes('Salle %1$s ouverte &amp; prête'));
  assert.ok(read('values-fr/strings.xml').includes('quantity="other">%1$d pilotes'));
  assert.ok(read('values-b+zh+Hant/strings.xml').includes('快速比賽'));
  desktopResources(folder, catalogs);
  const packaged = JSON.parse(read('native-words.json'));
  for (const [requested, expected] of [[['zh-HK'], '快速比賽'], [['zh-Hans-TW'], '快速比赛'], [['pt_PT'], 'Corrida rápida'],
    [['en-GB', 'fr'], 'Quick Race'], [['???', 'xx', 'fr-CA'], 'Course rapide']]) {
    locale.select(requested, packaged);
    assert.equal(locale.t('Quick Race'), expected);
  }
  const template = menus.menuTemplate('Billionaire Kart', false, {}, () => {}, false);
  assert.equal(template.find(i => i.id === 'view-menu').label, 'Affichage');
  assert.equal(attention.words({ kind: 'joined', who: '{room}', title: 'Sam' }, false).title, 'Sam accueille {room}');

  // Native providers can offer their buttons before the game's language is known.
  const offers = [{ kind:'gamecenter', label:'Invite friends' }, { kind:'steam', label:'Invite Steam friends' },
    { kind:'shareplay', label:'SharePlay' }];
  globalThis.window = { BKShell:{ v:1, post() {}, listen() {}, caps:['invite'], invites:offers } };
  const { roomTitle, invites } = await import('../../src/platform/rooms.js');
  delete globalThis.window;
  assert.deepEqual(invites(), offers);
  await loadLanguage('fr', { request: async () => Response.json({ 'Invite friends':'Inviter des amis',
    'Invite Steam friends':'Inviter des amis Steam', 'Room {code}':'Salle {code}', 'Public race':'Course publique' }) });
  assert.deepEqual(invites().map(x => x.kind), offers.map(x => x.kind));
  assert.deepEqual(invites().map(x => x.label), ['Inviter des amis', 'Inviter des amis Steam', 'SharePlay']);
  assert.equal(roomTitle({}, { code:'BCDF' }), 'Salle BCDF');
  assert.equal(roomTitle({}, { public:true }), 'Course publique');

  const actual = readCatalogs();
  const inventory = JSON.parse(readFileSync(new URL('../../i18n/sources/native.json', import.meta.url)));
  assert.deepEqual(Object.keys(actual), Object.keys(languages).filter(tag => tag !== 'en'));
  appleResources(folder, 'ios', true, actual);
  androidResources(folder, actual);
  proposals(folder, actual);
  mkdirSync(join(folder, 'Languages'));
  writeFileSync(join(folder, 'Languages/French.isl'), '');
  installerResources(folder, folder, actual);
  const installer = read('installer-languages.iss');
  assert.ok(installer.includes('compiler:Languages\\French.isl'));
  assert.ok(installer.includes('ar.RightToLeft=yes'));
  assert.ok(installer.includes('Name: "hi"; MessagesFile: "compiler:Default.isl"'));
  const msix = descriptions(actual);
  const appx = manifest({ name:'BillionaireKart', version:'1.0.1.0', publisher:'CN=Example', by:'Example', arch:'x64', languages:Object.keys(msix) });
  assert.ok(appx.includes('Description="ms-resource:Description"'));
  mkdirSync(join(folder, 'resources'));
  writeFileSync(join(folder, 'billionaire-kart'), '');
  finish(folder);
  for (const [tag, dict] of Object.entries(actual)) {
    for (const key of inventory) assert.ok(dict[key], tag + ': missing ' + key);
    const code = tag.replace('-', '');
    const confirm = 'Remove %1 from this PC?%n%nYour saved cups and replays will stay on this PC.';
    assert.ok(installer.split('[Messages]')[1].split('[CustomMessages]')[0].includes(code + '.ConfirmUninstall=' + dict[confirm]));
    assert.ok(!installer.includes('DeleteProgress'));
    assert.ok(installer.includes(code + '.DesktopShortcut=' + dict['Create a desktop shortcut']));
    assert.ok(appx.includes('Language="' + tag + '"'));
    assert.equal(msix[tag], dict['A parody party kart racer']);
    assert.ok(read('resources/launch-' + tag + '.txt').includes('https://billionaire-kart.okgodoit.com/play'));
    const siri = read(tag + '.lproj/AppShortcuts.strings');
    assert.equal(siri.trim().split('\n').length, 16);
    assert.ok(siri.includes(JSON.stringify(dict['Race on {track} in {app}']
      .replace('{app}', '${applicationName}').replace('{track}', '${track}'))));
    const loc = JSON.parse(read(tag + '/game-center-store.json'));
    for (const [kind, groups] of Object.entries(kits[1])) {
      if (!kind.endsWith('Localizations')) continue;
      assert.deepEqual(Object.keys(loc[kind]), Object.keys(groups));
      for (const [id, rows] of Object.entries(groups)) {
        assert.equal(loc[kind][id].name, dict[rows.find(r => r.locale === 'en-US').name]);
      }
    }
    assert.ok(read('xml/bk_locales.xml').includes('android:name="' + tag + '"'));
    const vdf = read(tag + '/rich-presence.' + (tag === 'hi' ? 'txt' : 'vdf'));
    assert.ok(vdf.includes(JSON.stringify(dict['Racing online'])));
    assert.equal((vdf.match(/"#\w+"/g) || []).length, 7);
  }
  console.log('Native language resources, edition names, menus, and room notifications passed.');
} finally { rmSync(folder, { recursive: true, force: true }); }
