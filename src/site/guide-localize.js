import { locale, t } from '../i18n/index.js';
import { guideMessages, guideParts, guideText } from './guide-copy.js';
import { filmPath } from './films.js';
import { englishLine, systemLabels } from './system-labels.js';

// Only localize these providers' language selectors. The support article,
// device parameter, and anchor still identify the same instructions.
const apple = {
  es:'es-es', 'zh-Hans':'zh-cn', 'zh-Hant':'zh-tw', vi:'vi-vn', th:'th-th',
  ru:'ru-ru', fr:'fr-fr', 'pt-BR':'pt-br', de:'de-de', ja:'ja-jp', pl:'pl-pl',
  ko:'ko-kr', tr:'tr-tr', uk:'uk-ua', it:'it-it', id:'id-id', hi:'hi-in', ar:'ar-sa'
};
export function guideSupportURL(href, language) {
  if (language==='en' || !href.startsWith('https://support.')) return href;
  const url=new URL(href);
  if (url.origin==='https://support.google.com' && url.searchParams.get('hl')==='en')
    url.searchParams.set('hl',language);
  if (url.origin==='https://support.apple.com' && Object.hasOwn(apple,language)) {
    // Apple offers the Mac guide in Hindi, but the iPhone article in India
    // is currently English. Keep its working address in that case.
    if (url.pathname==='/en-us/102661' && language!=='hi')
      url.pathname='/'+apple[language]+'/102661';
    if (url.pathname.startsWith('/guide/mac-help/'))
      url.pathname='/'+apple[language]+url.pathname;
  }
  return url.href;
}

function supportLinks(root, language) {
  for (const link of root.querySelectorAll('a[href^="https://support."]')) {
    const localized=guideSupportURL(link.href, language);
    if (localized!==link.href) link.href=localized;
  }
}

// Each instruction stays in its original parent. Move the actual links,
// buttons and file labels, keeping their destination, state and handlers.
export function applyGuideMessage(entry, lookup) {
  const { key, node, attribute, nodes, tokens, leading, trailing } = entry;
  const output = guideText(key, lookup);
  const parent = nodes?.[0].parentElement;
  // The file manager and the Share menu are swapped independently of the
  // rest of their sentence. Keep one English path with the whole step.
  if (parent?.id === 'filesApp' && /^(Files|My Files|Files or My Files|File Manager)$/.test(key)) {
    const row = parent.closest('#fileRoute')?.querySelector('.guide-en');
    if (row) row.lastElementChild.textContent = key + ' → Downloads';
  }
  if (output === key) return;
  if (attribute) { node.setAttribute(attribute, output); return; }
  if (!nodes) return;
  let labels = systemLabels(key, output);
  if (!tokens.length) {
    if (parent.tagName === 'OPTION' && !parent.hasAttribute('value')) parent.value = parent.text;
    nodes[0].data = leading + output + trailing;
    if (parent.matches('#promptChoice option:not([value=manual]), #variant option')) {
      parent.dataset.systemLabel = key;
      parent.dataset.localLabel = output;
      // The platform's native picker only accepts text. Isolate the two
      // scripts without changing the stable option value.
      nodes[0].data = output + ' · \u2066' + key + '\u2069';
    }
    if (labels) nodes[0].after(englishLine(labels));
    return;
  }
  const parts = guideParts(output, tokens);
  if (!parts) return;
  const next = nodes.at(-1).nextSibling;
  const fragment = document.createDocumentFragment();
  if (leading) fragment.append(leading);
  for (const part of parts) {
    if (typeof part === 'string') fragment.append(part);
    else {
      if (part.label != null) {
        // Keep the original control identity even if the translation reorders it.
        const name = part.node.textContent;
        if ((name === 'Settings' || name === 'Downloads') && parent.closest('main')?.querySelector('#promptChoice'))
          part.node.dataset.androidLabel = name;
        part.node.textContent = part.label;
      }
      fragment.append(part.node);
    }
  }
  if (parent.id === 'shareStep' && labels) {
    parent.dataset.path = labels;
    const row = parent.parentElement.querySelector(':scope > .guide-en');
    if (row) row.lastElementChild.textContent = labels + ' → Add to Home Screen';
  } else if (labels) {
    const share = parent.querySelector(':scope > #shareStep')?.dataset.path;
    if (share) labels = share + ' → ' + labels;
    fragment.append(englishLine(labels));
  }
  if (trailing) fragment.append(trailing);
  for (const child of nodes) if (child.nodeType === 3) child.remove();
  parent.insertBefore(fragment, next);
}

// Samsung's My Files and Settings can use different names from stock
// Android. Reuse the labels in the two actual sets of instructions, even
// when the player changes phones after the first translation.
function androidLabels(main) {
  const device = main.querySelector('#device');
  const option = main.querySelector('#promptChoice option[value=settings]');
  if (!device || !option) return;
  const label = (area, name) => main.querySelector(area + ' [data-android-label="' + name + '"]')?.textContent;
  const stock = { Settings: label('[data-mode=settings]', 'Settings'), Downloads: label('#fileRoute', 'Downloads') };
  const galaxy = { Settings: label('#blockedStep', 'Settings'), Downloads: label('#blockedStep', 'Downloads') };
  const tile = main.querySelector('#myFiles .tile');
  if (tile && galaxy.Downloads) tile.textContent = galaxy.Downloads;
  return () => {
    const names = device.value === 'samsung' ? galaxy : stock;
    for (const control of main.querySelectorAll('[data-android-label]')) {
      if (control.closest('#blockedStep, #fireFiles')) continue;
      const name = names[control.dataset.androidLabel];
      if (name && control.textContent !== name) control.textContent = name;
    }
    if (names.Settings && option.dataset.localLabel !== names.Settings) {
      option.dataset.localLabel = names.Settings;
      option.textContent = names.Settings + ' · \u2066Settings\u2069';
    }
  };
}

// A closed native select truncates long bilingual labels. Let its selected
// value wrap in the same layout as a guide step, with the real select on
// top for touch, keyboard, assistive technology and the native menu.
function androidChoices(main) {
  const update = [];
  const labels = androidLabels(main);
  if (labels) { labels(); update.push(labels); }
  for (const select of main.querySelectorAll('#promptChoice, #variant')) {
    const wrapper = document.createElement('div'), caption = document.createElement('div');
    wrapper.className = 'guide-choice';
    caption.setAttribute('aria-hidden','true');
    caption.translate = false;
    select.replaceWith(wrapper);
    wrapper.append(caption,select);
    let previous;
    const sync = () => {
      const option = select.selectedOptions[0];
      if (option?.text === previous) return;
      previous = option?.text;
      const { systemLabel, localLabel } = option?.dataset || {};
      caption.replaceChildren(localLabel || option?.text || '');
      if (systemLabel) caption.append(englishLine(systemLabel));
    };
    select.addEventListener('change', sync);
    update.push(sync);
    sync();
  }
  return () => { for (const sync of update) sync(); };
}

// These two original illustrations are SVGs rather than screenshots. Preserve
// the source controls and highlights, keeping long text within their bounds.
async function exampleImage(img) {
  const response = await fetch(img.src);
  if (!response.ok) return;
  const svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml').documentElement;
  if (svg.localName !== 'svg') return;
  const ctx = document.createElement('canvas').getContext('2d');
  const buttons = [];
  for (const line of svg.querySelectorAll('title, text')) {
    line.textContent = t(line.textContent);
    if (line.localName !== 'text') continue;
    const style = attr => line.getAttribute(attr) || line.parentElement.getAttribute(attr);
    const middle = style('text-anchor') === 'middle';
    const link = line.hasAttribute('text-decoration');
    const width = 882;
    ctx.font = (style('font-weight') || '400') + ' ' + style('font-size') + 'px "Segoe UI", Arial, sans-serif';
    const measured = ctx.measureText(line.textContent).width;
    // The link is the only control on its line. Grow its outline first.
    if (link) line.nextElementSibling.setAttribute('width', Math.min(measured+38,920));
    if (middle) buttons.push({line,measured});
    else if (measured > width) {
      line.setAttribute('textLength', width);
      line.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
    if (locale === 'ar') {
      line.setAttribute('direction', 'rtl');
      if (!middle) line.setAttribute('text-anchor', 'end');
    }
  }
  // Widen the two action buttons into the unused space on the left. Keep
  // their original height and align the yellow frame with the first button.
  const boxes = svg.querySelectorAll('rect[y="704"]');
  let edge = 918;
  for (let i=buttons.length-1;i>=0;i--) {
    const {line,measured} = buttons[i], box = boxes[i];
    const width = Math.max(+box.getAttribute('width'), Math.min(412, Math.ceil(measured)+32));
    box.setAttribute('x',edge-width);
    box.setAttribute('width',width);
    line.setAttribute('x',edge-width/2);
    if (measured > width-24) {
      line.setAttribute('textLength',width-24);
      line.setAttribute('lengthAdjust','spacingAndGlyphs');
    }
    if (i===0 && buttons.length===2) {
      const frame=svg.querySelector('rect[y="693"]');
      const left=edge-width-11;
      frame.setAttribute('x',left);
      frame.setAttribute('width',width+22);
      // The small preview is clipped against the right edge of the window.
      img.closest('.win-shot').style.setProperty('--example-zoom', Math.min(183, 96000/(960-left+20))+'%');
    }
    edge -= width+27;
  }
  const original = img.src;
  img.addEventListener('error', () => { img.src = original; }, { once: true });
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}

// Project-owned instructions are photographed in the actual translated game.
// The guide displays a crop, but the same link opens the unmarked full image.
function guideImages() {
  const media = document.documentElement.dataset;
  const frames = media.tvFrames && JSON.parse(media.tvFrames)[locale];
  const installer = media.installers?.split(' ').includes(locale);
  if (!frames && !installer) return;
  return root => {
    if (installer) for (const img of root.querySelectorAll('.game-install img[src="game-install.jpg"]')) {
      if (img.dataset.retry) continue;
      img.dataset.retry = 'true';
      img.parentElement.style.aspectRatio = 'auto';
      img.addEventListener('error', () => { img.src = 'game-install.jpg'; }, { once:true });
      img.src = '/assets/site/support/ios-install.' + locale + '.jpg';
    }
    if (frames) for (const img of root.querySelectorAll('.tvCrop img[src^="tv-"]')) {
      const crop = img.parentElement, link = crop.closest('a');
      const key = Object.keys(frames).find(name => crop.classList.contains(name));
      if (!key || !link || img.dataset.retry) continue;
      const [width,x,y,w,h,top,right,bottom,left] = frames[key];
      const original = img.getAttribute('src');
      const percent = (v,d) => 100*v/d+'%';
      crop.classList.remove('loaded');
      crop.style.aspectRatio = w+'/'+h;
      crop.style.setProperty('--target', [percent(top,h),percent(right,w),percent(bottom,h),percent(left,w)].join(' '));
      Object.assign(img.style,{top:percent(-y,h),left:percent(-x,w),width:percent(width,w)});
      img.dataset.fallback = original;
      img.addEventListener('error', () => {
        img.dataset.retry = 'true';
        delete img.dataset.fallback;
        crop.removeAttribute('style');
        img.removeAttribute('style');
        link.href = img.src = original;
      }, { once:true });
      link.href = img.src = '/assets/site/support/tv-' + key + '.' + locale + '.jpg';
    }
  };
}

// Use the same grouped instructions and metadata when publishing a static
// preview and when opening a guide. Keep the canonical URL for all languages.
export function translateGuide(root, lookup, language) {
  if (language === 'en') return;
  supportLinks(root,language);
  // Interactive guides handle media in guide-picker.js. A crawler never
  // loads that module. Stamp the still from the same approved film manifest.
  const art=root.querySelector('#art[src]');
  const replace=filmPath(language,root.dataset.films);
  if (art && replace && !root.querySelector('#film')?.dataset.localFilm)
    art.setAttribute('src',replace(art.getAttribute('src')));
  if (root.dataset.previews?.split(' ').includes(language)) {
    for (const tag of root.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]'))
      tag.content = tag.content.replace(/\/(og(?:-[a-z]+)?)\.jpg$/, '/$1.' + language + '.jpg');
    for (const tag of root.querySelectorAll('meta[property="og:url"]'))
      if (tag.content.endsWith('/')) tag.content += language + '.html';
  }
  // The shared visitor translator handles the title, metadata and header,
  // plus the rest of the footer after grouping the author link.
  for (const node of root.querySelectorAll('main, .foot .by')) {
    guideMessages(node, entry => applyGuideMessage(entry, lookup));
    node.translate = false;
  }
}

export function watchGuide(main, preview) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./guide.css', import.meta.url);
  document.head.append(css);
  if (locale === 'en' && !preview) return;
  translateGuide(document.documentElement, t, locale);
  const updateChoices = locale !== 'en' && androidChoices(main);
  const images = guideImages();
  function prepare(root) {
    images?.(root);
    if (preview) for (const link of root.querySelectorAll('a[href]')) preview(link);
  }
  prepare(main);
  if (locale !== 'en') for (const img of main.querySelectorAll('.win-shot img[src$=".svg"]'))
    exampleImage(img).catch(() => {}); // Original art stays available offline.
  const observer = new MutationObserver(records => {
    const roots = new Set(records.map(e => e.target.nodeType === 3 ? e.target.parentElement : e.target));
    for (const root of roots) {
      if (!root?.isConnected || root.closest('code, pre, [data-filename], .guide-en')) continue;
      let parent = root.parentElement;
      while (parent && !roots.has(parent)) parent = parent.parentElement;
      if (!parent) {
        if (locale !== 'en') guideMessages(root, entry => applyGuideMessage(entry, t));
        supportLinks(root,locale);
        prepare(root);
      }
    }
    if (updateChoices) updateChoices();
    observer.takeRecords();
  });
  observer.observe(main, { childList: true, characterData: true, subtree: true,
    attributeFilter: ['aria-label', 'aria-description', 'title', 'alt', 'placeholder'] });
}
