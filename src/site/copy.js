// Shared with tools/i18n/public.mjs. A paragraph with an inline control name
// or link is one message. Words can move around it in the translated sentence.
// Use the original elements so the translator can never edit a link's target.
export const inlineSelector = 'p,li,h1,h2,h3,h4,span.seal,span.wordmark,div.mailhead,b';

export function inlineSource(node) {
  const children = [...node.childNodes], elements = children.filter(n => n.tagName);
  if (!elements.length || !children.some(n => n.nodeName === '#text' && /\p{L}/u.test(n.textContent ?? n.value))) return;
  let message = '', index = 0;
  for (const child of children) {
    if (child.nodeName === '#text') { message += child.textContent ?? child.value; continue; }
    const tag = child.tagName?.toLowerCase();
    if (tag === 'br' || (tag === 'svg' && node.tagName.toLowerCase() === 'li')) {
      message += '{' + tag + (++index) + '}';
      continue;
    }
    // Ignore structural children, interactive containers and nested markup.
    const styledWord = tag === 'span' && node.tagName.toLowerCase() === 'span' &&
      (node.classList?.contains('wordmark') || node.attrs?.some(a => a.name === 'class' && a.value === 'wordmark'));
    if ((!styledWord && !['a', 'b', 'em', 'strong', 's', 'i'].includes(tag)) ||
        child.childNodes.length !== 1 || child.childNodes[0].nodeName !== '#text') return;
    const label = child.childNodes[0].textContent ?? child.childNodes[0].value;
    message += '{' + tag + (++index) + '}' + label + '{end' + index + '}';
  }
  return message.trim().replace(/\s+/g, ' ');
}

// Parse before changing the page. Omitted, duplicated, nested, or mismatched
// placeholders leave the English sentence and all its original links intact.
export function inlineParts(message, elements) {
  const used = new Set(), parts = [];
  let at = 0;
  const token = /\{([a-z]+)(\d+)\}/g;
  for (let match; (match = token.exec(message));) {
    if (match.index > at) parts.push(message.slice(at, match.index));
    const [, tag, id] = match, el = elements[Number(id) - 1];
    if (!el || el.tagName.toLowerCase() !== tag || used.has(el)) return;
    used.add(el);
    at = token.lastIndex;
    if (tag === 'br' || tag === 'svg') parts.push({ el });
    else {
      const end = token.exec(message);
      if (!end || end[0] !== '{end' + id + '}' || end.index === at) return;
      parts.push({ el, label: message.slice(at, end.index) });
      at = token.lastIndex;
    }
  }
  if (used.size !== elements.length) return;
  if (at < message.length) parts.push(message.slice(at));
  return parts;
}

const words = new Set(['name', 'description', 'text', 'genre', 'applicationSubCategory', 'gamePlatform', 'operatingSystem', 'browserRequirements']);

// Support's JSON-LD repeats the visible answers, including every item card.
// Match only verbatim duplicates before translation. Read the same nodes after
// localization so links, control names, and future edits stay in sync.
export function supportAnswers(root) {
  const answers = new Map();
  const text = node => node.textContent ?? node.value ?? Array.from(node.childNodes ?? [], text).join('');
  function remember(nodes) {
    const answer = () => nodes.map(text).join(' ').trim().replace(/\s+/g, ' ');
    if (nodes.length) answers.set(answer(), answer);
  }
  function visit(node) {
    if (node.tagName?.toLowerCase() === 'main') {
      const children = Array.from(node.childNodes).filter(n => n.tagName);
      for (const [i, el] of children.entries()) {
        if (el.tagName.toLowerCase() === 'details') {
          remember(Array.from(el.childNodes).filter(n => n.tagName && n.tagName.toLowerCase() !== 'summary'));
        } else if (el.tagName.toLowerCase() === 'h3') {
          const paragraphs = [];
          for (let j = i + 1; children[j]?.tagName.toLowerCase() === 'p'; j++) paragraphs.push(children[j]);
          remember(paragraphs);
        }
      }
    } else for (const child of node.childNodes ?? []) visit(child);
  }
  visit(root);
  return answers;
}

// Image and screenshot lists use the same assets as a standalone image.
// Keep page URLs, types, dates, and identifiers unchanged.
export function schemaCopy(value, lookup, locale, mediaURL, key) {
  if (Array.isArray(value)) return value.map(v => schemaCopy(v, lookup, locale, mediaURL, key));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, schemaCopy(v, lookup, locale, mediaURL, k)]));
  }
  if (key === 'inLanguage') return locale;
  if (mediaURL && typeof value === 'string' && /^(contentUrl|thumbnailUrl|image|screenshot)$/.test(key)) return mediaURL(value);
  return words.has(key) && typeof value === 'string' ? lookup(value) : value;
}

// Translate the two plain-text souvenirs without changing their maps, note
// numbers, score column, or destinations. Join wrapped prose before lookup.
export function textCopy(input, lookup) {
  const clean = input.replace(/\n    (?=[a-z])/g, ' ');
  return clean.split('\n').map(line => {
    if (!/[A-Za-z]/.test(line) || /^https?:/.test(line)) return line;
    const [, prefix, body] = /^(\d\d  |\[\d+\] | +)?(.+)$/.exec(line);
    const score = /^(.+?)\.{3,}\s+(.+)$/.exec(body);
    if (score) {
      const description = lookup(score[1]);
      return (prefix || '') + description.padEnd(45, '.') + ' ' + lookup(score[2]);
    }
    const header = /^(.*\S) {3,}(SCORE)$/.exec(body);
    if (header) return lookup(header[1]).padEnd(50, ' ') + lookup(header[2]);
    return (prefix || '') + lookup(body);
  }).join('\n');
}

// Generated by tools/gen-home.mjs. Reuse the translated track/racer name and
// keep the surrounding sentence available for grammatical reordering.
export function homeLabel(text, lookup) {
  const driver = /^Race as (.+) on (.+)$/.exec(text);
  if (driver) return lookup('Race as {racer} on {track}', { racer: lookup(driver[1]), track: lookup(driver[2]) });
  const kart = /^(.+)’s kart$/.exec(text);
  if (kart) return lookup('{racer}’s kart', { racer: lookup(kart[1]) });
  const guide = /^Open the (.+) guide$/.exec(text);
  if (guide) return lookup('Open the {track} guide', { track: lookup(guide[1]) });
  const course = /^(Race|Racing on|Play a film of|Share) ([A-Z].+)$/.exec(text);
  if (course) return lookup(course[1] + ' {track}', { track: lookup(course[2]) });
  return lookup(text);
}
