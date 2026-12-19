#!/usr/bin/env node
// Generate the readable course guides. /t/ remains the fast way into a race.
// Run with --check to check the published HTML against the tracks and copy.
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { TRACKS } from './tracks.mjs';
import { CUPS } from '../src/content/cups.js';
import { editorial } from './course-editorial.mjs';
import { story, esc, kart } from './course-stories.mjs';
import { courses } from './course-data.mjs';
import { courseMap } from './course-map.mjs';
import { business } from './courses-business.mjs';
import { resorts } from './courses-resorts.mjs';
import { special } from './courses-special.mjs';

const ROOT = fileURLToPath(new URL('../tracks/', import.meta.url));
const BASE = 'https://billionaire-kart.okgodoit.com';
const path = t => t ? '/tracks/' + t.id + '/' : '/tracks/';
const title = t => t ? t.name : 'Track guides';
const cupOf = t => CUPS.find(c => c.tracks.includes(t.id));
const badge = t => `<img alt="" width="46" height="46" src="/${cupOf(t)?.emblem || 'assets/ui/star.webp'}">${cupOf(t)?.name || 'Bonus track'}`;
const logo = `<a class="logo" href="/" aria-label="Billionaire Kart"><span class="logo-top">BILLIONAIRE</span><span class="logo-main"><span>K</span><span>A</span><span>R</span><span>T</span></span></a>`;
const all = 'Track guides';
const label = t => t ? (editorial[t.id].headline + ' · ' + t.name) : 'Thirteen tracks. One very nervous legal department.';
const play = t => `<a class="btn go" href="/play?race=${t.id}" aria-label="Race ${esc(t.name)} now">Race now</a>`;

function page(t, body) {
  const e = t && editorial[t.id], theme = t && courses[t.id];
  const canonical = BASE + path(t);
  const description = t ? `${theme.topic} in ${t.name}. See the route, watch the race, and play free in your browser.` :
    `Find shortcuts, watch gameplay, and race all ${TRACKS.length} Billionaire Kart tracks. Includes the official customs declaration for the yacht you definitely don’t own.`;
  const quote = e?.share || 'Pick a shortcut, jump three yachts, and find out what happened to the lake.';
  const preview = canonical + 'poster.jpg';
  const crumbs = [['Billionaire Kart', BASE + '/'], [all, BASE + path()]];
  if (t) crumbs.push([t.name, canonical]);
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': t ? 'WebPage' : 'CollectionPage', name: title(t), url: canonical, description, image: preview,
      inLanguage: 'en-US', isPartOf: { '@id': BASE + '/#site' }, about: { '@id': BASE + '/#game' },
      ...(t ? {} : { mainEntity: { '@type': 'ItemList', itemListElement: TRACKS.map((course, i) => ({
        '@type': 'ListItem', position: i + 1, name: course.name, url: BASE + path(course),
      })) } }) },
    { '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) },
  ] };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<!-- Made by tools/gen-guides.mjs. The secret shortcut for people reading the source is /tracks/pit-wall.txt -->
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title(t))}${t ? ' track guide' : ''} · Billionaire Kart</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta name="theme-color" content="#0b1026">
<meta name="robots" content="max-image-preview:large">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Billionaire Kart">
<meta property="og:title" content="${esc(label(t))}">
<meta property="og:description" content="${esc(quote)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${preview}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:alt" content="${esc(title(t))} · Billionaire Kart racing poster">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(label(t))}">
<meta name="twitter:description" content="${esc(quote)}">
<meta name="twitter:image" content="${preview}">
<meta name="twitter:image:alt" content="${esc(title(t))} · Billionaire Kart racing poster">
<script type="application/ld+json">${JSON.stringify(schema).replaceAll('<', '\\u003c')}</script>
<link rel="icon" href="/assets/icons/icon-48.png" sizes="48x48">
<link rel="apple-touch-icon" href="/assets/icons/icon-180.png">
<link rel="stylesheet" href="/styles/main.css">
<link rel="stylesheet" href="/styles/site.css">
<link rel="stylesheet" href="/styles/home.css">
<link rel="stylesheet" href="/tracks/guides.css">
<script type="module" src="/tracks/guides.js"></script>
${t ? `<link rel="stylesheet" href="/tracks/${section(t)}.css">
<script type="module" src="/tracks/${section(t)}.js"></script>` : ''}
</head>
<body class="guides ${section(t)} ${theme ? 'is-' + theme.type : 'directory'}"${theme ? ` style="--accent:${theme.color};--shade:${theme.shade}"` : ''}>
<header class="mast"><div class="game-brand">${logo}${kart(theme?.driver || 'elon')}</div>
<nav>${t ? '<a href="/tracks/">All tracks</a>' : '<a href="/#tracks">Home</a>'}
<button class="send" aria-label="Share" hidden><svg width="18" height="20" viewBox="0 0 24 26" aria-hidden="true"><path d="M12 17V3M5 10l7-7 7 7M6 14H3v10h18V14h-3" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" fill="none"/></svg><span>Share</span></button><span class="copied" role="status"></span></nav>
</header>
<main>${body}</main>
<footer class="fine"><a href="/">Billionaire Kart</a><a href="/support/">How to play</a><a href="/privacy/">Privacy</a><a href="/tracks/pit-wall.txt">ASCII edition</a></footer>
</body>
</html>
`;
}

function section(t) {
  if (!t) return '';
  switch (courses[t.id].type) {
    case 'exchange': case 'bill': case 'memo': case 'transit': return 'business';
    case 'summit': case 'postcard': case 'listing': case 'festival': return 'resorts';
    default: return 'special';
  }
}

function detail(t, map, i) {
  const c = courses[t.id], e = editorial[t.id], next = TRACKS[(i + 1) % TRACKS.length];
  const theme = section(t);
  const body = { business, resorts, special }[theme]({
    t, c, e, esc, kart, play: play(t), map: map.svg, story: story(t, c),
    notes: `<ol>${c.notes.map(([, name, tip], j) => `<li><b>${j + 1}</b><div><h3>${esc(name)}</h3><p>${esc(tip)}</p></div></li>`).join('')}</ol>`,
    flyby: `<div class="flyby"><img class="vista" fetchpriority="high" src="/assets/tracks/og/${t.id}.jpg" width="1200" height="630" alt="${esc(t.name)} in Billionaire Kart">
<video muted playsinline loop preload="none" data-src="/tracks/${t.id}/flyby.mp4" aria-label="Aerial tour of ${esc(t.name)}"></video><button class="fly-control" aria-label="Play flyby" type="button" hidden></button></div>`,
    clip: `<video class="race-video" controls playsinline preload="none" aria-label="Race footage from ${esc(t.name)}" poster="/assets/site/track-${t.id}.webp" src="/assets/site/track-${t.id}.mp4"></video>`,
    poster: `<a class="poster" href="poster.jpg" download="${t.id}-billionaire-kart.jpg"><img src="poster.jpg" loading="lazy" width="1200" height="630" alt="Save the ${t.name} poster"></a>`,
    next: `<a class="next-guide" href="${path(next)}"><img src="/assets/site/track-${next.id}.webp" alt="" width="960" height="540" loading="lazy"><span>Next track<b>${next.name}</b></span><strong>→</strong></a>`,
  });
  return page(t, body);
}

function directory() {
  return page(null, `<div class="masthead"><h1>Track <span>guides</span></h1>
<p>${TRACKS.length} tracks. Pick a shortcut. Or a fight with a billionaire.</p></div>
${[...CUPS.map(c => c.id), 'bonus'].map(id => {
    const group = TRACKS.filter(t => (cupOf(t)?.id || 'bonus') === id);
    if (!group.length) return '';
    return `<section class="collection" id="${id}"><h2>${badge(group[0])}</h2><div>${group.map(t => `
<a class="tile" href="${path(t)}" style="--accent:${courses[t.id].color}">
<img src="/assets/tracks/og/${t.id}.jpg" alt="" width="1200" height="630"${TRACKS.indexOf(t) > 3 ? ' loading="lazy"' : ''}>
<div><h3>${t.name}</h3><p>${esc(editorial[t.id].headline)}</p></div></a>`).join('')}</div></section>`;
  }).join('')}
<a class="lab" href="/tracks/kartbench/">Think you can outdrive our AI? <strong>Run KartBench →</strong></a>`);
}

async function save(file, html) {
  const name = join(ROOT, file);
  if (process.argv.includes('--check')) {
    if (file.endsWith('.html')) {
      for (const [, src] of html.matchAll(/(?:src|poster|href)="([^"]+)"/g)) {
        if (/^(https?:|#|\/play)/.test(src)) continue;
        const path = new URL(src, BASE + '/tracks/' + file).pathname;
        await access(join(ROOT, '..', path, path.endsWith('/') ? (path === '/' ? 'home.html' : 'index.html') : ''));
      }
    }
    if (await readFile(name, 'utf8').catch(() => '') !== html) throw Error(file + ' is stale. Run node tools/gen-guides.mjs');
  } else {
    await mkdir(dirname(name), { recursive: true });
    await writeFile(name, html);
  }
}
const maps = [];
for (const [i, t] of TRACKS.entries()) {
  const c = courses[t.id], map = courseMap(t, c.notes);
  maps.push(`${String(i+1).padStart(2, '0')}  ${t.name.toUpperCase()}\n${BASE}${path(t)}\n\n${map.ascii}\n\n${c.notes.map(([, name, tip], j) => `[${j + 1}] ${name}\n${tip}`).join('\n\n')}`);
  await save(t.id + '/index.html', detail(t, map, i));
}
await save('index.html', directory());
await save('pit-wall.txt', `B I L L I O N A I R E   K A R T   /   TERMINAL EDITION
=======================================================
All ${TRACKS.length} tracks, rendered on a single character card.
Ray tracing is off. Tracing with your finger is supported.
Numbers mark the driving notes. Use a fixed-width font.

${maps.join('\n\n' + '-'.repeat(57) + '\n\n')}

FINISH
Graphics budget remaining: the entire graphics budget.
${BASE}/tracks/kartbench/
`);
console.log('course guides: ' + TRACKS.length + ' courses, directory, and text maps');
