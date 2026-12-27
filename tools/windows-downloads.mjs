#!/usr/bin/env node
// After publishing a tested set, run node tools/windows-downloads.mjs <installer directory>.
// Extract the three release-windows-* artifacts into one folder (three records and three EXEs).
// Versioned GitHub release tag: windows-v<version>-<build>-<first 12 characters of commit>.
// Publication is separate. This command never uploads files or writes either installer feed.
// Only change the page when the public downloads match all three local files.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { architectures, releaseAssets } from '../src/site/windows-builds.js';

const labels = {
  universal: ['Universal', 'Any 64-bit PC'],
  x64: ['x64', 'Intel or AMD'],
  arm64: ['ARM64', 'Windows on Arm'],
};

async function verify(stream, file) {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > file.size) throw Error(file.name + ' exceeds the recorded size');
    hash.update(chunk);
  }
  if (size !== file.size || hash.digest('hex') !== file.sha256) throw Error(file.name + ' differs from its build record');
}

// The guide and the direct app updater use the same release.
export async function releaseFiles(dir) {
  const records = await Promise.all(architectures.map(async arch =>
    JSON.parse(await readFile(join(dir, 'windows-build-' + arch + '.json'), 'utf8'))));
  const { build, version, commit, signature } = records[0];
  const files = Object.fromEntries(architectures.map((arch, i) => [arch, records[i]]));
  const assets = releaseAssets({ build, version, commit, signature, files });
  for (const asset of assets) {
    const record = files[asset.arch];
    if (record.mode !== 'direct' || ['version','build','commit','signature','arch','name'].some(key => record[key] !== asset[key]))
      throw Error('Unexpected Windows release record for ' + asset.arch);
    await verify(createReadStream(join(dir, asset.name)), asset);
    [asset.label, asset.pc] = labels[asset.arch];
  }
  return assets;
}

export async function verifyDownloads(files, get = fetch) {
  for (const file of files) {
    const response = await get(file.url, { credentials: 'omit', signal: AbortSignal.timeout(240000) });
    if (response.status !== 200 || !response.body || (response.url && new URL(response.url).protocol !== 'https:'))
      throw Error('Public download unavailable for ' + file.arch);
    await verify(response.body, file);
  }
}

export async function linkedPage(source, dir, get = fetch) {
  const files = await releaseFiles(dir);
  const marker = /(<!-- windows-downloads -->)[^]*?(<!-- end windows-downloads -->)/g;
  const lists = [...source.matchAll(marker)];
  if (lists.length !== 1) throw Error('Missing Windows download list');
  // Old artifacts can still be genuine public releases. Never pin the guide
  // to one of them when updating the fallback by hand.
  const {build, tag} = files[0];
  for (const [, current, number] of lists[0][0].matchAll(/\/(windows-v[\d.]+-(\d+)-[a-f0-9]{12})\//g)) {
    if (+number > build || (+number === build && current !== tag))
      throw Error('Refusing to replace ' + current + ' with ' + tag);
  }
  await verifyDownloads(files, get);
  const links = files.map(f =>
    '                <a class="stepLink download" data-arch="' + f.arch + '" href="' + f.url + '" download="' + f.name + '">\n' +
    '                  <span>Download ' + f.label + '<small>' + f.pc + ' <span class="win-size">· ' + Math.ceil(f.size / 1e6) + ' MB</span></small></span>\n' +
    '                </a>').join('\n');
  return source.replace(marker, '$1\n' + links + '\n                $2');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw Error('Supply one directory containing the verified EXEs and build records');
  const page = new URL('../download/windows/index.html', import.meta.url);
  const source = await readFile(page, 'utf8');
  const output = await linkedPage(source, resolve(process.argv[2]));
  if (source !== output) await writeFile(page, output);
  console.log('All three public Windows installers match the local release.');
}
