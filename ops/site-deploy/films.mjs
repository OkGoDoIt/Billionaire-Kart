// Install only complete, immutable film sets, then read the published files
// back over HTTPS. The main website and game can ship independently of a capture.
import { readFile, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { languages } from '../../src/i18n/index.js';
import { filmVersions } from '../../tools/i18n/films.mjs';

const [action, ...tags] = process.argv.slice(2);
if (!['install', 'verify'].includes(action) || !tags.length ||
    tags.some(tag => tag === 'en' || !Object.hasOwn(languages, tag)))
  throw Error('Run node ops/site-deploy/films.mjs install vi es, or use verify to check the public files.');
const sha = data => createHash('sha256').update(data).digest('hex');
const host = process.env.BK_DEPLOY_HOST || 'root@178.128.11.103';
const ssh = ['-o','BatchMode=yes','-o','ConnectTimeout=15','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile=ops/site-deploy/known_hosts'];
const remote = (command,input) => execFileSync('ssh',[...ssh,host,command],{input,encoding:'utf8'}).trim();
const root = '/srv/billionaire-kart';
const media = resolve(process.env.BK_MEDIA_ROOT || '_localized-media', 'ready');
for (const tag of tags) {
  const id = await filmVersions([tag]);
  if (!id) throw Error('No checked manifest for ' + tag);
  const files = JSON.parse(await readFile('i18n/films/' + tag + '.json'));
  const names = Object.keys(files);
  if (names.some(name=>!/^[-a-z0-9.]+\.(mp4|webp)$/.test(name))) throw Error('Unexpected asset name');
  if (action === 'install') {
    const src = join(media,id);
    const dest = root + '/films/' + id, staging = root + '/.incoming-' + id;
    const sums = names.map(name => files[name] + '  ' + name + '\n').join('');
    if (remote('if test -d ' + dest + '; then echo exists; fi') !== 'exists') {
      for (const name of names) {
        const file = join(src,name);
        if (!(await lstat(file)).isFile() || sha(await readFile(file)) !== files[name]) throw Error('Capture has changed: ' + file);
      }
      remote('install -d -m 755 ' + root + '/films ' + staging);
      execFileSync('rsync',['-rt','--checksum','--chmod=F644','--files-from=-','-e',['ssh',...ssh].join(' '),
        src + '/',host + ':' + staging + '/'],{input:names.join('\n')+'\n'});
      remote('cd ' + staging + ' && test "$(ls -A | wc -l)" -eq ' + names.length +
        ' && sha256sum -c --quiet - && mv -Tn ' + staging + ' ' + dest, sums);
    }
    remote('cd ' + dest + ' && sha256sum -c --quiet -',sums);
  }
  for (const name of names) {
    const url = 'https://billionaire-kart.okgodoit.com/films/' + id + '/' + name;
    const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(60000)});
    const type = name.endsWith('webp') ? 'image/webp' : 'video/mp4';
    if (!response.ok || !response.headers.get('content-type')?.startsWith(type) ||
        sha(Buffer.from(await response.arrayBuffer())) !== files[name]) throw Error('Published file differs: ' + url);
  }
  console.log(id, names.length, 'public files verified');
}
