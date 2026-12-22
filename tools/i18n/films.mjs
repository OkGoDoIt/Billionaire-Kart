// Check a complete set of replays, then address the folder by its contents.
// Only the manifest is versioned in Git. See docs/i18n/public.md for publication.
import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { mkdir, readFile, copyFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { languages } from '../../src/i18n/index.js';
import { TRACKS } from '../../src/content/tracks.js';
import { takeSlot } from '../slot.mjs';

const root = fileURLToPath(new URL('../../',import.meta.url));
const media = resolve(process.env.BK_MEDIA_ROOT || join(root,'_localized-media'));
const sha = data=>createHash('sha256').update(data).digest('hex');
const manifest = tag=>join(root,'i18n/films',tag+'.json');
const clips = ['hero','items','split',...TRACKS.map(track=>'track-'+track.id)];
const names = ['phone.webp','hero-small.mp4','hero.av1.mp4',...clips.flatMap(name=>[name+'.webp',name+'.mp4']),
  ...TRACKS.map(track=>'flyby-'+track.id+'.mp4')].sort();

export async function filmVersions(tags) {
  const versions=[];
  for (const tag of tags) {
    const file=await readFile(manifest(tag),'utf8').catch(e=>{if (e.code!=='ENOENT') throw e;});
    if (!file) continue;
    const hashes=JSON.parse(file);
    if (Object.keys(hashes).sort().join(',')!==names.join(',') || names.some(name=>!/^[0-9a-f]{64}$/.test(hashes[name])))
      throw Error('Stale or incomplete films for '+tag);
    versions.push(tag+'-'+sha(file).slice(0,16));
  }
  return versions.join(' ');
}

async function prepare(tag) {
  if (!Object.hasOwn(languages,tag) || tag==='en') throw Error('Choose a translation');
  const source=join(media,tag), hashes={};
  for (const name of names) {
    const path=join(source,name);
    // Reject interrupted captures, failed encodes, and invalid dimensions.
    const {streams:[stream],format}=JSON.parse(execFileSync('ffprobe',['-v','error','-of','json','-show_entries',
      'format=duration:stream=codec_type,width,height',path],{encoding:'utf8'}));
    if (!stream || stream.codec_type!=='video' || !(stream.width>=640 && stream.height>=300) ||
        (name.endsWith('.mp4') && !(Number(format.duration)>3))) throw Error('Incomplete film '+path);
    hashes[name]=sha(await readFile(path));
  }
  const file=JSON.stringify(hashes,null,2)+'\n';
  const folder=join(media,'ready',tag+'-'+sha(file).slice(0,16));
  await mkdir(folder,{recursive:true});
  for (const name of names) {
    await copyFile(join(source,name),join(folder,name),constants.COPYFILE_FICLONE);
    if (sha(await readFile(join(folder,name)))!==hashes[name]) throw Error('Film changed while copying '+name);
  }
  await mkdir(join(root,'i18n/films'),{recursive:true});
  await writeFile(manifest(tag),file);
  console.log(names.length,'checked files ready for upload in',folder);
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const tags=process.argv.slice(2);
  if (!tags.length) throw Error('Pass the locale codes to validate, e.g. vi es');
  await takeSlot('localized films');
  for (const tag of tags) await prepare(tag);
}
