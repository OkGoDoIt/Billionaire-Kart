/* Round-trip resources through the same generators the native packages use. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { appleResources, androidResources, desktopResources } from './native.mjs';
import locale from '../../apps/desktop/locale.js';
import menus from '../../apps/desktop/window.js';
import attention from '../../apps/desktop/attention.js';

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
  console.log('Native language resources, edition names, menus, and room notifications passed.');
} finally { rmSync(folder, { recursive: true, force: true }); }
