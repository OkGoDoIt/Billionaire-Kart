#!/usr/bin/env node
// Publish only the three production EXEs checked on both Windows runners.
// This only changes the versioned release and the guide's data branch.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { releaseFiles, verifyDownloads } from './windows-downloads.mjs';
import { repository, channel, releaseAssets } from '../src/site/windows-downloads.js';
import { languages } from '../src/i18n/index.js';

const ref = 'heads/' + channel;
const git = (...args) => execFileSync('git', args, {encoding:'utf8'}).trim();
const gh = (args, input) => execFileSync('gh', args, {encoding:'utf8', input, stdio:['pipe','pipe','inherit']}).trim();
const api = (path, data, method = 'POST') => JSON.parse(gh(['api', 'repos/' + repository + '/' + path,
  ...(data ? ['--method', method, '--input', '-'] : [])], data ? JSON.stringify(data) : undefined));

export function manifest(files) {
  const {build, commit, version, signature} = files[0];
  const record = {build, commit, version, signature,
    files: Object.fromEntries(files.map(f=>[f.arch, {size:f.size, sha256:f.sha256}]))};
  const assets = releaseAssets(record);
  for (const asset of assets) {
    const file = files.find(f=>f.arch === asset.arch);
    for (const key of Object.keys(asset)) assert.equal(file[key], asset[key], 'Inconsistent ' + key);
  }
  assert.equal(files.length, assets.length);
  return record;
}

export function notes(files, run) {
  assert.match(run, /^\d+$/);
  const guide = 'https://billionaire-kart.okgodoit.com/download/windows/';
  return [
    'Choose your language in the game. The Windows menus and installer use your system language when available.',
    '',
    Object.entries(languages).map(([tag, name]) => '[' + name + '](' + guide + '?lang=' + tag + ')').join(' · '),
    '',
    'Choose **Billionaire-Kart-Setup-universal.exe** if you’re unsure which version to use. It installs the native x64 or ARM64 game on a 64-bit Windows PC.',
    '',
    'For a smaller download, choose **Billionaire-Kart-Setup.exe** on Intel or AMD, or **Billionaire-Kart-Setup-arm64.exe** on Windows on Arm.',
    '',
    'These installers are **unsigned**. Windows may show an unrecognized app prompt. Game content updates online. Close the game before updating the Windows app with a newer installer. Your saved cups and replays stay on this PC.',
    '',
    '[Play in browser](https://billionaire-kart.okgodoit.com/play) · [Build checks](https://github.com/' + repository + '/actions/runs/' + run + ')',
    '',
    '| File | Bytes | SHA-256 |',
    '| --- | ---: | --- |',
    ...files.map(f => '| ' + f.name + ' | ' + f.size + ' | `' + f.sha256 + '` |'),
  ].join('\n');
}

// Use an orphan data branch so publication cannot change main or trigger a site deploy.
function current() {
  const head = api('git/matching-refs/' + ref).find(r => r.ref === 'refs/' + ref);
  if (!head) return {build:0};
  const parent = head.object.sha;
  const blob = api('contents/current.json?ref=' + parent);
  const record = JSON.parse(Buffer.from(blob.content, 'base64').toString('utf8'));
  releaseAssets(record);
  return {build:record.build, commit:record.commit, parent};
}

function advance(record, parent) {
  const tree = api('git/trees', {tree:[{mode:'100644', type:'blob', path:'current.json',
    content: JSON.stringify(record,null,2) + '\n'}]});
  const {sha} = api('git/commits', {message:'Offer verified Windows build ' + record.build + ' (#439)',
    tree:tree.sha, parents:parent ? [parent] : []});
  // Never force a ref. Concurrent runs cannot silently replace a newer pointer.
  const result = parent ? api('git/refs/' + ref, {sha,force:false}, 'PATCH')
                        : api('git/refs', {ref:'refs/' + ref,sha});
  assert.equal(result.object.sha, sha);
}

function releaseCommands(dir, files, run) {
  const {tag,commit,build} = files[0];
  const release = (...args) => gh(['release', ...args, '--repo', repository]);
  function view() {
    return JSON.parse(release('view',tag,'--json','isDraft,isPrerelease,targetCommitish,assets,body,tagName'));
  }
  return {
    current, advance,
    stage() {
      // Resume an interrupted release only when every uploaded digest agrees.
      const existing = api('git/matching-refs/tags/' + tag).find(r => r.ref === 'refs/tags/' + tag);
      if (existing) assert.equal(existing.object.sha, commit, 'Unexpected Windows release tag target');
      const releases = JSON.parse(release('list','--limit','100','--json','tagName'));
      if (!releases.some(r => r.tagName === tag)) {
        release('create',tag,'--draft','--latest=false','--target',commit,
          '--title','Billionaire Kart for Windows · Build ' + build,'--notes',notes(files,run));
      }
      const prior = view();
      if (prior.isDraft) {
        verifyRelease(prior,files,true);
        const missing = files.filter(file => !prior.assets.some(a=>a.name === file.name));
        if (missing.length) release('upload',tag,...missing.map(f=>join(dir,f.name)));
      }
      return view();
    },
    publish() {
      release('edit',tag,'--draft=false','--latest=false');
      return view();
    },
    async verify() {
      assert.equal(api('git/ref/tags/' + tag).object.sha, commit);
      for (let attempt=1; ; attempt++) {
        try { return await verifyDownloads(files); }
        catch (e) {
          if (attempt===3 || /differs|exceeds/.test(e.message)) throw e;
          await delay(attempt * 5000);
        }
      }
    }
  };
}

export function verifyRelease(release, files, partialDraft = false) {
  const {tag,commit} = files[0];
  assert.equal(release.tagName,tag);
  assert.equal(release.targetCommitish,commit);
  assert.equal(release.isPrerelease,false);
  assert.match(release.body,/\*\*unsigned\*\*/);
  for (const f of files) assert(release.body.includes(f.sha256));
  if (partialDraft) assert(release.isDraft);
  else assert.equal(release.assets.length,files.length);
  assert.equal(new Set(release.assets.map(a=>a.name)).size,release.assets.length);
  for (const a of release.assets) {
    const file = files.find(f=>f.name===a.name);
    assert(file && a.state==='uploaded' && a.size===file.size && a.digest==='sha256:'+file.sha256,
      'Unexpected release asset ' + a.name);
    if (!release.isDraft) assert.equal(a.url,file.url);
  }
}

export async function publishSet(files, operations) {
  const record = manifest(files);
  const last = operations.current();
  if (last.build>=record.build) {
    if (last.build===record.build) assert.equal(last.commit,record.commit);
    return 'Already serving build ' + last.build;
  }
  let release = operations.stage();
  verifyRelease(release, files);
  if (release.isDraft) {
    release = operations.publish();
    verifyRelease(release, files);
    assert.equal(release.isDraft,false);
  }
  await operations.verify();
  operations.advance(record,last.parent);
  return 'Verified all three public downloads and advanced to build ' + record.build;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [dir, sha, run] = process.argv.slice(2);
  assert.match(sha,/^[a-f0-9]{40}$/);
  assert.match(run,/^\d+$/);
  assert.equal(git('rev-parse','HEAD'),sha);
  assert.equal(git('rev-parse','--is-shallow-repository'),'false');
  const {version} = JSON.parse(await readFile('apps/desktop/package.json','utf8'));
  const files = await releaseFiles(dir);
  assert.equal(files[0].commit,sha);
  assert.equal(files[0].build,Number(git('rev-list','--count',sha)));
  assert.equal(files[0].version,version);
  console.log(await publishSet(files,releaseCommands(dir,files,run)));
}
