// Make localized share previews, printable pages, and Save picture downloads
// from the final site. Run after the web build, never for native bundles.
import { readFile, writeFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { takeSlot } from '../slot.mjs';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';
import { poster } from '../course-posters.mjs';
import { TRACKS } from '../../src/content/tracks.js';
import { RACERS } from '../../src/content/racers.js';
import { languages } from '../../src/i18n/index.js';
import { textCopy } from '../../src/site/copy.js';

const root = resolve(process.argv[2] || '_site');
if (root === resolve(fileURLToPath(new URL('../../',import.meta.url))) || await stat(join(root,'.git')).catch(()=>false))
  throw Error('Pass the built website folder');
const tags = process.argv[3]?.split(',') || Object.keys(languages).slice(1);
if (!tags.every(tag=>Object.hasOwn(languages,tag) && tag!=='en')) throw Error('Unknown preview language');
const read = path=>readFile(join(root,path),'utf8');
const write = (path,content)=>writeFile(join(root,path),content);
const courses = new Map(TRACKS.map(track=>['tracks/'+track.id+'/',track]));
courses.set('tracks/',{id:'index',name:'Track Guides'});
const paths = ['', 'support/', 'tracks/kartbench/', ...courses.keys(), ...TRACKS.map(t=>'t/'+t.id+'/'),
  'quiz/', ...RACERS.map(r=>'quiz/'+r.id+'/')];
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
const variants = ' data-previews="'+tags.join(' ')+'" data-photos="'+photos.join(' ')+'" data-controls="'+controls.join(' ')+'"';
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
    const {translateTree} = await import('/src/i18n/dom.js');
    window.letter = async ({html,tag,path,course,photos,controls})=>{
      history.replaceState(null,'','/'+path);
      // HTML inserted through innerHTML keeps inline redirects and scripts inert.
      const root = document.documentElement;
      root.lang = tag;
      root.dir = tag==='ar' ? 'rtl' : 'ltr';
      root.dataset.previews = tag;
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
      const finish = prepareCopy();
      translateTree(root);
      finish();
      // Allow static readers to follow other translated pages without JS.
      for (const link of document.links) {
        if (!link.hasAttribute('href') || link.getAttribute('href').startsWith('#')) continue;
        const url = new URL(link.href);
        if (url.origin!==location.origin || !/^\/(?:tracks\/([\w-]+\/)?|quiz\/([\w-]+\/)?|support\/)?$/.test(url.pathname) || url.search) continue;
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
  for (const tag of tags) {
    if (await page.evaluate(tag=>window.i18n.loadLanguage(tag,{site:true}),tag)!==tag) throw Error('Missing pack '+tag);
    const pack = JSON.parse(await read('i18n/packs/'+tag+'.site.json'));
    const t = source=>pack[source] ?? source;
    for (const name of ['tracks/pit-wall','tracks/singularity-speedway/model-card'])
      await write(name+'.'+tag+'.txt',textCopy(await read(name+'.txt'),t));
    for (const [path,html] of files) {
      try {
        const result = await page.evaluate(opts=>window.letter(opts),{html,tag,path,photos:photos.includes(tag),controls:controls.includes(tag)});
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
    console.log(tag,files.size,'static pages, 31 posters, 2 souvenirs');
  }
  // Expose only finished targets. Leave the original source and the
  // owner-controlled privacy policy out of this pass.
  for (const [path,html] of files) {
    const links = tags.map(tag=>'<a href="'+tag+'.html" lang="'+tag+'" dir="auto">'+languages[tag]+'</a>').join(' · ');
    await write(path ? path+'index.html' : 'home.html',path.startsWith('t/') ? html :
      html.replace('</body>','<noscript><nav>'+links+'</nav></noscript>\n</body>'));
  }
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
