// Make localized share previews, printable pages, and Save picture downloads
// from the final site. Run after the web build, never for native bundles.
import { readFile, writeFile, stat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { takeSlot } from '../slot.mjs';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';
import { staticBody } from './static-body.mjs';
import { sharePages } from './share-pages.mjs';
import { poster } from '../course-posters.mjs';
import { availableGuides } from '../home-downloads.mjs';
import { TRACKS } from '../../src/content/tracks.js';
import { RACERS } from '../../src/content/racers.js';
import { languages } from '../../src/i18n/index.js';
import { filmVersions } from './films.mjs';
import { textCopy } from '../../src/site/copy.js';

// Use the same composition as site-media.mjs og. This card has a separate
// document so its canvas and styles cannot leak into a static page.
const cover = `<!doctype html><link rel="stylesheet" href="/styles/main.css"><link rel="stylesheet" href="/styles/site.css"><style>
    body { width: 1200px; height: 630px; text-align: center; background:
      linear-gradient(transparent 68%, #0b1026 82%), var(--bridge-signs,none) center top / 100% auto no-repeat,
      #0b1026 url(/assets/bridge-wide.webp) center top / 100% auto no-repeat; }
    .logo { --ls: 14px; margin-top: 22px; }
    .band { position: absolute; inset: auto 36px 45px; white-space: nowrap; font: 48px/1.25 var(--display); color: #fff; text-shadow: 0 4px 3px #101433; }
    .band b { font-weight: inherit; color: #ffd23c; }
    :is(:lang(ar),:lang(hi),:lang(th),:lang(ru),:lang(uk),:lang(zh),:lang(ja),:lang(ko)) .band { font-weight: 900; }
  </style><div class="logo" dir="ltr"><span class="logo-top">BILLIONAIRE</span><span class="logo-main"><span>K</span><span>A</span><span>R</span><span>T</span></span></div>
  <div class="band"></div>`;

async function typesetCover(tag) {
  const {loadLanguage,t,prepareLettering}=await import('/src/i18n/index.js');
  const {bridgeSigns}=await import('/src/i18n/bridge.js');
  if (await loadLanguage(tag,{site:true})!==tag) throw Error('Missing cover copy '+tag);
  const root=document.documentElement, band=document.querySelector('.band');
  band.style.fontSize='';
  root.lang=tag;
  root.dir=tag==='ar'?'rtl':'ltr';
  const text=t('Eight egos. One trophy.');
  const split=text.search(tag==='th'?/\s/:/[.।。，,]/);
  if (split<0) throw Error('Review tagline emphasis for '+tag);
  const gold=document.createElement('b');
  gold.textContent=text.slice(split+1);
  band.replaceChildren(text.slice(0,split+1),gold);
  await prepareLettering();
  await document.fonts.ready;
  for (let size=48;band.scrollWidth>band.clientWidth && size>30;) band.style.fontSize=--size+'px';
  if (band.scrollWidth>band.clientWidth) throw Error('Cover too wide for '+tag);
  root.style.removeProperty('--bridge-signs');
  bridgeSigns();
  await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
}

// The same bridge, local road signs, and platform colors as the English
// download cards. Use the existing guide heading, preserving word order
// and inflections even when the product name comes first.
async function typesetPlatform({id,name,color}) {
  const {t,locale}=await import('/src/i18n/index.js');
  const source='Race on '+name.replace(' and ',' & ');
  const text=t(source);
  const emphasis={
    android:/Androidzie|Android|安卓/, mac:/Macu?/, windows:/Windows(?:ie)?/,
    ios:/iPhon.*iPad(?:zie)?/, linux:/Linuksie|Linux/, steam:/Steam Decku?/,
    tv:/TV|[Tt]elewizorze|телевизоре|телевізорі|télé|tele|Fernseher|التلفاز|ทีวี|टीवी|テレビ|电视|電視/
  };
  const match=text.match(emphasis[id] || /$^/);
  if (text===source || !match) throw Error('Review '+locale+' '+id+' card: '+text);
  const band=document.querySelector('.band'), label=document.createElement('b');
  label.textContent=match[0];
  if (color) label.style.color=color;
  band.replaceChildren(text.slice(0,match.index),label,text.slice(match.index+match[0].length));
  band.style.fontSize='62px';
  await document.fonts.ready;
  for (let size=62;band.scrollWidth>band.clientWidth && size>32;) band.style.fontSize=--size+'px';
  if (band.scrollWidth>band.clientWidth) throw Error('Guide cover too wide for '+locale+' '+id);
}

const root = resolve(process.argv[2] || '_site');
if (root === resolve(fileURLToPath(new URL('../../',import.meta.url))) || await stat(join(root,'.git')).catch(()=>false))
  throw Error('Pass the built website folder');
const tags = process.argv[3]?.split(',') || Object.keys(languages).slice(1);
if (!tags.every(tag=>Object.hasOwn(languages,tag) && tag!=='en')) throw Error('Unknown preview language');
const read = path=>readFile(join(root,path),'utf8');
const write = (path,content)=>writeFile(join(root,path),content);
const courses = new Map(TRACKS.map(track=>['tracks/'+track.id+'/',track]));
courses.set('tracks/',{id:'index',name:'Track Guides'});
const platforms=availableGuides(root);
const paths = ['', 'support/', 'tracks/kartbench/', ...courses.keys(), ...TRACKS.map(t=>'t/'+t.id+'/'),
  'quiz/', ...RACERS.map(r=>'quiz/'+r.id+'/'), ...platforms.map(g=>'download/'+g.id+'/')];
// Use English artwork in a developer build until all of a language's pictures
// are available. A missing optional picture must never leave a broken link.
const photos = [], controls = [];
async function allFiles(names) {
  return (await Promise.all(names.map(name=>stat(join(root,name)).then(st=>st.size>0,()=>false)))).every(Boolean);
}
for (const tag of tags) {
  if (await allFiles(TRACKS.map(track=>'assets/tracks/og/'+tag+'/'+track.id+'.jpg'))) photos.push(tag);
  if (await allFiles(['players','touch','menu','controller'].map(name=>'assets/site/support/'+name+'.'+tag+'.jpg'))) controls.push(tag);
}
const films = await filmVersions(tags);
const variants = (films ? ' data-films="'+films+'"' : '') + ' data-previews="'+tags.join(' ')+'" data-photos="'+photos.join(' ')+'" data-controls="'+controls.join(' ')+'"';
const files = new Map();
for (const path of paths) {
  const file = path ? path+'index.html' : 'home.html';
  const source = await read(file);
  if (!source.includes('<html lang="en">')) throw Error(file+' needs fresh build output');
  files.set(path,source.replace('<html lang="en">','<html lang="en"'+variants+'>'));
}
const css = await readFile(new URL('../course-posters.css',import.meta.url),'utf8');
await takeSlot('website language previews');
const {server,origin} = await serve(root);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport:{width:1200,height:630}, reducedMotion:'reduce',serviceWorkers:'block'});
  // Execute no page scripts or trackers while typesetting the public copy.
  await page.route('**/*', route=>{
    const url = new URL(route.request().url());
    if (url.origin!==origin || route.request().resourceType()==='media') return route.abort();
    if (url.pathname==='/blank') return route.fulfill({contentType:'text/html',body:'<!doctype html><title></title>'});
    return route.continue();
  });
  await page.goto(origin+'/blank');
  await page.evaluate(async()=>{
    window.i18n = await import('/src/i18n/index.js');
    const {prepareCopy} = await import('/src/site/localize.js');
    const {translateGuide} = await import('/src/site/guide-localize.js');
    const {translateTree} = await import('/src/i18n/dom.js');
    window.letter = async ({html,tag,path,course,photos,controls,films})=>{
      history.replaceState(null,'','/'+path);
      // HTML inserted through innerHTML keeps inline redirects and scripts inert.
      const root = document.documentElement;
      root.lang = tag;
      root.dir = tag==='ar' ? 'rtl' : 'ltr';
      root.dataset.previews = tag;
      root.dataset.films = films || '';
      root.dataset.photos = photos ? tag : '';
      root.dataset.controls = controls ? tag : '';
      root.innerHTML = html.slice(html.indexOf('>',html.indexOf('<html'))+1);
      const styles = [...document.querySelectorAll('link[rel=stylesheet]')];
      await Promise.all(styles.map(style=>style.sheet || new Promise((ok,fail)=>{
        style.onload=ok;
        style.onerror=()=>fail(new Error(style.href));
      })));
      await document.fonts.ready;
      if (course) return;
      root.querySelector('link[rel=manifest]')?.setAttribute('href', '/manifest.' + tag + '.webmanifest');
      const guide = path.startsWith('download/');
      let finish;
      if (guide) translateGuide(root,window.i18n.t,tag);
      else finish = prepareCopy();
      translateTree(root);
      finish?.();
      if (guide) {
        const id=path.split('/')[1];
        for (const key of ['meta[property="og:image"]','meta[name="twitter:image"]']) {
          const image=root.querySelector(key)?.content;
          if (!image?.endsWith('/og-'+id+'.'+tag+'.jpg')) throw Error('Incorrect social artwork '+image);
        }
        if (!root.querySelector('meta[property="og:url"]')?.content.endsWith('/'+tag+'.html')) throw Error('Missing guide share URL');
      }
      // Allow static readers to follow other translated pages without JS.
      for (const link of document.links) {
        if (!link.hasAttribute('href') || link.getAttribute('href').startsWith('#')) continue;
        const url = new URL(link.href);
        if (url.origin!==location.origin || !/^\/(?:tracks\/([\w-]+\/)?|quiz\/([\w-]+\/)?|support\/|download\/[\w-]+\/)?$/.test(url.pathname) || url.search) continue;
        link.setAttribute('href',url.pathname+tag+'.html'+url.hash);
      }
      if (!path.startsWith('t/')) {
        for (const el of document.querySelectorAll('script:not([type="application/ld+json"])')) el.remove();
        // A preview belongs to the sender. Opening it must still use the
        // recipient's own language, including any override they already set.
        return '<!doctype html>\n'+root.outerHTML.replace('<head>', '<head><script>location.replace("./"+location.search+location.hash)</script>');
      }
      return '<!doctype html>\n'+root.outerHTML;
    };
  });
  const card = await browser.newPage({viewport:{width:1200,height:630},deviceScaleFactor:1,serviceWorkers:'block'});
  await card.route(origin+'/social-cover',r=>r.fulfill({contentType:'text/html',body:cover}));
  await card.goto(origin+'/social-cover');
  for (const tag of tags) {
    await card.evaluate(typesetCover,tag);
    await card.screenshot({path:join(root,'assets/site/og.'+tag+'.jpg'),quality:92});
    for (const platform of platforms) {
      await card.evaluate(typesetPlatform,platform);
      await card.screenshot({path:join(root,'assets/site/og-'+platform.id+'.'+tag+'.jpg'),quality:90});
    }
    if (await page.evaluate(tag=>window.i18n.loadLanguage(tag,{site:true}),tag)!==tag) throw Error('Missing pack '+tag);
    const pack = JSON.parse(await read('i18n/packs/'+tag+'.site.json'));
    const t = source=>pack[source] ?? source;
    for (const name of ['tracks/pit-wall','tracks/singularity-speedway/model-card'])
      await write(name+'.'+tag+'.txt',textCopy(await read(name+'.txt'),t));
    for (const [path,html] of files) {
      try {
        const result = await page.evaluate(opts=>window.letter(opts),{html:staticBody(html),tag,path,films,photos:photos.includes(tag),controls:controls.includes(tag)});
        if (result.includes(origin)) throw Error('Static page includes a local publisher URL');
        await write(path+tag+'.html',result);
        const track = courses.get(path);
        if (!track && !path.startsWith('quiz/')) continue;
        if (track) {
          const art = poster(track,t,origin+'/',tag,photos.includes(tag)).replace('<link rel="stylesheet" href="tools/course-posters.css">','<style>'+css+'</style>');
          await page.evaluate(opts=>window.letter(opts),{html:art,tag,path,course:true});
        }
        await page.evaluate(fitPoster,!!track);
        await page.screenshot({path:join(root,path,'poster.'+tag+'.jpg'),quality:90});
      } catch(error) { throw Error(tag+' /'+path+': '+error.message,{cause:error}); }
    }
    console.log(tag,files.size,'static pages, 31 posters, home card,',platforms.length,'platform cards, 2 souvenirs');
  }
  // Stamp the live guides separately from the translated social previews.
  for (const name of await readdir(join(root,'download'))) {
    const file='download/'+name+'/index.html';
    if (!await allFiles([file])) continue;
    let attributes=' data-previews="'+tags.join(' ')+'"';
    if (films) attributes+=' data-films="'+films+'"';
    if (name==='tv') {
      // These are full screenshots. Their localized control positions vary
      // with the length of the labels and are measured when capturing them.
      const frames={}, keys=['options','connected','pair','invite'];
      for (const tag of tags) {
        const meta='assets/site/support/tv.'+tag+'.json';
        if (!await allFiles([meta,...keys.map(k=>'assets/site/support/tv-'+k+'.'+tag+'.jpg')])) continue;
        const crops=JSON.parse(await read(meta));
        frames[tag]=Object.fromEntries(keys.map(k=>{
          const box=crops[k];
          if (!Array.isArray(box) || box.length!==9 || !box.every(Number.isInteger)) throw Error('Invalid crop '+meta+' '+k);
          return [k,box];
        }));
      }
      if (Object.keys(frames).length) attributes+=" data-tv-frames='"+JSON.stringify(frames)+"'";
    }
    if (name==='ios') {
      const installs=[];
      for (const tag of tags) if (await allFiles(['assets/site/support/ios-install.'+tag+'.jpg'])) installs.push(tag);
      if (installs.length) attributes+=' data-installers="'+installs.join(' ')+'"';
    }
    const source=await read(file);
    if (!source.includes('<html lang="en">')) throw Error('Check media stamp in '+file);
    await write(file,source.replace('<html lang="en">','<html lang="en"'+attributes+'>'));
  }
  // Expose only finished targets. Leave the original source and the
  // owner-controlled privacy policy out of this pass.
  for (const [path,html] of files) {
    if (path.startsWith('download/')) continue;
    const links = tags.map(tag=>'<a href="'+tag+'.html" lang="'+tag+'" dir="auto">'+languages[tag]+'</a>').join(' · ');
    await write(path ? path+'index.html' : 'home.html',path.startsWith('t/') ? html :
      html.replace('</body>','<noscript><nav>'+links+'</nav></noscript>\n</body>'));
  }
  await sharePages(root, paths, tags);
} finally { await browser.close(); server.close(); }

async function fitPoster(course) {
  if (!course) document.body.classList.add('poster');
  await Promise.all([...document.images].filter(i=>i.getClientRects().length).map(i=>i.decode()));
  await document.fonts.ready;
  const find = selector=>document.querySelector(selector);
  function fit(selector, maxWidth, maxHeight, min=20) {
    const el=find(selector);
    if (!el) return;
    for (let px=parseFloat(getComputedStyle(el).fontSize); el.scrollHeight>maxHeight || el.scrollWidth>maxWidth; ) {
      if (--px<min) throw Error(selector+' does not fit: '+el.textContent);
      el.style.fontSize=px+'px';
    }
  }
  if (course) {
    find('main').style.direction='ltr';
    find('h1').dir=document.documentElement.dir;
    find('.ribbon').dir=document.documentElement.dir;
    find('.logo').style.direction='ltr';
    fit('h1',596,308,32);
    fit('.ribbon',595,80);
    fit('.sticker',425,112);
  } else if (find('.license')) {
    const card=find('.license');
    if (document.documentElement.lang==='vi') find('.license header > span + span').style.fontSize='46px';
    fit('.license header > span + span',740,70);
    fit('.verdict h1',717,100);
    fit('.verdict p',717,170);
    fit('.plate',368,105);
    fit('.seal',400,84,16);
    if (card.scrollHeight>card.clientHeight+1 || card.scrollWidth>card.clientWidth+1) throw Error('License overflow');
  } else {
    fit('.quiz h1',578,327,36);
    fit('.quiz > p',578,183);
  }
}
