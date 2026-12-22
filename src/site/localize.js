// The browser and the publisher use the same copy, geometry, and metadata.
// Measure source artwork first, then finish after the DOM translation.
import { filmPath, applyFilms } from './films.js';
import { t, locale } from '../i18n/index.js';
import { englishLine, supportLabels } from './system-labels.js';
import { inlineSelector, inlineSource, inlineParts, schemaCopy, supportAnswers, homeLabel } from './copy.js';

export function prepareCopy() {
  let answers;
  const references = [];
  const drawingLabels = [];
  if (locale === 'en') return;
  const media = document.documentElement.dataset;
  const previews = media.previews?.split(' ').includes(locale);
  const art = path => previews ? path.replace(/(^|\/)(poster|og)\.jpg$/, '$1$2.' + locale + '.jpg') : path;
  // Only offer localized files when the publisher has actually produced them.
  if (previews || location.hostname === 'okgodoit.github.io') {
    for (const tag of document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]'))
      tag.content = art(tag.content);
    // Keep /t/id/ intact for installed apps, including versions from before
    // localization. Only the preview has a language, never the recipient.
    for (const tag of document.querySelectorAll('meta[property="og:url"]'))
      if (tag.content.endsWith('/')) tag.content += new URL(tag.content).pathname.startsWith('/t/') ? '?hl=' + locale : locale + '.html';
    for (const share of document.querySelectorAll('.track-share[data-url]'))
      share.dataset.url += new URL(share.dataset.url).pathname.startsWith('/t/') ? '?hl=' + locale : locale + '.html';
  }
  if (previews) {
    // Read the attribute, not .href. During publication the latter includes
    // a loopback origin which cannot be part of a downloadable URL.
    for (const file of document.querySelectorAll('a[href="poster.jpg"], img[src="poster.jpg"]')) {
      const attr = file.localName === 'img' ? 'src' : 'href';
      file.setAttribute(attr, art(file.getAttribute(attr)));
    }
    for (const file of document.querySelectorAll('a[href$="pit-wall.txt"],a[href$="model-card.txt"]'))
      file.setAttribute('href', file.getAttribute('href').replace(/\.txt$/, '.' + locale + '.txt'));
  }
  const films = filmPath(locale,media.films);
  applyFilms(films);
  if (media.photos?.split(' ').includes(locale)) {
    // Keep paths root-relative when the publisher serializes the page from
    // localhost. Guides, directory stamps and the postcard use the same photos.
    const photo = path => path.replace(/\/assets\/tracks\/og\/(?=[a-z0-9-]+\.jpg$)/, '/assets/tracks/og/' + locale + '/');
    const card = document.querySelector('.vacation');
    for (const img of document.querySelectorAll('img[src^="/assets/tracks/og/"]')) {
      const original = img.getAttribute('src'), localized = photo(original);
      if (original === localized) continue;
      const cover = card && original.endsWith('/international-waters.jpg');
      if (cover) {
        img.loading = 'eager'; // Also the hero. Detect a failed image before the tenth tile scrolls into view.
        card.style.setProperty('--vacation-scene', 'url("' + localized + '")');
      }
      img.addEventListener('error', () => {
        if (img.getAttribute('src') === localized) img.setAttribute('src', original);
        if (cover) card.style.removeProperty('--vacation-scene');
      }, { once:true });
      img.setAttribute('src', localized);
    }
    for (const tag of document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]'))
      tag.content = photo(tag.content);
  }
  if (media.controls?.split(' ').includes(locale)) {
    for (const img of document.querySelectorAll('.sheet details > img[src$=".jpg"]'))
      img.src = '/assets/site/support/' + img.getAttribute('src').replace(/\.jpg$/, '.' + locale + '.jpg');
  }
  // The English line break and red full stop otherwise split the name
  // into two translation keys. Let the localized name wrap in its own order.
  const summit = document.querySelector('.forum-opener h1');
  if (summit) {
    const name = t('Davos Circuit'), city = t('Davos');
    // Give unspaced names a break between words without inserting a space.
    const parts = !name.includes(' ') && name.startsWith(city)
      ? [city, document.createElement('wbr'), name.slice(city.length)] : [name];
    summit.translate = false;
    summit.replaceChildren(...parts, summit.querySelector('span'));
  }
  // Charts, maps and the Martian floor plan have fixed SVG coordinates.
  // Retain their English label bounds without shrinking short translations.
  for (const label of document.querySelectorAll('main svg text, main svg tspan')) {
    if (label.childElementCount || label.closest('.repair') || !/[a-z]/i.test(label.textContent)) continue;
    const width = label.getComputedTextLength();
    if (width) drawingLabels.push({ label, width });
  }
  if (document.querySelector('main.sheet > details')) answers = supportAnswers(document.querySelector('main.sheet'));
  if (document.body.classList.contains('home')) {
    for (const node of document.querySelectorAll('.track [aria-label], .track [title], .track [alt], .racer, .racer [alt]')) {
      for (const attr of ['aria-label', 'title', 'alt']) {
        const original = node.getAttribute(attr);
        if (original) node.setAttribute(attr, homeLabel(original, t));
      }
    }
    // English hides the word “Track” on narrow cards. Give translators a
    // single short label so they can choose their own noun and word order.
    const guide = t('Track guide');
    if (guide !== 'Track guide') for (const link of document.querySelectorAll('.guide-link')) link.textContent = guide;
  }
  const og = document.querySelector('meta[property="og:locale"]');
  if (og) {
    const active = new Intl.Locale(locale).maximize();
    og.content = active.language + '_' + active.region;
  }
  for (const paragraph of document.querySelectorAll(inlineSelector)) {
    const source = inlineSource(paragraph);
    if (!source) continue;
    paragraph.translate = false;
    const translated = t(source);
    if (translated === source) continue;
    const parts = inlineParts(translated, paragraph.children);
    const labels = answers && parts && supportLabels(source);
    if (labels) references.push([paragraph,labels]);
    if (parts) paragraph.replaceChildren(...parts.map(part => {
      if (typeof part === 'string') return part;
      if (part.label != null) part.el.textContent = part.label;
      return part.el;
    }));
  }
  return () => {
    finishCopy(drawingLabels, answers, path => films ? films(art(path)) : art(path));
    for (const [paragraph,labels] of references) paragraph.append(englishLine(labels));
  };
}

function finishCopy(drawingLabels, answers, mediaURL) {
  // Both lines of the directory greeting share the left half of the
  // postcard. A long first line needn't shrink a one-word punchline too.
  const greeting = document.querySelector('.vacation h1');
  if (greeting) {
    const fit = () => {
      if (!greeting.isConnected) return;
      for (const line of [greeting.querySelector('b'), greeting]) {
        line.style.removeProperty('--line-limit');
        const size = parseFloat(getComputedStyle(line).fontSize);
        if (line.offsetWidth) line.style.setProperty('--line-limit', 46 * size / line.offsetWidth + 'cqw');
      }
    };
    fit();
    document.fonts.ready.then(fit);
  }
  for (const { label, width } of drawingLabels) {
    if (locale === 'ar') {
      const anchor = getComputedStyle(label).textAnchor;
      if (anchor !== 'middle') label.setAttribute('text-anchor', anchor === 'end' ? 'start' : 'end');
    }
    if (label.getComputedTextLength() > width) {
      label.setAttribute('lengthAdjust', 'spacingAndGlyphs');
      label.setAttribute('textLength', width);
    }
  }
  // The broken neon O falls out of a different word in each translation.
  // Share the 385 units of lettering proportionally and move the socket,
  // bulb and its local animation together, leaving a 32-unit gap.
  const sign = document.querySelector('.repair svg');
  const [left, right] = sign?.querySelectorAll('text') || [];
  if (left && right) {
    // Even in Arabic the missing letter belongs to a Latin word (L + O + VE).
    // Keep the two fragments in word order. The Arabic phrase shapes inside the first.
    left.removeAttribute('textLength');
    const a = left.getComputedTextLength(), b = right.getComputedTextLength();
    if (a + b) {
      const cut = Math.max(36, Math.min(358, 385 * a / (a + b)));
      for (const [part, x, width] of [[left, 19, cut], [right, 51 + cut, 385 - cut]]) {
        part.setAttribute('x', x + width / 2);
        part.setAttribute('text-anchor', 'middle');
        part.setAttribute('lengthAdjust', 'spacingAndGlyphs');
        part.setAttribute('textLength', width);
      }
      const bulb = document.createElementNS(sign.namespaceURI, 'g');
      bulb.setAttribute('transform', 'translate(' + (cut - 337) + ')');
      bulb.append(...sign.querySelectorAll('path, ellipse'));
      sign.append(bulb);
    }
  }
  const metadata = source => answers?.get(source)?.() ?? t(source);
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      script.textContent = JSON.stringify(schemaCopy(JSON.parse(script.textContent), metadata, locale, mediaURL)).replaceAll('<', '\\u003c');
    } catch { /* Invalid structured data mustn't prevent the page opening. */ }
  }
}
