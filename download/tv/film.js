const by = id => document.getElementById(id);
// The poster stays underneath the film, including when playback fails.
const film=by('film'), motion=by('motion'), art=by('art');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let wanted=!reduced.matches && !navigator.connection?.saveData;
let visible=false, failed=false, attempt=0, frame=0;
function syncButton(){
  const running=wanted && !film.paused;
  motion.classList.toggle('held',!running);
  motion.setAttribute('aria-label',running?'Pause the film':'Play the film');
  motion.hidden=failed || (wanted && !film.classList.contains('playing'));
}
function still(){
  if(frame) film.cancelVideoFrameCallback(frame);
  frame=0;
  film.classList.remove('playing');
  syncButton();
}
function show(){
  frame=0;
  if(wanted && visible && !document.hidden && !failed && !film.paused && film.readyState>=2){
    film.classList.add('playing');
    syncButton();
  }
}
function apply(){
  const id=++attempt;
  if(!wanted || !visible || document.hidden || failed){
    film.pause();still();return;
  }
  if(!film.hasAttribute('src'))film.src=film.dataset.localFilm||'../../assets/site/hero.mp4';
  film.play().catch(e=>{
    if(id!==attempt || failed)return;
    if(e.name==='NotSupportedError')failed=true;
    wanted=false;still();
  });
}
film.addEventListener('playing',()=>{
  if(film.requestVideoFrameCallback){
    if(frame)film.cancelVideoFrameCallback(frame);
    frame=film.requestVideoFrameCallback(show);
  }else show();
});
film.addEventListener('error',()=>{failed=true;film.classList.add('failed');still()});
film.addEventListener('waiting',still);
film.addEventListener('pause',()=>{if(film.paused)still()});
film.addEventListener('transitionend',e=>{if(e.propertyName==='opacity' && film.classList.contains('playing'))film.classList.remove('opening')});
motion.addEventListener('click',()=>{
  film.classList.remove('opening');
  wanted=!wanted || film.paused;
  apply();
});
reduced.addEventListener('change',()=>{wanted=!reduced.matches && !navigator.connection?.saveData;apply()});
document.addEventListener('visibilitychange',apply);
window.addEventListener('pageshow',apply);
syncButton();
art.decode().catch(()=>{}).then(()=>{
  new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    apply();
  }).observe(art.parentElement);
});
