import { locale, t } from '../i18n/index.js';
import { guideMessages, guideParts, guideText } from './guide-copy.js';

// Each instruction stays in its original parent. Move the actual links,
// buttons and file labels, keeping their destination, state and handlers.
export function applyGuideMessage(entry, lookup) {
  const { key, node, attribute, nodes, tokens, leading, trailing } = entry;
  const output = guideText(key, lookup);
  if (output === key) return;
  if (attribute) { node.setAttribute(attribute, output); return; }
  if (!nodes) return;
  const parent = nodes[0].parentNode;
  if (!tokens.length) {
    if (parent.tagName === 'OPTION' && !parent.hasAttribute('value')) parent.value = parent.text;
    nodes[0].data = leading + output + trailing;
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
      if (part.label != null) part.node.textContent = part.label;
      fragment.append(part.node);
    }
  }
  if (trailing) fragment.append(trailing);
  for (const child of nodes) if (child.nodeType === 3) child.remove();
  parent.insertBefore(fragment, next);
}

// These two original illustrations are SVGs rather than screenshots. Preserve
// the source controls and highlights, keeping long text within their bounds.
async function exampleImage(img) {
  const response = await fetch(img.src);
  if (!response.ok) return;
  const svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml').documentElement;
  if (svg.localName !== 'svg') return;
  const ctx = document.createElement('canvas').getContext('2d');
  for (const line of svg.querySelectorAll('title, text')) {
    line.textContent = t(line.textContent);
    if (line.localName !== 'text') continue;
    const style = attr => line.getAttribute(attr) || line.parentElement.getAttribute(attr);
    const middle = style('text-anchor') === 'middle';
    const width = middle ? 184 : style('font-size') === '50' ? 882 : 146;
    ctx.font = (style('font-weight') || '400') + ' ' + style('font-size') + 'px "Segoe UI", Arial, sans-serif';
    if (ctx.measureText(line.textContent).width > width) {
      line.setAttribute('textLength', width);
      line.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
    if (locale === 'ar') {
      line.setAttribute('direction', 'rtl');
      if (!middle) line.setAttribute('text-anchor', 'end');
    }
  }
  const original = img.src;
  img.addEventListener('error', () => { img.src = original; }, { once: true });
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}

export function watchGuide(main, preview) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./guide.css', import.meta.url);
  document.head.append(css);
  if (locale === 'en' && !preview) return;
  // The shared visitor translator owns the title, metadata, header and footer.
  // This region also needs grouped steps each time a platform rebuilds a list.
  if (locale !== 'en') main.translate = false;
  function translate(root) {
    if (locale !== 'en') guideMessages(root, entry => applyGuideMessage(entry, t));
    if (preview) for (const link of root.querySelectorAll('a[href]')) preview(link);
  }
  translate(main);
  if (locale !== 'en') for (const img of main.querySelectorAll('.win-shot img[src$=".svg"]'))
    exampleImage(img).catch(() => {}); // Original art stays available offline.
  const observer = new MutationObserver(records => {
    const roots = new Set(records.map(e => e.target.nodeType === 3 ? e.target.parentElement : e.target));
    for (const root of roots) {
      if (!root?.isConnected || root.closest('code, pre, [data-filename]')) continue;
      let parent = root.parentElement;
      while (parent && !roots.has(parent)) parent = parent.parentElement;
      if (!parent) translate(root);
    }
    observer.takeRecords();
  });
  observer.observe(main, { childList: true, characterData: true, subtree: true,
    attributeFilter: ['aria-label', 'aria-description', 'title', 'alt', 'placeholder'] });
}
