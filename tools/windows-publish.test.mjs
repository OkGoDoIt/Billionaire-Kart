// No credentials, network access or runnable installers needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { releaseAssets } from '../src/site/windows-builds.js';
import { linkedPage, releaseFiles, verifyDownloads } from './windows-downloads.mjs';
import { due, manifest, notes, publishSet, shellBuild } from './windows-publish.mjs';

const version = '1.0.0', build = 2504, shell = 2490, commit = 'a'.repeat(40), signature = 'unsigned';
const metadata = {version, build, shell, commit, signature, files:{}};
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
  assert.deepEqual(manifest(await releaseFiles(dir),shell),metadata);
  const download = async url => new Response(files.find(file=>file.url===url).arch);
  const source = '<!-- windows-downloads --><!-- end windows-downloads -->';
  const page = await linkedPage(source,dir,download);
  for (const file of files) assert(page.includes(file.url));
  assert.equal(await linkedPage(page,dir,download),page);
  for (const tag of [files[0].tag.replace('-2504-', '-2505-'), files[0].tag.replace('aaaaaaaaaaaa', 'bbbbbbbbbbbb')]) {
    await assert.rejects(linkedPage(page.replaceAll(files[0].tag, tag),dir,download),/Refusing to replace/);
  }
  for (const bad of [undefined,NaN,0,build+1]) assert.throws(()=>manifest(files,bad),/last app change/);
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
  await publishSet(files,shell,ops);
  assert.deepEqual(operations,['draft','publish','download','advance']);
  draft.isDraft = false;
  operations.length = 0;
  await publishSet(files,shell,ops);
  assert.deepEqual(operations,['draft','download','advance']);
  operations.length = 0;
  for (const n of [build, build+1]) {
    await publishSet(files,shell,{...ops,current:()=>({build:n,commit})});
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
    await assert.rejects(publishSet(files,shell,ops));
    assert.deepEqual(operations,['draft']);
  }
  for (const response of [new Response('login',{status:404}),new Response('wrong')]) {
    const {ops,operations}=fake();
    ops.verify = () => verifyDownloads(files,async(url,options)=>{
      assert.equal(options.credentials,'omit');
      const f=files.find(x=>x.url===url);
      return f.arch==='arm64' ? response : new Response(f.arch);
    });
    await assert.rejects(publishSet(files,shell,ops),/unavailable|differs/);
    assert.deepEqual(operations,['draft','publish']);
  }
});

test('installers are due when the app itself changed since the ones on offer, and never because of the game', async t => {
  const repo = await mkdtemp(join(tmpdir(),'windows-due-'));
  t.after(()=>rm(repo,{recursive:true,force:true}));
  const git = (...args) => execFileSync('git',['-c','user.name=test','-c','user.email=test@example.org','-c','commit.gpgsign=false',...args],{cwd:repo,encoding:'utf8'}).trim();
  const change = async (...paths) => {
    for (const path of paths) { await mkdir(dirname(join(repo,path)),{recursive:true}); await writeFile(join(repo,path),String(Math.random())); }
    git('add','.'); git('commit','-qm',paths[0]);
    return Number(git('rev-list','--count','HEAD'));
  };
  const last = () => shellBuild('HEAD',git);
  git('init','-q','-b','main');
  let app = await change('apps/desktop/main.js','src/main.js');
  assert.equal(last(),app);
  await change('src/main.js');
  await change('apps/desktop/test/x.test.js','apps/desktop/linux/check.sh','apps/desktop/linux-update.js','apps/desktop/mac.js','apps/desktop/steam.js','apps/desktop/snap.js','apps/desktop/README.md','tools/live.mjs');
  assert.equal(last(),app,'the game, the tests, and the other systems');
  for (const path of ['apps/desktop/win-update.js','apps/desktop/package-lock.json','apps/desktop/scripts/installer.iss','apps/desktop/native/win/bkwin.cc','i18n/locales/de/native.json','.github/workflows/windows-builds.yml']) {
    app = await change(path);
    assert.equal(last(),app,path);
  }
  // A pull request counts from its merge: the numbers inside it were never on main.
  git('checkout','-qb','fix'); await change('apps/desktop/main.js'); await change('src/main.js');
  git('checkout','-q','main'); await change('src/other.js'); git('merge','-q','--no-ff','--no-edit','fix');
  assert.equal(last(),Number(git('rev-list','--count','HEAD')));

  assert.equal(due(3200,3200,29),'');
  assert.equal(due(3200,3144,0),'');
  assert.match(due(3200,3201,0),/3201/);   // also when the build for 3201 failed, or was overtaken by the next deploy
  assert.match(due(0,3144,0),/3144/);
  assert.match(due(3200,3144,30.5),/30 days/);
});
