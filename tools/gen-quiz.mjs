#!/usr/bin/env node
// node tools/gen-quiz.mjs [--check] [--posters]
// The four choices are just fragment links. They work with scripts off and Back
// undoes the last choice. Only the result needs a public address and an image.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { RACERS, RACER_BY_ID } from '../src/content/racers.js';
import { TRACK_BY_ID } from '../src/content/tracks.js';
import { portraitClips } from '../src/ui/portrait-clips.js';
import { driverRaceUrl, questions, results } from './quiz-copy.mjs';

const root = new URL('../quiz/', import.meta.url);
const origin = 'https://billionaire-kart.okgodoit.com/quiz/';
const plates = {
  dario:'SAFETY 1', demis:'FOLD IT', bill:'UPD8 L8R', elon:'SOON TM',
  satya:'UNMUTE', larrysergey:'404 CHAT', cook:'ADD $999', jensen:'BUY GPU',
  thiel:'I C U', holmes:'1 DROP', trump:'I WON', sam:'UR RIGHT',
  ellison:'PER SEAT', bezos:'BY 9PM', murdoch:'EXCLSV', zuck:'ACCEPT ALL',
};
const art = ['chair', 'traffic', 'wall', 'inch'];
const label = 'Which billionaire are you?';
const tease = 'Four questions. Your lawyer can wait outside.';
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const logo = `<span class="logo"><span class="logo-top">BILLIONAIRE</span><span class="logo-main"><span>K</span><span>A</span><span>R</span><span>T</span></span></span>`;
if (results.length !== 2 ** questions.length || new Set(results.map(r => r.id)).size !== RACERS.length ||
    questions.some((q, i) => q.choices.length !== 2 || !art[i])) throw Error('Each path must lead to a different driver.');
for (const { id, track } of results) {
  if (!RACER_BY_ID[id] || !plates[id] || !TRACK_BY_ID[track]) throw Error('Check the driver, plate, and track for ' + id);
}

// A small binary tree. In #q5 the previous answers led to node 5, whose two
// successors are #q10 and #q11. The last set of links names the drivers.
function round(node) {
  const n = Math.floor(Math.log2(node)), { prompt, choices } = questions[n];
  const next = i => i >= results.length ? results[i - results.length].id + '/' : '#q' + i;
  return `<section class="round${node === 1 ? ' start' : ''}" id="q${node}" aria-labelledby="line${node}" tabindex="-1">
<div class="progress"><b>Question ${n + 1} of ${questions.length}</b><span aria-hidden="true">${questions.map((_, i) => i <= n ? '<i class="on"></i>' : '<i></i>').join('')}</span></div>
<img alt="" src="${art[n]}.svg" width="340" height="174">
<h2 id="line${node}">${esc(prompt)}</h2>
<div class="answers">${choices.map((choice, i) => `<a href="${next(node * 2 + i)}"><span>${'AB'[i]}</span>${esc(choice)}</a>`).join('')}</div>
${node === 1 ? '' : `<a class="undo" href="#q${Math.floor(node/2)}">← Change my last answer</a>`}
</section>`;
}
const quiz = `<main class="quiz">
<h1>Which <em>billionaire</em> are you?</h1>
<p>${tease}</p>
<div class="book">
${Array.from({ length:results.length - 1 }, (_, i) => round(results.length - 1 - i)).join('\n')}
</div>
</main>`;
function license({ id, line }) {
  const { name, portrait, color } = RACER_BY_ID[id], clip = portraitClips[id];
  return `<article class="license" style="--paint:#${color.toString(16).padStart(6,'0')}">
<header>${logo}<span>Driver’s license</span></header>
<div class="bio">
<div class="photo">${clip ? `<svg width="0" height="0" aria-hidden="true"><defs><clipPath id="crop" clipPathUnits="objectBoundingBox"><path transform="scale(.003125)" d="${clip}"/></clipPath></defs></svg>` : ''}
<img width="320" height="320" src="../../${portrait}" alt=""${clip ? ' style="clip-path:url(#crop)"' : ''}></div>
<div class="verdict">
<h1${name.length > 10 ? ' class="duo"' : ''}>${esc(name)}</h1>
<p>${esc(line)}</p></div>
</div>
<footer><span class="plate">${esc(plates[id])}</span>
<span class="seal">Department of<br>Motor Ventures</span>
<img src="../../assets/site/kart-${id}.webp" alt="${esc(name)}’s kart"></footer>
</article>`;
}
function outcome(result) {
  const { id, track, reason } = result, name = esc(RACER_BY_ID[id].name), course = esc(TRACK_BY_ID[track].name);
  return `<main class="result">
${license(result)}
<div class="actions">
<a class="play" href="../../${esc(driverRaceUrl(result))}">Race as ${name}</a>
<a class="again" href="../">Take the quiz</a>
</div>
<div class="pass"><button type="button" hidden>Share license</button><a href="poster.jpg" download="billionaire-kart-${id}.jpg">Save picture</a></div>
<div role="status"></div>
<a class="pick" href="../../tracks/${track}/"><img src="../../assets/site/track-${track}.webp" width="960" height="540" alt=""><span><b>${course} →</b>${esc(reason)}</span></a>
</main>`;
}
function page(result) {
  const url = origin + (result ? result.id + '/' : ''), home = result ? '../../' : '../';
  const name = result && RACER_BY_ID[result.id].name;
  const title = result ? 'I got ' + name + '. ' + label : label;
  const description = result ? result.line : tease + ' Get your Billionaire Kart driver’s license and race as one of ' + RACERS.length + ' drivers.';
  const alt = result ? name + '’s Billionaire Kart license, plate ' + plates[result.id] : 'A flying office chair on the Billionaire Kart driving test';
  return `<!doctype html>
<!-- Made by tools/gen-quiz.mjs. There are no wrong answers. Our board settled. -->
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)} | Billionaire Kart</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#162967">
<link rel="canonical" href="${url}">
${result ? '<meta name="robots" content="noindex,follow">' : `<script type="application/ld+json">${JSON.stringify({ '@context':'https://schema.org','@type':'Quiz',name:title,description,url,image:url+'poster.jpg',inLanguage:'en',isPartOf:{'@type':'WebSite',name:'Billionaire Kart',url:new URL('/',url).href} })}</script>`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Billionaire Kart">
<meta property="og:locale" content="en_US">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${url}poster.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:alt" content="${esc(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${url}poster.jpg">
<meta name="twitter:image:alt" content="${esc(alt)}">
<link rel="icon" href="${home}assets/icons/icon-48.png">
<link rel="preload" href="${home}assets/fonts/luckiestguy-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${home}assets/fonts/fredoka-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${home}styles/main.css">
<link rel="stylesheet" href="${home}styles/site.css">
<link rel="stylesheet" href="${home}quiz/quiz.css">
<script type="module" src="/src/site/visits.js"></script>
${result ? '<script defer src="../share.js"></script>' : ''}
</head><body>
<nav><a href="${home}" aria-label="Billionaire Kart home">${logo}</a><a href="${home}tracks/">Tracks</a><a class="play" href="${home}play">Play now</a></nav>
${result ? outcome(result) : quiz}
<footer class="links"><a href="${home}#racers">All drivers</a><a href="${home}support/">How to play</a><a href="${home}privacy/">Privacy</a></footer>
</body></html>
`;
}
const files = [null,...results].map(result => ({ result, folder: result ? new URL(result.id + '/', root) : root }));
const check = process.argv.includes('--check');
for (const { result, folder } of files) {
  const file = new URL('index.html',folder), content = page(result);
  if (check) {
    if (await readFile(file, 'utf8') !== content) throw Error(file.pathname + ' out of date. Run node tools/gen-quiz.mjs');
  } else {
    await mkdir(folder, { recursive:true });
    await writeFile(file, content);
  }
}
console.log('gen-quiz: ' + (check ? 'checked' : 'wrote') + ' the quiz and ' + results.length + ' licenses');
if (process.argv.includes('--posters')) {
  const { takeSlot } = await import('./slot.mjs');
  await takeSlot('quiz posters');
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width:1200, height:630 } });
    for (const { result, folder } of files) {
      await tab.goto(new URL('index.html',folder).href);
      await tab.evaluate(async () => {
        document.body.classList.add('poster');
        await Promise.all([...document.images].map(i => i.decode()));
        await document.fonts.ready;
        for (const selector of ['.license', '.verdict', '.poster .quiz h1', '.plate']) {
          const el = document.querySelector(selector);
          if (el && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) throw new Error(selector + ' overflow in ' + location.pathname);
        }
      });
      await tab.screenshot({ path:fileURLToPath(new URL('poster.jpg',folder)), quality:91 });
      console.log('Poster:',result?.id || 'quiz');
    }
  } finally { await browser.close(); }
}

// The same image appears in chat and in Save picture. Check the inputs as well
// as the file so a copy or portrait change cannot silently leave old art behind.
if (check || process.argv.includes('--posters')) {
  const stock = new URL('../docs/quiz-posters.json', root);
  const digest = async (...paths) => {
    const hash = createHash('sha256');
    for (const path of paths) hash.update(await readFile(new URL(path, root)));
    return hash.digest('hex').slice(0, 16);
  };
  const manifest = { layout: await digest('quiz.css', '../assets/fonts/fredoka-latin.woff2', '../assets/fonts/luckiestguy-latin.woff2') };
  for (const { result, folder } of files) {
    const assets = result ? ['../' + RACER_BY_ID[result.id].portrait, '../assets/site/kart-' + result.id + '.webp'] : [art[0] + '.svg'];
    manifest[result?.id || 'quiz'] = await digest(new URL('index.html', folder), ...assets, new URL('poster.jpg', folder));
  }
  const data = JSON.stringify(manifest, null, 2) + '\n';
  if (!check) await writeFile(stock, data);
  else if (data !== await readFile(stock, 'utf8')) throw Error('Refresh the quiz pictures with node tools/gen-quiz.mjs --posters');
}
