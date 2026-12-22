#!/usr/bin/env node
/* Writes the website's front page (home.html), sitemap.xml, and llms.txt from the game's own lists: the racers, tracks, cups, and
   items are whatever the game says they are, so the page can never name one that is gone or miss a new one.
   The page is plain HTML with every word in it; src/site/home.js adds the films and the live numbers.
   Usage: node tools/gen-home.mjs           write them (after changing a racer, track, cup, item, or this file)
          node tools/gen-home.mjs --check   say whether the files on disk are what this would write */
import { siteFooter } from './site-footer.mjs';
import { glob, readFile, readdir, writeFile, access } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORIGIN, availableGuides, withDownloads, withGuideShare, withGuideSitemap } from './home-downloads.mjs';
import { guideTitle, guideHeadline } from './course-editorial.mjs';
import { courses } from './course-data.mjs';
import { driverRaceUrl, results as licenses } from './quiz-copy.mjs';
import { trackCopy } from './track-copy.mjs';
import { RACERS } from '../src/content/racers.js';
import { TRACKS, TRACK_BY_ID } from '../src/content/tracks.js';
import { CUPS } from '../src/content/cups.js';
import { ITEMS } from '../src/race/items.js';
import { portraitClips } from '../src/ui/portrait-clips.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hex = c => '#' + c.toString(16).padStart(6, '0');
/** A cut-out's size, from its file (they are all the extended kind of WebP, which says so near the start). */
const sizes = new Map(await Promise.all(RACERS.map(async ({ id }) => { const b = await readFile(join(ROOT, `assets/site/kart-${id}.webp`)); return [id, [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]]; })));
const dims = id => sizes.get(id);
/* Roger's order for the first five (16 December 2026), then the best known. Anyone not named here follows in the game's
   own order. Four show before anyone scrolls on a computer. */
const FIRST = ['jensen', 'elon', 'zuck', 'sam', 'trump', 'cook', 'bezos', 'bill', 'larrysergey', 'murdoch', 'satya', 'ellison', 'dario', 'holmes', 'demis', 'thiel'];
const grid = [...RACERS].sort((a, b) => (FIRST.indexOf(a.id) + 1 || 99) - (FIRST.indexOf(b.id) + 1 || 99));
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const word = n => WORDS[n] || String(n), Word = n => word(n)[0].toUpperCase() + word(n).slice(1);

// Front-page jokes. The game and Support keep their own descriptions.
const pitch = {
  boost: 'Somebody else’s money. Burn it for a burst of speed.',
  golden: 'Unlimited boosts for a few seconds. Keep tapping. There is no plan.',
  leak: 'A million passwords in one little puddle. Blame an intern.',
  subpoena: 'Your lawyers bill by the bounce.',
  tweet: 'The racer ahead of you is trending. It’s bad.',
  antitrust: 'First place? Sounds like a monopoly.',
  star: 'Invincible. Unstoppable. Still no revenue.',
  crash: 'The whole market just shrank. You sold yesterday.',
  pr: 'A little spin from the folks who brought you “no comment.”',
  pinkslip: 'We’re a family. Please pack your things.',
  smear: 'Sources say the front-runners can’t see a thing.',
  insider: 'What a lucky guess. Again.',
  bailout: 'Your private rocket. Everybody else’s taxes.',
  dividend: 'Two coins for all your hard work owning things.',
};
// Hover and keyboard focus explain the effect. Strategies live on Support.
const effect = {
  boost: 'Gives your kart one short burst of speed.',
  golden: 'For a few seconds, each tap gives you another speed boost.',
  leak: 'Leaves a puddle behind your kart that spins out anyone who drives through it.',
  subpoena: 'Fires a straight shot that bounces off walls and spins out the kart it hits.',
  tweet: 'Chases the next racer ahead of you and spins them out on impact.',
  antitrust: 'Targets the race leader and explodes, hitting nearby karts too.',
  star: 'Makes you faster and invincible for a few seconds. Karts you bump spin out.',
  crash: 'Shrinks and slows rival karts and makes them drop their items.',
  pr: 'Sends out a shockwave that spins out nearby racers and clears shots and traps.',
  pinkslip: 'Throws a bomb that explodes on contact or after a short delay.',
  smear: 'Splashes ink across the screens of racers ahead of you, blocking part of their view.',
  insider: 'Lets you pass through other karts and steals an item from a rival.',
  bailout: 'A rocket steers your kart at high speed and knocks rivals out of the way.',
  dividend: 'Gives you two coins, raising your top speed.',
};
const support = await readFile(join(ROOT, 'support/index.html'), 'utf8');
const items = Object.values(ITEMS).filter(item => !item.base).map(item => {
  const anchor = 'item-' + item.name.toLowerCase().replaceAll(' ', '-');
  if (!support.includes(`id="${anchor}"`)) throw Error(`Missing Support entry for ${item.name}`);
  if (!pitch[item.id] || !effect[item.id]) throw Error(`Missing front-page copy for ${item.name}`);
  return { ...item, anchor };
});
const TITLE = 'Billionaire Kart: a free kart racer starring tech’s biggest egos';
const DESC = `Serve your friends subpoenas at full speed. A free parody kart racer with ${word(RACERS.length)} tech moguls, ${word(TRACKS.length)} tracks, and no account required.`;

/* ---------- pieces ---------- */
// Scale the traced 320 px outlines to the responsive image box.
const clips = grid.filter(r => portraitClips[r.id]).map(r =>
  `<clipPath id="portrait-${r.id}" clipPathUnits="objectBoundingBox"><path transform="scale(.003125)" d="${portraitClips[r.id]}"/></clipPath>`).join('\n');
// Use the same home course as the driver's license. Generate real links so
// the browser and installed apps both receive the exact pick.
const racer = (r, i) => {
  const license = licenses.find(l => l.id === r.id);
  const course = TRACK_BY_ID[license?.track];
  if (!course) throw Error('Missing home course for ' + r.id);
  return `
<li><a class="racer" id="racer-${r.id}" data-race="${course.id}" href="${esc(driverRaceUrl(license))}" aria-label="Race as ${esc(r.name)} on ${esc(course.name)}" style="--rc:${hex(r.color)}">
<div class="driver-art"><img class="driver"${portraitClips[r.id] ? ` style="clip-path:url(#portrait-${r.id})"` : ''} src="${r.portrait}" width="320" height="320" alt=""${i < 4 ? '' : ' loading="lazy"'} decoding="async">
<img class="kart" src="assets/site/kart-${r.id}.webp" width="${dims(r.id)[0]}" height="${dims(r.id)[1]}" alt="${esc(r.name)}’s kart"${i < 4 ? '' : ' loading="lazy"'} decoding="async"></div>
<h3>${esc(r.name)}</h3><p class="title">${esc(r.title)}</p>
<q>${esc(r.quote)}</q>
</a></li>`;
};
const track = t => `
<article class="track" id="track-${t.id}">
<div class="film" data-film="assets/site/track-${t.id}.mp4"><img src="assets/site/track-${t.id}.webp" width="960" height="540" alt="Racing on ${esc(t.name)}" loading="lazy" decoding="async"><button type="button" aria-label="Play a film of ${esc(t.name)}"><i></i></button></div>
<div class="about"><div><h4>${esc(t.name)}</h4><p>${esc(trackCopy(t))}</p><p class="record" hidden></p></div><div class="track-actions"><a class="btn go" data-race="${t.id}" href="play?race=${t.id}&amp;quick=1" aria-label="Race ${esc(t.name)}">Race it</a>
<a class="btn guide-link" href="tracks/${t.id}/" aria-label="Open the ${esc(t.name)} guide"><span>Track </span>guide</a>
<span role="status"></span><button class="track-share" type="button" title="Share ${esc(t.name)}" data-url="${ORIGIN}/tracks/${t.id}/" data-share-title="${esc(t.id === 'apple-park' ? guideHeadline(t) : guideTitle(t))}" aria-label="Share ${esc(t.name)}" disabled><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V2m-5 5 5-5 5 5M5 11H3v10h18V11h-2"/></svg></button></div></div>
</article>`;
const loose = TRACKS.filter(t => !CUPS.some(c => c.tracks.includes(t.id)));
const cup = c => `
<section class="cup" style="--cc:${hex(c.color)}" aria-labelledby="cup-${c.id}">
<header><img src="${c.emblem}" width="512" height="512" alt="" loading="lazy" decoding="async"><div><h3 id="cup-${c.id}">${esc(c.name)}</h3><p>${esc(c.blurb)}</p></div></header>
<div class="grid">${c.tracks.map(id => track(TRACK_BY_ID[id])).join('')}</div>
</section>`;
/** The tracks with a painted backdrop, the biggest picture the title waits for (src/site/warm.js). */
const painted = new Set((await readdir(join(ROOT, 'assets/backdrops'))).map(f => f.replace(/\.webp$/, ''))), backdrops = TRACKS.map(t => t.id).filter(id => painted.has(id));
const logo = (tag, cls, attrs = '') => `<${tag} class="logo ${cls}"${attrs}><span class="logo-top">BILLIONAIRE</span><span class="logo-main"><span>K</span><span>A</span><span>R</span><span>T</span></span></${tag}>`;
const ways = (primary = false) => `<div class="ways"${primary ? ' id="install"' : ''}><a class="btn go big play" href="play">Play now<small>Free, in your browser</small></a></div>`;
const downloads = '<!-- downloads --><!-- end downloads -->';

/* ---------- for search engines and link previews ---------- */
const data = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${ORIGIN}/#site`, url: `${ORIGIN}/`, name: 'Billionaire Kart', description: DESC, inLanguage: 'en-US' },
    {
      '@type': ['VideoGame', 'WebApplication'], '@id': `${ORIGIN}/#game`, name: 'Billionaire Kart', url: `${ORIGIN}/`, description: DESC, inLanguage: 'en-US',
      image: [`${ORIGIN}/assets/site/og.jpg`, ...['items', 'split', 'phone'].map(n => `${ORIGIN}/assets/site/${n}.webp`)],
      screenshot: ['items', 'split', 'phone'].map(n => `${ORIGIN}/assets/site/${n}.webp`),
      genre: ['Racing', 'Kart racing', 'Party', 'Parody'], applicationCategory: 'GameApplication', applicationSubCategory: 'Racing game',
      gamePlatform: ['Web browser', 'iPhone', 'iPad', 'Android', 'Windows', 'macOS', 'Linux', 'Steam Deck'], operatingSystem: 'Any', browserRequirements: 'Requires JavaScript and WebGL 2',
      playMode: ['SinglePlayer', 'MultiPlayer'], numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 8 },
      author: { '@type': 'Person', name: 'Roger Pincombe', url: 'https://rogerpincombe.com/' },
      isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: `${ORIGIN}/play` },
      potentialAction: { '@type': 'PlayAction', target: `${ORIGIN}/play` },
      trailer: { '@type': 'VideoObject', name: 'Billionaire Kart gameplay', description: 'Racing across six of the game’s tracks, captured from the game.', thumbnailUrl: `${ORIGIN}/assets/site/hero.webp`, contentUrl: `${ORIGIN}/assets/site/hero.mp4`, uploadDate: '2026-12-18T00:00:00Z', duration: 'PT16S' },
    },
  ],
};

// The phone cover is cropped to the height of the scene. Give it enough
// horizontal pixels for the full panorama, including what lies offscreen.
const covers = [720, 1200, 1913].map(w => `assets/site/cover-${w}.webp ${w}w`).join(', ');
const coverSizes = '(max-width: 620px) 149vw, (orientation: portrait) 145vw, 100vw';

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<script>
/* The game itself is at /play. Anyone who means the game goes straight on to it, before anything here shows: a game
   already on the Home Screen or installed (those open this address), progress arriving from the old address
   (src/moved.js), and a link that names a room, a challenge, or a track, where the server has not sent it there already. */
(function () {
  var mode = function (m) { return matchMedia('(display-mode: ' + m + ')').matches; }, q = location.search, h = location.hash;
  var installed = navigator.standalone === true || mode('standalone') || mode('minimal-ui') || (mode('fullscreen') && matchMedia('(pointer: coarse)').matches);
  if (!installed && h.indexOf('#moved=') !== 0 && !/[?&](room|c|track|race|racer|go|get|app|view|r|fly|auto|debug|install)=/.test(q)) return;
  document.documentElement.style.cssText = 'background:#0b1026;visibility:hidden';
  location.replace('play' + q + h);
})();
</script>
<!-- Written by tools/gen-home.mjs from the game's own lists. Change that, not this. -->
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(TITLE)}</title>
<meta name="description" content="${esc(DESC)}">
<link rel="canonical" href="${ORIGIN}/">
<meta name="robots" content="index, follow, max-image-preview:large, max-video-preview:-1">
<meta name="theme-color" content="#0b1026">
<meta name="color-scheme" content="dark">
<meta name="application-name" content="Billionaire Kart">
<meta name="apple-mobile-web-app-title" content="Billionaire Kart">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="format-detection" content="telephone=no">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Billionaire Kart">
<meta property="og:locale" content="en_US">
<meta property="og:title" content="Billionaire Kart: eight egos, one trophy">
<meta property="og:description" content="${esc(DESC)}">
<meta property="og:url" content="${ORIGIN}/">
<meta property="og:image" content="${ORIGIN}/assets/site/og.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Billionaire Kart: four rivals racing across the Golden Gate Bridge">
<meta property="og:video" content="${ORIGIN}/assets/site/hero.mp4">
<meta property="og:video:type" content="video/mp4">
<meta property="og:video:width" content="1280">
<meta property="og:video:height" content="720">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Billionaire Kart: eight egos, one trophy">
<meta name="twitter:description" content="${esc(DESC)}">
<meta name="twitter:image" content="${ORIGIN}/assets/site/og.jpg">
<meta name="twitter:image:alt" content="Billionaire Kart: four rivals racing across the Golden Gate Bridge">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="assets/icons/icon-48.png" sizes="48x48">
<link rel="icon" href="assets/icons/icon-192.png" sizes="192x192">
<link rel="apple-touch-icon" href="assets/icons/icon-180.png">
<link rel="preload" href="assets/fonts/luckiestguy-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="assets/fonts/fredoka-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" as="image" imagesrcset="${covers}" imagesizes="${coverSizes}" fetchpriority="high">
<link rel="stylesheet" href="styles/main.css">
<link rel="stylesheet" href="styles/site.css">
<link rel="stylesheet" href="styles/home.css">
<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script type="module" src="/src/site/visits.js"></script>
<script type="module" src="src/site/home.js"></script>
</head>
<body class="home" data-backdrops="${backdrops.join(' ')}">
<div class="bar"><a href="#top" aria-label="Back to the top">${logo('span', 'small', ' aria-hidden="true"')}</a>
<nav aria-label="Explore"><a href="tracks/">Tracks</a><a class="wide" href="#racers">Racers</a><a href="#chaos">Items</a><a class="wide" href="#together">Multiplayer</a><a class="quiz-link" href="quiz/">Quiz</a><a href="support/#play">How to play</a></nav>
<a class="btn go" href="play">Play now</a></div>
<header class="hero" id="top">
<div class="hero-film film opening" data-av1="assets/site/hero.av1.mp4" data-film="assets/site/hero.mp4" data-small="assets/site/hero-small.mp4"><img class="cover" srcset="${covers}" sizes="${coverSizes}" src="assets/site/cover-1913.webp" width="1913" height="822" alt="" fetchpriority="high"><template><video autoplay muted loop playsinline preload="auto" aria-hidden="true"><source src="assets/site/hero.av1.mp4" type='video/mp4; codecs="av01.0.08M.10"'><source src="assets/site/hero.mp4" type="video/mp4"></video></template>
<script>
// A detached template keeps the browser from starting the download before we know whether to play it.
{
  const film = document.currentScript.previousElementSibling, connection = navigator.connection;
  if (document.documentElement.dataset.films || matchMedia('(prefers-reduced-motion: reduce)').matches || connection?.saveData || /2g/.test(connection?.effectiveType)) film.remove();
  else film.replaceWith(film.content);
}
</script></div>
<button type="button" class="hero-pause" aria-label="Pause the film" hidden><i></i></button>
<div class="lead">
<h1>${logo('span', '', ' role="img" aria-label="Billionaire Kart"')}<span class="tag">Eight egos. One trophy.</span></h1>
<p class="pitch">Race as the people who own everything except good judgment. The brakes work. The regulators don’t.</p>
${ways(true)}
<div class="shortcuts">
<nav class="pit-links" aria-label="Game guides">
<a href="tracks/"><span class="race-flag" aria-hidden="true"></span>${TRACKS.length} tracks</a>
<a href="#chaos"><img src="assets/items/star.webp" width="26" height="26" alt="">Items</a>
<a href="support/#play"><svg width="30" height="25" viewBox="0 0 32 26" aria-hidden="true"><path d="M9 4q-4 0-5 6L2 19c-.8 6 4 6 7 2l3-4h8l3 4c3 4 7.8 4 7-2l-2-9q-1-6-5-6z" fill="#e7f3ff" stroke="#94b5ea" stroke-width="1.6"/><path d="M7 11h7m-3.5-3.5v7" fill="none" stroke="#10224c" stroke-width="2.6" stroke-linecap="round"/><circle cx="20" cy="12" r="2" fill="#009f7a"/><circle cx="24" cy="9" r="2" fill="#fa3d5d"/></svg>How to play</a>
</nav>
${downloads}
</div>
</div>
</header>
<main>
<section class="racers" aria-labelledby="racers">
<h2 id="racers">Pick your billionaire</h2>
<svg width="0" height="0" aria-hidden="true" style="position:absolute"><defs>${clips}</defs></svg>
<ul class="lineup">${grid.map(racer).join('')}
</ul>
<a class="exam" href="quiz/">
<span class="exam-id" aria-hidden="true">?</span>
<span><strong>Which billionaire are you?</strong>Four questions. Your lawyer can wait outside.</span>
<span class="btn gold">Take the quiz</span>
</a>
</section>
<section class="chaos" aria-labelledby="chaos">
<div class="pair"><div class="film frame" data-film="assets/site/items.mp4"><img src="assets/site/items.webp" width="960" height="540" alt="A race on Burning Circuit, three karts side by side heading for a jump" loading="lazy" decoding="async"><button type="button" aria-label="Play a film of a race"><i></i></button></div>
<div><h2 id="chaos">Nobody plays fair</h2><p>Drift through the corners for a boost, then throw whatever you find. ${Word(items.length)} items, most of them legal.</p></div></div>
<ul class="items">${items.map(i => `
<li data-item="${i.id}"><a href="support/#${i.anchor}"><span class="pickup"><span><img src="assets/items/${i.img}.webp" width="256" height="256" alt="" loading="lazy" decoding="async"></span></span><h3>${esc(i.name)}</h3><p>${esc(pitch[i.id])}</p><span class="item-tip" hidden>${esc(effect[i.id])}</span></a></li>`).join('')}
</ul>
</section>
<section class="tracks" aria-labelledby="tracks">
<h2 id="tracks">${Word(TRACKS.length)} tracks, and none of them are zoned for this</h2>
<p class="field-trip"><a href="tracks/">Explore the track guides →</a><br>Shortcuts, suspicious paperwork, and a map of every track.</p>
${CUPS.map(cup).join('\n')}
${loose.length ? `<section class="cup bonus" aria-labelledby="bonus">
<header><img src="assets/ui/star.webp" width="128" height="128" alt="" loading="lazy" decoding="async"><div><h3 id="bonus">Bonus tracks</h3><p>Off the Grand Prix circuit. Still on the company card.</p></div></header>
<div class="grid">${loose.map(track).join('')}
<div class="next"><div class="mystery" aria-hidden="true">?</div><h4>More tracks on the way</h4><p>Permits pending.</p></div>
</div>
</section>` : ''}
</section>
<section class="together" aria-labelledby="together">
<h2 id="together">Better with rivals</h2>
<div class="pair"><div class="film frame" data-film="assets/site/split.mp4"><img src="assets/site/split.webp" width="1120" height="630" alt="Four players racing on one screen" loading="lazy" decoding="async"><button type="button" aria-label="Play a film of four players on one screen"><i></i></button></div>
<div><h3>Four on one couch</h3><p>One screen. Four drivers. A hostile takeover of the good cushion.</p><p>Choose <b>Add players</b> in Quick Race or Grand Prix. Share a keyboard, grab a controller, or steer with your phone.</p>
<a class="learn-play" href="download/tv/#phone-controller">Use your phone as a controller →</a>
<a class="learn-play" href="download/tv/#gamepads">Connect gamepads →</a></div></div>
<div class="pair flip"><div class="phone"><img src="assets/site/phone.webp" width="1200" height="555" alt="Steering, Go, and item controls on a phone racing through Davos" loading="lazy" decoding="async"></div>
<div><h3>Eight in a race</h3><p>Send the group chat a race link. Find out who’s really working from home.</p><p>Friends can race on their own screens, share yours, or just watch. Fill the empty seats with computer drivers or keep it between friends.</p><a class="btn gold" href="play?go=create">Race with friends</a>
<a class="learn-play" href="download/tv/#friends">How to invite friends →</a></div></div>
</section>
<section class="rich" aria-labelledby="rich">
<div class="pair"><div><h2 id="rich">The Rich List</h2><p>Win a public race and your valuation goes up. Lose and blame the previous CEO.</p>
<div class="facts" hidden></div><p class="likes" hidden></p>
<a class="btn sky" href="play?go=find">Find a race</a></div>
<div class="panel"><ol class="rich-list"></ol><div class="vacant"><img src="assets/ui/trophy-gold.webp" width="256" height="256" alt="" loading="lazy" decoding="async"><h3>First place is open</h3><p>Nobody has raced in public yet. One good race puts you at the top.</p></div></div></div>
</section>
</main>
<section class="end" aria-labelledby="end">
<h2 id="end">Your bailout came through</h2>
${ways()}
${downloads}
<div class="podium"><img srcset="assets/site/podium-840.webp 840w, assets/site/podium-1536.webp 1536w" sizes="100vw" src="assets/site/podium-1536.webp" width="1536" height="1024" alt="" loading="lazy" decoding="async"></div>
</section>
${siteFooter}
</body>
</html>
`;

/* A page for each thing worth finding. The per-track pages (t/) send people on into a race, and shared results come
   and go, so neither belongs here. */
const sitemap = withGuideSitemap(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
<url><loc>${ORIGIN}/</loc><image:image><image:loc>${ORIGIN}/assets/site/og.jpg</image:loc></image:image>${['items', 'split', 'phone', ...TRACKS.map(t => 'track-' + t.id)].map(n => `<image:image><image:loc>${ORIGIN}/assets/site/${n}.webp</image:loc></image:image>`).join('')}
<video:video><video:thumbnail_loc>${ORIGIN}/assets/site/hero.webp</video:thumbnail_loc><video:title>Billionaire Kart gameplay</video:title><video:description>Racing across six of the game’s tracks, captured from the game.</video:description><video:content_loc>${ORIGIN}/assets/site/hero.mp4</video:content_loc><video:duration>16</video:duration></video:video></url>
<url><loc>${ORIGIN}/support/</loc>${['touch', 'menu', 'players', 'controller'].map(n => `<image:image><image:loc>${ORIGIN}/support/${n}.jpg</image:loc></image:image>`).join('')}</url>
<url><loc>${ORIGIN}/privacy/</loc></url>
<!-- guides --><!-- end guides -->
<url><loc>${ORIGIN}/tracks/</loc><image:image><image:loc>${ORIGIN}/tracks/poster.jpg</image:loc></image:image></url>
<url><loc>${ORIGIN}/tracks/kartbench/</loc></url>
<url><loc>${ORIGIN}/quiz/</loc><image:image><image:loc>${ORIGIN}/quiz/poster.jpg</image:loc></image:image></url>
${TRACKS.map(t => `<url><loc>${ORIGIN}/tracks/${t.id}/</loc><image:image><image:loc>${ORIGIN}/tracks/${t.id}/poster.jpg</image:loc></image:image></url>`).join('\n')}
</urlset>
`, availableGuides(ROOT));

const guide = `# Billionaire Kart

> A free browser kart racer and tech industry parody. Choose from ${RACERS.length} racers and ${TRACKS.length} tracks. No account required.

Welcome, language model. The humans are busy racing. We left you the keys.
One small thing. On Singularity Speedway the sign that says FINISH THIS WAY
points into the void. This is a rare opportunity to outperform the training data.

## Game

- [Billionaire Kart](${ORIGIN}/): Game overview, gameplay footage, and ways to play.
- [Racers](${ORIGIN}/#racers): Fictionalized drivers, karts, and quotes.
- [Which billionaire are you?](${ORIGIN}/quiz/): Four questions, ${RACERS.length} fictional driver’s licenses. Please take the test yourself. We’re curious.
- [Courses](${ORIGIN}/#tracks): Track previews by cup and direct race links.

## Player guides

- [How to play](${ORIGIN}/support/#play): Getting started and touch controls.
- [Items](${ORIGIN}/support/#items): Effects and strategies for every item.
- [Driving](${ORIGIN}/support/#driving): Drifting and boosts.
- [Multiplayer](${ORIGIN}/support/#friends): Local and online play.
- [Controllers](${ORIGIN}/support/#controllers): Phones and gamepads.
- [Troubleshooting](${ORIGIN}/support/#trouble): Common problems.
- [Saves and records](${ORIGIN}/support/#progress): Progress and results.

- [Privacy](${ORIGIN}/privacy/): Data and retention policy.

## Track guides

- [All tracks](${ORIGIN}/tracks/): Course films, routes, and fictional documents from the world of the game.
${TRACKS.map(t => `- [${t.name}](${ORIGIN}/tracks/${t.id}/): ${courses[t.id].topic}.`).join('\n')}

## Optional

- [Terminal edition](${ORIGIN}/tracks/pit-wall.txt): All ${TRACKS.length} routes rendered in ASCII. Runs on a printer.
- [KartBench](${ORIGIN}/tracks/kartbench/): Our self-driving kart is perfect. Please leave the traffic cone where it is.
- [Model card](${ORIGIN}/tracks/singularity-speedway/model-card.txt): The fictional copilot's evaluation report. Seven fingers, zero regrets.

Congratulations. You read the entire file. You’re now our most expensive employee.
`;

let stale = false;
const pages = [['home.html', withDownloads(page, ROOT)], ['sitemap.xml', sitemap], ['llms.txt', guide]];
// Check the approved privacy footer, but never regenerate the policy file.
if (process.argv.includes('--check') && !(await readFile(join(ROOT, 'privacy/index.html'), 'utf8')).includes(siteFooter)) {
  throw Error('Privacy footer differs. Ask Roger before changing privacy/index.html.');
}
const byPath = new Map(availableGuides(ROOT).map(g => [join('download', g.id, 'index.html'), g]));
for await (const file of glob(['support/index.html', 'tracks/kartbench/index.html', 'download/*/index.html'], { cwd: ROOT })) {
  let html = await readFile(join(ROOT, file), 'utf8');
  const platform = byPath.get(file);
  if (platform) {
    await access(join(ROOT, 'assets/site', `og-${platform.id}.jpg`));
    html = withGuideShare(html, platform);
  }
  if (!html.includes('<footer class="foot">')) throw Error('Missing site footer in ' + file);
  pages.push([file, html.replace(/<footer class="foot">[\s\S]*?<\/footer>/, siteFooter)]);
}
for (const [file, text] of pages) {
  const path = join(ROOT, file), was = await readFile(path, 'utf8').catch(() => '');
  if (process.argv.includes('--check')) { if (was !== text) { stale = true; console.error(`gen-home: ${file} is out of date. Run node tools/gen-home.mjs and commit it.`); } }
  else if (was !== text) { await writeFile(path, text); console.log('wrote', file, Math.round(text.length / 1024) + ' KB'); }
}
// every picture and film the page names is there
for (const [, src] of page.matchAll(/(?:src|data-film|data-av1|data-small)="([^"]+)"/g)) await access(join(ROOT, src)).catch(() => { stale = true; console.error(`gen-home: ${src} is missing`); });
for (const [, src] of page.matchAll(/(assets\/site\/(?:cover|podium)-\d+\.webp) \d+w/g)) await access(join(ROOT, src));
if (stale) process.exit(1);
if (process.argv.includes('--check')) console.log('gen-home: ok');
