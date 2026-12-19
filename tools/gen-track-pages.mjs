#!/usr/bin/env node
/* Generate the static per-track share pages: t/<track-id>/index.html (#421).

   A chat app's unfurler reads a link's HTML without running JavaScript, so a
   shared /?track=<id> link can only ever show the generic home card. Each
   track therefore gets its own static page whose head carries that track's
   title, tagline, and a 1200x630 picture of the track itself
   (assets/tracks/og/<id>.jpg, captured with tools/track-og-shots.mjs). A
   visitor picks a driver in the normal race flow. Links with explicit race
   settings (?cc=, ?r=, ...) still launch the configured race directly.

   Run after adding a track (or changing a name or website line):
     node tools/gen-track-pages.mjs
   It fails loudly when a track's og image is missing, so a new track cannot
   ship a share page pointing at a picture that does not exist. */
import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { trackCopy } from './track-copy.mjs';
import { TRACKS } from './tracks.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://billionaire-kart.okgodoit.com';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const page = t => {
  const title = `Billionaire Kart — ${t.name}`;
  const desc = trackCopy(t);
  const alt = `A race on ${t.name} in Billionaire Kart`;
  const url = `${ORIGIN}/t/${t.id}/`;
  const img = `${ORIGIN}/assets/tracks/og/${t.id}.jpg`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:site_name" content="Billionaire Kart">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:alt" content="${esc(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${img}">
<meta name="twitter:image:alt" content="${esc(alt)}">
<noscript><meta http-equiv="refresh" content="0; url=/play?race=${t.id}"></noscript>
<script>
/* Social apps may append tracking parameters. Only explicit race options
   should enter the development loop that skips racer selection. */
(() => {
  const q = new URLSearchParams(location.search);
  q.delete('track');
  q.delete('race');
  const configured = ['cc', 'r', 'seed', 'level', 'laps', 'auto', 'fly', 'intro', 'q'].some(key => q.has(key));
  const target = configured ? '/?track=${t.id}' : '/play?race=${t.id}';
  const rest = q.toString();
  location.replace(target + (rest ? '&' + rest : '') + location.hash);
})();
</script>
</head>
<body>
<p>Racing to <a href="/play?race=${t.id}">${esc(t.name)}</a>…</p>
</body>
</html>
`;
};

let bad = 0;
for (const t of TRACKS) {
  const img = join(ROOT, 'assets/tracks/og', `${t.id}.jpg`);
  try { await access(img); } catch { console.error(`gen-track-pages: MISSING og image for ${t.id}: assets/tracks/og/${t.id}.jpg (capture it with tools/track-og-shots.mjs)`); bad++; continue; }
  const dir = join(ROOT, 't', t.id);
  if (process.argv.includes('--check')) {
    const html = await readFile(join(dir, 'index.html'), 'utf8').catch(() => '');
    if (html !== page(t)) {
      console.error(`Stale share page for ${t.name}. Run node tools/gen-track-pages.mjs.`);
      bad++;
    }
    continue;
  }
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.html'), page(t));
  console.log('gen-track-pages: wrote t/' + t.id + '/index.html');
}
if (bad) { console.error(`gen-track-pages: ${bad} track(s) skipped`); process.exit(1); }
console.log(`gen-track-pages: ${TRACKS.length} track pages`);
