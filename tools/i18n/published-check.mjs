// Check the files that a browser, native updater, social crawler, and phone
// controller actually receive. Pass a published folder, or --live after deploy.
// With no locale argument the release must contain every translated language.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { languages } from '../../src/i18n/index.js';
import { serve } from './serve.mjs';
import { audioPacks, digest } from './voices.mjs';
import { filmVersions } from './films.mjs';

const live = process.argv[2] === '--live';
const tags = process.argv[3]?.split(',') ?? Object.keys(languages).slice(1);
for (const tag of tags) assert.ok(Object.hasOwn(languages,tag) && tag !== 'en','Unknown language');
const {server,origin} = live ? {origin:'https://billionaire-kart.okgodoit.com'} : await serve(resolve(process.argv[2] || '_site'));
async function bytes(path) {
  const response = await fetch(new URL(path,origin),{redirect:'error', cache:'no-store',signal:AbortSignal.timeout(30000)});
  assert.equal(response.status,200,path+' HTTP '+response.status);
  return Buffer.from(await response.arrayBuffer());
}
const text = async path=>(await bytes(path)).toString();
const json = async path=>JSON.parse(await text(path));
const pack = name=>'i18n/packs/'+name+'.json';
const card = html => Object.fromEntries([...html.matchAll(/<meta (?:property|name)="((?:og|twitter):[^"]+)" content="([^"]*)"/g)]
  .map(([,key,value])=>[key,value]));
try {
  const home = await text('/'), manifest = await json('manifest.webmanifest');
  const race = (await text('race.txt')).trim(), bundle = await json('bundle.json');
  assert.equal(bundle.race,race);
  assert.equal(bundle.sha,(await text('version.txt')).trim());
  assert.ok((await bytes('privacy/')).equals(await readFile('privacy/index.html')),'Approved privacy file changed');
  assert.ok(!Object.keys(bundle.files).some(key=>/\.(?:pad|site)\.json$|\/voices\/|^manifest\..+\.webmanifest$/.test(key)));
  console.log(origin,bundle.sha,race);
  const films = (await filmVersions(tags)).split(' ');
  for (const tag of tags) {
    for (const attr of ['previews','controls','photos','films']) {
      const value = home.match(new RegExp('data-'+attr+'="([^"]*)"'))?.[1];
      const entry = attr==='films' ? films.find(version=>version.startsWith(tag+'-')) : tag;
      assert.ok(entry && value?.split(' ').includes(entry),tag+' missing '+attr);
    }
    const game = await bytes(pack(tag)), messages = JSON.parse(game);
    assert.equal(digest(game),bundle.files[pack(tag)]?.[0],tag+' native bundle mismatch');
    const install = await json('manifest.'+tag+'.webmanifest');
    assert.equal(install.lang,tag);
    assert.equal(install.id,manifest.id);
    assert.equal(install.description,messages[manifest.description]);
    for (const type of ['site','pad']) assert.ok(Object.keys(await json(pack(tag+'.'+type))).length,tag+' missing '+type);
    for (const path of [tag+'.html','support/'+tag+'.html','download/android/'+tag+'.html','t/boring-tunnel/?hl='+tag])
      assert.ok((await text(path)).includes('<html lang="'+tag+'"'),path+' did not deliver a translated preview');
    // Inspect the original HTTP body. A browser running the page scripts
    // will mask an English preview returned to a messaging service.
    const expected = card(await text(tag+'.html'));
    assert.ok(expected['og:image'].endsWith('/og.'+tag+'.jpg'));
    assert.ok(expected['og:video'].includes('/films/'+tag+'-'));
    for (const path of ['/?lang='+tag,'/?hl='+tag,'/play?hl='+tag,'/pad/?hl='+tag]) {
      const html = await text(path), entry = card(html);
      for (const key of ['og:title','og:locale','og:image','og:description','twitter:image','twitter:title'])
        assert.equal(entry[key],expected[key],path+' '+key);
      if (path.startsWith('/?')) assert.equal(entry['og:video'],expected['og:video'],path);
      assert.ok(!new URL(entry['og:url']).searchParams.has('lang'),path+' forces reader language');
      assert.ok(!html.includes('location.replace("./"+location.search'),path+' redirects to itself');
    }
    const voice=messages['@voice'], store=audioPacks('.',null,tag,true);
    assert.match(voice,/^[0-9a-f]{64}$/);
    assert.equal(digest(await bytes(pack('voices/'+voice))),voice);
    for (const hash of live ? [voice,store] : [store])
      assert.equal(digest(await bytes(live ? 'api/voices/'+hash : pack('voices/'+hash))),hash);
    console.log(tag,'web, app, controller, artwork references, previews, and both voices OK');
  }
} finally { server?.close(); }
