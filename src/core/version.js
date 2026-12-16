/* The race version: which code decides a race on this device. Everyone in an online race must have the same one
   (docs/native/offline-updates.md). It is a fingerprint of the list in race-files.js, which names every file that can
   change a race. tools/build-site.mjs writes that list into the published copy, and gives each of those files one extra
   last line that records its own hash when it runs. A file that ran and is not the one on the list, because half the
   page was loaded before a deploy, or a track was fetched after one, or a cache kept an old copy, makes the version
   "mixed", which no site ever publishes.
   Used in the browser and by the site builder, so it needs nothing but plain JavaScript (crypto.subtle is missing on
   pages that are not a secure context). */
import files from './race-files.js';

/** One version for a set of files: { path: hash }. 14 hex characters; '' for no files. */
export function raceFingerprint(files) {
  const text = Object.keys(files).sort().map(path => `${path}=${files[path]}\n`).join('');
  if (!text) return '';
  // cyrb53, a 53-bit string hash: it tells builds apart, and nothing here needs to resist an attacker
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
}

/* Every page has run these by the time it asks. One that has not recorded itself is from before files did (a tab left open
   since then), and is not the one on the list either. */
const ALWAYS = ['src/race/race.js', 'src/race/kart.js'];
/** This page's race version now: '' for files served straight from the repository, 'mixed' for a page put together from
    two. Files can still arrive (a track, the online modules), so ask again when they have. */
export function raceVersion() {
  const ran = globalThis.BKR || {};
  return [...Object.keys(ran), ...ALWAYS].some(path => ran[path] !== files[path]) ? 'mixed' : raceFingerprint(files);
}
