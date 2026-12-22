// The publisher lists only complete captures. Never infer an asset path from
// untrusted language input or put movie data inside a translation pack.
export function filmPath(lang, versions) {
  const folder = versions?.split(' ').find(v=>v.startsWith(lang+'-') && /^[0-9a-f]{16}$/.test(v.slice(lang.length+1)));
  if (!folder) return;
  const prefix = '/films/'+folder+'/';
  return path=>path.replace(/^(?:\.\.\/)+(?=assets\/site\/(?:hero|phone)\.)/, '/')
    .replace(/(?:^|\/)assets\/site\/((?:hero(?:-small|\.av1)?|items|phone|split|track-[a-z0-9-]+)\.(?:webp|mp4))$/, prefix+'$1')
    .replace(/\/tracks\/([a-z0-9-]+)\/flyby\.mp4$/, prefix+'flyby-$1.mp4');
}

export function applyFilms(replace) {
  if (!replace) return;
  for (const el of document.querySelectorAll('.film, img[src], video, meta[property="og:video"]')) {
    for (const attr of ['src','data-src','poster','data-film','data-av1','data-small','content']) {
      const original=el.getAttribute(attr);
      if (!original) continue;
      const url=replace(original);
      if (url===original) continue;
      if (attr==='src' || attr==='data-src') el.addEventListener('error',()=>{
        if (el.getAttribute(attr)===url) {
          el.setAttribute(attr,original);
          if (attr==='data-src') el.src=original;
        }
      },{once:true});
      el.setAttribute(attr,url);
    }
  }
}
