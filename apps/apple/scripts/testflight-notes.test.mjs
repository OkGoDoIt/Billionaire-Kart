import assert from 'node:assert/strict';
import test from 'node:test';
import { addNotes, testNotes } from './testflight-notes.mjs';
import { languages, matchLanguage } from '../../../src/i18n/index.js';
import { fileURLToPath } from 'node:url';

test('TestFlight notes stay with their build, preserve edits, and resume a partial upload', async () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const notes = await testNotes(root, '2992');
  assert.ok(notes['en-US'] && notes['es-MX'] && notes.vi && notes['zh-Hant']);
  assert.equal(await testNotes(root, 'never-published'), undefined);
  // a build that nobody wrote anything about can still go to everybody, with one line in each language of the game
  const general = await testNotes(root, 'never-published', true);
  assert.deepEqual(Object.keys(languages).filter(tag => !Object.keys(general).some(l => matchLanguage(l) === tag)), []);
  assert.ok(Object.values(general).every(line => typeof line === 'string' && line.length > 5) && new Set(Object.values(general)).size === 19);
  const data = [{ id:'first', attributes:{ locale:'en-US', whatsNew:'Owner edit' } },
    { id:'second', attributes:{ locale:'vi', whatsNew:'' } }];
  let writes = 0, offline = true;
  const api = async (method, url, body) => {
    if (method === 'GET') return { data };
    if (body.attributes.locale === 'es-MX' && offline) throw Error('offline');
    if (method === 'PATCH') data.find(row => row.id === body.id).attributes.whatsNew = body.attributes.whatsNew;
    else {
      assert.equal(body.relationships.build.data.id, 'ios');
      data.push({ id: String(data.length), attributes: body.attributes });
    }
    writes++;
  };
  await assert.rejects(addNotes(api, 'ios', notes), /es-MX offline/);
  assert.equal(data[0].attributes.whatsNew, 'Owner edit');
  assert.equal(data[1].attributes.whatsNew, notes.vi);
  assert.equal(data.length, Object.keys(notes).length - 1);
  offline = false; writes = 0;
  await addNotes(api, 'ios', notes);
  await addNotes(api, 'ios', notes);
  assert.equal(writes, 1);
  await addNotes(api, 'ios', { 'en-US':'Requested replacement' }, true);
  assert.equal(data[0].attributes.whatsNew, 'Requested replacement');
});
