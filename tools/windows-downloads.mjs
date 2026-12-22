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

const targets = [
  ['universal', 'Universal', 'Any 64-bit PC'],
  ['x64', 'x64', 'Intel or AMD'],
  ['arm64', 'ARM64', 'Windows on Arm'],
];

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

// These are direct downloads only. Signed updater feeds have separate validation.
export async function releaseFiles(dir) {
  const files = [];
  for (const [arch, label, pc] of targets) {
    const file = JSON.parse(await readFile(join(dir, 'windows-build-' + arch + '.json'), 'utf8'));
    const name = 'Billionaire-Kart-Setup' + (arch === 'x64' ? '' : '-' + arch) + '.exe';
    if (file.arch !== arch || file.name !== name || file.mode !== 'direct' || file.signature !== 'unsigned' ||
        !Number.isSafeInteger(file.build) || file.build < 1 || !Number.isSafeInteger(file.size) || file.size < 1 ||
        !/^\d+\.\d+\.\d+$/.test(file.version) || !/^[a-f0-9]{40}$/.test(file.commit) || !/^[a-f0-9]{64}$/.test(file.sha256))
      throw Error('Unexpected Windows release record for ' + arch);
    if (files.length && ['version', 'build', 'commit'].some(key => files[0][key] !== file[key])) throw Error('Mixed Windows releases');
    await verify(createReadStream(join(dir, name)), file);
    const tag = 'windows-v' + file.version + '-' + file.build + '-' + file.commit.slice(0, 12);
    const url = 'https://github.com/OkGoDoIt/Billionaire-Kart/releases/download/' + tag + '/' + name;
    files.push({ ...file, tag, label, pc, url });
  }
  return files;
}

export async function linkedPage(source, dir, get = fetch) {
  const files = await releaseFiles(dir);
  for (const file of files) {
    const response = await get(file.url, { credentials: 'omit', signal: AbortSignal.timeout(240000) });
    if (response.status !== 200 || !response.body || (response.url && new URL(response.url).protocol !== 'https:'))
      throw Error('Public download unavailable for ' + file.arch);
    await verify(response.body, file);
  }
  const links = files.map(f =>
    '                <a class="stepLink download" data-arch="' + f.arch + '" href="' + f.url + '" download="' + f.name + '">\n' +
    '                  <span>Download ' + f.label + '<small>' + f.pc + ' <span class="win-size">· ' + Math.ceil(f.size / 1e6) + ' MB</span></small></span>\n' +
    '                </a>').join('\n');
  const marker = /(<!-- windows-downloads -->)[^]*?(<!-- end windows-downloads -->)/g;
  if ([...source.matchAll(marker)].length !== 1) throw Error('Missing Windows download list');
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
