/* One optional file per language and edition. Each entry is an independent
   MP3, so Web Audio can decode only the lines needed by the current race.
   The text pack pins the exact bytes. No native app needs to carry them. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { scriptFor } from '../../src/audio/announcer.js';
import { VOICE } from '../../src/content/audio-manifest.js';

export const digest = data => createHash('sha256').update(data).digest('hex');
export const lines = Object.fromEntries([...Object.keys(VOICE), 'track_apple-park'].map(id => [id, scriptFor(id)]));
export const storeLines = { ...lines, 'track_apple-park':'Cupertino Circuit!', 'track_wework-memorial':'WeWere Memorial!' };
export const scripts = new Set([...Object.values(lines), ...Object.values(storeLines)]);
export const recordingFile = (root, tag, text) => join(root, 'i18n/recordings', tag, digest(text) + '.mp3');

export function audioPacks(root, dest, tag, store) {
  const folder = join(root, 'i18n/recordings', tag);
  if (!existsSync(folder)) return;
  const words = JSON.parse(readFileSync(join(root, 'i18n/locales', tag, 'voice.json')));
  function make(script) {
    const clips = Object.create(null);
    for (const [id, key] of Object.entries(script)) {
      const text = words[key];
      if (!text) throw Error('Missing announcer script ' + tag + ' / ' + key);
      const path = recordingFile(root, tag, text);
      if (!existsSync(path)) continue; // new translation invalidates an old take immediately
      const clip = readFileSync(path);
      if (!clip.length || clip.length > 150000) throw Error('Invalid recording ' + path);
      clips[id] = clip.toString('base64');
    }
    if (!Object.keys(clips).length) return;
    const data = JSON.stringify(clips);
    if (data.length > 2000000) throw Error('Voice pack too large ' + tag);
    const hash = digest(data);
    if (!store) {
      mkdirSync(join(dest, 'voices'), { recursive:true });
      writeFileSync(join(dest, 'voices', hash + '.json'), data);
    }
    return hash;
  }
  // The website serves both. The Store app only knows about its own hash.
  const alternate = make(storeLines);
  return store ? alternate : make(lines);
}
