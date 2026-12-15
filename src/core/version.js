/* The race version: which code will decide a race on this device. Everyone in an online race must have the same one
   (docs/native/offline-updates.md). tools/build-site.mjs publishes each file that can change a race with one extra last
   line, which records that file's hash when the file runs; this joins what was recorded. So the answer is about the
   code in memory: a page that loaded half of it before a deploy and half after reports a version nobody published.
   Used in the browser and by the site builder, so it needs nothing but plain JavaScript (an app's own pages are not a
   secure context on iPhone, where crypto.subtle is missing). */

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

/** This page's race version, or '' for files served straight from the repository. Ask only once the online modules
    (src/net/) have loaded: they count too. */
export const raceVersion = () => raceFingerprint(globalThis.BKR || {});
