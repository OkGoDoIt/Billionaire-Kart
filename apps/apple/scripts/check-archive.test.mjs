import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appleResources, readCatalogs } from '../../../tools/i18n/native.mjs';
import { checkArchive, checkLanguages, checkUploadedLanguages } from './check-archive.mjs';

test('TestFlight compares the app itself with the languages of that release', async () => {
  const app = {type:'buildBundles', attributes:{bundleType:'APP', locales:['en']}};
  const expected = ['en','vi','zh-Hant'];
  const api = async () => ({included:[
    {type:'buildBundles', attributes:{bundleType:'APP_EXTENSION', locales:expected}}, app
  ]});
  await assert.rejects(checkUploadedLanguages(api,'build',expected), /vi, zh-Hant/);
  app.attributes.locales.push('zh_Hant','vi');
  await checkUploadedLanguages(api,'build',expected);
});

test('TestFlight checks the game and the native language tables in the archived product', t => {
  const root = mkdtempSync(join(tmpdir(), 'bk-archive-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const game = join(root,'Game'), files = {}, catalogs = readCatalogs();
  mkdirSync(join(game,'i18n/packs'), {recursive:true});
  checkLanguages('ios',game,files); // Legacy game.
  files['src/i18n/index.js'] = ['stub', 0];
  assert.throws(() => checkLanguages('ios',game,files), /missing archived language packs/);
  for (const tag of Object.keys(catalogs)) {
    const file = 'i18n/packs/'+tag+'.json', bytes = JSON.stringify({tag});
    writeFileSync(join(game,file), bytes);
    files[file] = [createHash('sha256').update(bytes).digest('hex'), bytes.length];
  }
  assert.throws(() => checkLanguages('ios',game,files), /Localizable.strings/);
  appleResources(root,'mac',true,catalogs);
  checkLanguages('mac',game,files);
  appleResources(root,'ios',true,catalogs);
  const widget = join(root,'PlugIns/BillionaireKartWidgets.appex');
  assert.throws(() => checkLanguages('ios',game,files), /BillionaireKartWidgets/);
  appleResources(widget,'widgets',true,catalogs);
  checkLanguages('ios',game,files);
  const settings = join(root,'Settings.bundle');
  copyFileSync(join(settings,'en.lproj/Root.strings'),join(settings,'vi.lproj/Root.strings'));
  assert.throws(() => checkLanguages('ios',game,files), /missing translation.*vi.lproj/);
  writeFileSync(join(game,'i18n/packs/es.json'), '{}');
  assert.throws(() => checkLanguages('mac',game,files), /damaged archived language pack/);
});

test('a build on the list may go out with the race that the site has now', async t => {   // version-check --apple has the refusals
  const root = mkdtempSync(join(tmpdir(), 'bk-archive-')), race = '0123456789abcd', sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), entry = { store: 'testflight', version: '1.0.1-9', commit: sha, race };
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const game = join(root, 'Products/Applications/BillionaireKart.app/Game');
  mkdirSync(game, { recursive: true });
  writeFileSync(join(game, 'race.txt'), race); writeFileSync(join(game, 'bundle.json'), JSON.stringify({ sha, race, files: {} }));
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ ok: true, race, kept: [], minProtocol: 1, protocol: 1 }), { headers: { 'access-control-allow-origin': 'bkapp://game' } }));
  assert.equal(await checkArchive('ios', root, 'https://site/healthz', { entry }), race);
  await assert.rejects(checkArchive('ios', root, 'https://site/healthz', { entry: { ...entry, commit: 'a'.repeat(40) } }), /does not match testflight 1.0.1-9/);
});
