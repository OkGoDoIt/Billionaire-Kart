// No credentials, network access or runnable installers needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { releaseAssets } from '../src/site/windows-downloads.js';
import { releaseFiles, verifyDownloads } from './windows-downloads.mjs';
import { manifest, notes, publishSet } from './windows-publish.mjs';

const version = '1.0.0', build = 2504, commit = 'a'.repeat(40), signature = 'unsigned';
const metadata = {version, build, commit, signature, files:{}};
for (const arch of ['universal','x64','arm64']) {
  metadata.files[arch] = {size:arch.length, sha256:createHash('sha256').update(arch).digest('hex')};
}
const files = releaseAssets(metadata);

test('only three matching, unmodified Windows artifacts from the selected direct release qualify', async t => {
  const dir = await mkdtemp(join(tmpdir(),'windows-release-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  for (const file of files) {
    const {version,build,commit,arch,name,signature,size,sha256} = file;
    const path = join(dir,'windows-build-' + arch + '.json');
    const record = {version,build,commit,arch,name,signature,size,sha256,mode:'direct'};
    await writeFile(join(dir,name), arch);
    if (arch==='arm64') {
      await assert.rejects(releaseFiles(dir), /ENOENT/);
      for (const bad of [{commit:'b'.repeat(40)}, {mode:'test'}, {name:'other.exe'}, {build:2}, {signature:'signed'}]) {
        await writeFile(path,JSON.stringify({...record,...bad}));
        await assert.rejects(releaseFiles(dir), /Unexpected/);
      }
    }
    await writeFile(path,JSON.stringify(record));
  }
  assert.deepEqual(manifest(await releaseFiles(dir)),metadata);
  await writeFile(join(dir,files[0].name),'unchanged'.repeat(2));
  await assert.rejects(releaseFiles(dir),/exceeds/);
});

function fake() {
  const operations = [];
  const draft = {tagName:files[0].tag,isDraft:true,isPrerelease:false,targetCommitish:commit,
    body:notes(files,'123'),assets:files.map(f=>({name:f.name,digest:'sha256:'+f.sha256,state:'uploaded',size:f.size,url:f.url}))};
  const ops = {
    current:()=>({build:build-1,parent:'old'}),
    stage:()=>{operations.push('draft');return draft;},
    publish:()=>{operations.push('publish');return {...draft,isDraft:false};},
    verify:()=>{operations.push('download');},
    advance:(record,parent)=>{assert.equal(parent,'old'); assert.deepEqual(record,metadata); operations.push('advance');},
  };
  return {operations, draft, ops};
}

test('release order, interrupted publication, and older runs cannot downgrade the download guide', async () => {
  const {ops,operations,draft} = fake();
  await publishSet(files,ops);
  assert.deepEqual(operations,['draft','publish','download','advance']);
  draft.isDraft = false;
  operations.length = 0;
  await publishSet(files,ops);
  assert.deepEqual(operations,['draft','download','advance']);
  operations.length = 0;
  for (const n of [build, build+1]) {
    await publishSet(files,{...ops,current:()=>({build:n,commit})});
  }
  assert.deepEqual(operations,[]);
});

test('no publication with a mismatched draft and no promotion after a missing or altered anonymous download', async () => {
  for (const change of [
    d=>d.assets.pop(), d=>d.assets[0].digest='sha256:'+('0'.repeat(64)),
    d=>d.targetCommitish='b'.repeat(40), d=>d.body='', d=>d.assets[0].name='windows.json'
  ]) {
    const {ops,draft,operations}=fake();
    change(draft);
    await assert.rejects(publishSet(files,ops));
    assert.deepEqual(operations,['draft']);
  }
  for (const response of [new Response('login',{status:404}),new Response('wrong')]) {
    const {ops,operations}=fake();
    ops.verify = () => verifyDownloads(files,async(url,options)=>{
      assert.equal(options.credentials,'omit');
      const f=files.find(x=>x.url===url);
      return f.arch==='arm64' ? response : new Response(f.arch);
    });
    await assert.rejects(publishSet(files,ops),/unavailable|differs/);
    assert.deepEqual(operations,['draft','publish']);
  }
});
