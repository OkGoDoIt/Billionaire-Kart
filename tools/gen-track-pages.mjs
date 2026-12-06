#!/usr/bin/env node
/* Generate the static per-track share pages: t/<track-id>/index.html (#421).

   A chat app's unfurler reads a link's HTML without running JavaScript, so a
   shared /?track=<id> link can only ever show the generic home card. Each
   track therefore gets its own static page whose head carries that track's
   title, tagline, and a 1200x630 picture of the track itself
   (assets/tracks/og/<id>.jpg, captured with tools/track-og-shots.mjs). A
   human visitor is forwarded at once into the race: the meta refresh covers
   no-JS browsers, and the script preserves any extra query parameters
   (?cc=, ?r=, ...) on the way to /?track=<id>.

   Run after adding a track (or changing a name/tagline):
     node tools/gen-track-pages.mjs
   It fails loudly when a track's og image is missing, so a new track cannot
   ship a share page pointing at a picture that does not exist. */
import { mkdir, writeFile, access } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TRACKS } from '../src/content/tracks.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://billionaire-kart.okgodoit.com';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const page = t => {
  const title = `Billionaire Kart — ${t.name}`;
  const desc = `${t.tagline || 'A parody party kart racer.'} Race ${t.name} in Billionaire Kart: eight egos, one trophy, in your browser.`;
  const url = `${ORIGIN}/t/${t.id}/`;
  const img = `${ORIGIN}/assets/tracks/og/${t.id}.jpg`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0; url=/?track=${t.id}">
<script>
/* Into the race at once, keeping any extra parameters the link carried
   (engine class, racers, seed...) instead of dropping them on the floor. */
(() => {
  const q = new URLSearchParams(location.search);
  q.delete('track');
  const rest = q.toString();
  location.replace('/?track=${t.id}' + (rest ? '&' + rest : '') + location.hash);
})();
</script>
</head>
<body>
<p>Racing to <a href="/?track=${t.id}">${esc(t.name)}</a>…</p>
</body>
</html>
`;
};

let bad = 0;
for (const t of TRACKS) {
  const img = join(ROOT, 'assets/tracks/og', `${t.id}.jpg`);
  try { await access(img); } catch { console.error(`gen-track-pages: MISSING og image for ${t.id}: assets/tracks/og/${t.id}.jpg (capture it with tools/track-og-shots.mjs)`); bad++; continue; }
  const dir = join(ROOT, 't', t.id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.html'), page(t));
  console.log('gen-track-pages: wrote t/' + t.id + '/index.html');
}
if (bad) { console.error(`gen-track-pages: ${bad} track(s) skipped`); process.exit(1); }
console.log(`gen-track-pages: ${TRACKS.length} track pages`);
