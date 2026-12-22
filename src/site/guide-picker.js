import { browserLanguages, languageOrder, linkLanguage, readChoice } from '../i18n/index.js';
import { filmPath, applyFilms } from './films.js';

// Let installation and playback start independently of the translations.
import('./public.js').catch(() => {});
const preview = linkLanguage();
const film = document.querySelector('video#film');
const tag = languageOrder(readChoice(), [], browserLanguages())[0];
const versions = document.documentElement.dataset.films;
const change = filmPath(tag, versions);
if (change && film) {
  applyFilms(change);
  // Poster visibility and Save Data still determine whether to load a video.
  film.dataset.localFilm = change('/assets/site/hero.mp4');
}

// The site build supplies the same destinations as both homepage menus.
const picker = document.querySelector('select#platform');
if (picker?.options.length > 1) {
  const current = [...picker.options].findIndex(option => option.defaultSelected);
  const reset = () => { picker.selectedIndex = current; };
  reset();
  window.addEventListener('pageshow', reset);
  picker.onchange = () => {
    const url = new URL(picker.value, location.href);
    if (preview && url.origin === location.origin) url.searchParams.set('lang', preview);
    location.assign(url.href);
  };
  picker.hidden = false;
}
