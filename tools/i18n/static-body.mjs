import { parse } from 'parse5';

// The publisher typesets HTML with scripting enabled, where <noscript>
// normally contains only raw text. Expose body fallbacks to the existing
// text and link translators. Keep head redirects and live pages intact.
export function staticBody(html) {
  if (!/<noscript\b/i.test(html)) return html;
  const doc = parse(html, { scriptingEnabled:false, sourceCodeLocationInfo:true });
  const root = doc.childNodes.find(n => n.tagName === 'html');
  function unwrap(parent) {
    // Work backwards to preserve the offsets of earlier elements.
    for (const child of parent.childNodes.toReversed()) {
      if (child.tagName === 'noscript') {
        const { startTag, endTag } = child.sourceCodeLocation;
        html = html.slice(0,startTag.startOffset) + html.slice(startTag.endOffset,endTag.startOffset) + html.slice(endTag.endOffset);
      } else if (child.childNodes) unwrap(child);
    }
  }
  unwrap(root.childNodes.find(n => n.tagName === 'body'));
  return html;
}
