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
const play = (t, label = 'Play now') => t
  ? `<a class="btn go" data-race="${t.id}" href="/play?race=${t.id}&amp;quick=1" aria-label="Race ${esc(t.name)} now">${label}</a>`
  : '<a class="btn go" href="/play">Play now</a>';
const mapLabels = { report: 'Roadmap', window: 'Map', exchange: 'Exit map', bill: 'Site map',
  filing: 'District map', festival: 'Playa map', listing: 'Directions', chat: 'Star map',
  summit: 'Ski map', postcard: 'Sea chart', memo: 'Floor plan', transit: 'Route map', keynote: 'Map' };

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
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/assets/icons/icon-48.png" sizes="48x48">
<link rel="apple-touch-icon" href="/assets/icons/icon-180.png">
<link rel="stylesheet" href="/styles/main.css">
<link rel="stylesheet" href="/styles/site.css">
<link rel="stylesheet" href="/styles/home.css">
<link rel="stylesheet" href="/tracks/guides.css">
<script type="module" src="/tracks/guides.js"></script>
${t ? `<link rel="stylesheet" href="/tracks/${section(t)}.css">
<script type="module" src="/tracks/${section(t)}.js"></script>` : '<link rel="stylesheet" href="/tracks/directory.css">'}
</head>
<body class="guides ${section(t)} ${theme ? 'is-' + theme.type : 'directory'}"${t?.backdrop?.img ? ` data-backdrops="${t.id}"` : ''}${theme ? ` style="--accent:${theme.color};--shade:${theme.shade}"` : ''}>
<header class="mast"><div class="game-brand">${logo}${kart(theme?.driver || 'elon')}</div>
<nav>${t ? '<a href="/tracks/">All tracks</a>' : '<a href="/#tracks">Home</a>'}
${play(t)}</nav>
</header>
<main>${body}</main>
<div class="end-links">${t ? play(t, 'Race now') : ''}<button class="send" aria-label="Share" hidden><svg width="18" height="20" viewBox="0 0 24 26" aria-hidden="true"><path d="M12 17V3M5 10l7-7 7 7M6 14H3v10h18V14h-3" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" fill="none"/></svg><span>Share ${t ? 'track' : 'guides'}</span></button><span class="copied" role="status"></span></div>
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
    t, c, e, esc, kart, route: `<a class="btn map-jump" href="#route">${mapLabels[c.type]}</a>`, map: map.svg, story: story(t, c),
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
  // One postcard from each stop. Keep the full joke readable on the smallest ticket.
  const postcards = {
    'silicon-valley': 'The brakes are invite-only.',
    'bliss-hills': 'I crashed into your wallpaper.',
    'crypto-cove': 'Bought the\u00a0dip. It was\u00a0wet.',
    'datacenter-dash': 'My prompt drank a lake.',
    'capitol-hill': 'I brake for donors.',
    'burning-circuit': 'I found myself. In VIP.',
    'mars-colony': 'Lovely view. Air sold separately.',
    'singularity-speedway': 'My AI swore there was a bridge.',
    davos: 'I flew here to ban private jets.',
    'international-waters': 'Legally, my dog owns the yacht.',
    'wework-memorial': 'Three laps. Full attendance.',
    'boring-tunnel': 'We invented a worse train.',
    'apple-park': 'I financed a left turn.',
  };
  const tile = t => {
    const n = TRACKS.indexOf(t) + 1;
    return `<a class="tile" href="${path(t)}" style="--accent:${courses[t.id].color}">
  <div class="stamp-pic"><img src="/assets/tracks/og/${t.id}.jpg" alt="" width="1200" height="630"${n > 4 ? ' loading="lazy"' : ''}><b aria-hidden="true">${String(n).padStart(2, '0')}</b></div>
  <div class="stamp-copy"><h3>${esc(t.name)}</h3><p>${esc(postcards[t.id] || editorial[t.id].headline)}</p></div>
</a>`;
  };
  const extras = `<a class="tile cone-test" href="/tracks/kartbench/" style="--accent:var(--gold)">
  <div class="stamp-pic"><svg viewBox="0 0 140 122" aria-hidden="true">
    <g fill="#ff6a22" stroke="#12142b" stroke-linejoin="round" stroke-width="5" transform="rotate(8 70 62)">
      <path d="M15 83 66 71 124 84V96L66 111 15 95Z" fill="#b83215"/>
      <path d="M15 83 66 68 124 84 66 100Z"/><path d="M43 80 60 13Q69 8 79 13L96 80Q72 94 43 80Z"/>
      <path d="M56 30Q68 35 83 30L86 43Q71 49 53 43ZM49 57Q69 63 90 57L93 70Q70 77 46 70Z" fill="#fffdf5" stroke="none"/>
    </g>
  </svg></div>
  <div class="stamp-copy"><h3>KartBench</h3><p>Our AI aced the test. Move the cone.</p></div>
</a>
<details class="expenses">
  <summary>Who paid for this trip?</summary>
  <dl>
    <div><dt>Flight to climate panel</dt><dd>$84,000</dd></div>
    <div><dt>Yacht parking</dt><dd>$16,000</dd></div>
    <div><dt>Government Bailout</dt><dd>−$100,000</dd></div>
    <div><dt>Out of pocket</dt><dd>$0.00</dd></div>
  </dl>
  <strong>Thanks, taxpayers!</strong>
</details>`;
  return page(null, `<div class="postcard">
  <div class="vacation">
    <h1>Wish you were <b>rich!</b></h1>
    <img class="vacation-kart" src="/assets/site/kart-bezos.webp" width="720" height="840" alt="">
    <img class="vacation-coin" src="/assets/items/coin.webp" width="240" height="240" alt="">
    <svg viewBox="0 0 420 160" aria-hidden="true" fill="#fffefa" preserveAspectRatio="none">
      <path d="M20 54Q22 66 30 68Q22 69 20 82Q18 69 10 68Q18 66 20 54ZM389 92Q391 108 401 110Q391 112 389 128Q387 112 377 110Q387 108 389 92ZM371 123Q372 131 378 132Q372 133 371 141Q370 133 364 132Q370 131 371 123ZM270 14Q272 28 280 30Q272 32 270 46Q268 32 260 30Q268 28 270 14Z"/>
    </svg>
  </div>
  <p><strong>${TRACKS.length} track guides.</strong> All on the company card.</p>
</div>
${[...CUPS.map(c => c.id), 'bonus'].map(id => {
    const group = TRACKS.filter(t => (cupOf(t)?.id || 'bonus') === id);
    if (!group.length && id !== 'bonus') return '';
    const cup = CUPS.find(c => c.id === id);
    return `<section class="collection" id="${id}" style="--cc:${cup ? '#' + cup.color.toString(16).padStart(6, '0') : 'var(--sky)'}">
<h2>${cup ? badge(group[0]) : '<img src="/assets/ui/star.webp" alt="" width="46" height="46">Bonus stops'}</h2>
<div>${group.map(tile).join('\n')}${id === 'bonus' ? extras : ''}</div>
</section>`;
  }).join('')}`);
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
