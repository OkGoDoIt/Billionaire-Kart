// Download guides are also rendered from <template>s and platform-specific
// instructions. Use the same message boundaries for parse5 and a browser.
// A translated sentence may reposition controls and links but never sets HTML.
const tag = node => node.tagName?.toLowerCase();
const attr = (node, name) => node.getAttribute?.(name) ?? node.attrs?.find(a => a.name === name)?.value;
const text = node => node.textContent ?? node.value;
const clean = value => value.replace(/\s+/g, ' ').trim();
const single = node => node.childNodes.length === 1 && node.childNodes[0].nodeName === '#text';
const live = { filesApp: 'app', browserName: 'browser', appVersion: 'version', build: 'build', mb: 'size' };
const noCopy = new Set(['script', 'style', 'noscript', 'pre', 'textarea', 'code', 'svg']);
const noLabels = /^(?:https?:\/\/\S+|[a-f0-9]{40,}|BillionaireKart[^ ]*\.apk|\d+(?:\.\d+)*L?|billionaire-kart)$/;
const attrs = ['aria-label', 'aria-description', 'title', 'placeholder', 'alt'];

function inline(node) {
  const name = tag(node), id = attr(node, 'id');
  if (name === 'code') return 'code';
  if (Object.hasOwn(live, id)) return live[id];
  if (attr(node, 'data-browser') != null) return name === 'b' ? 'browser' : null;
  if (attr(node, 'data-device') != null) return 'device';
  if (name === 'b' && node.childNodes.length === 1) {
    const child = node.childNodes[0];
    if (attr(child, 'data-filename') != null) return 'filename';
    if (attr(child, 'data-device') != null) return 'device';
    if (single(node) && /^(?:\.deb|\.tar\.gz|billionaire-kart|⋮|…)$/.test(text(child))) return 'code';
  }
  if (!['b', 'strong', 'a', 'button', 'em'].includes(name) || !single(node)) return null;
  if ((attr(node, 'class') || '').split(' ').some(c => ['stepLink', 'btn', 'tv-shot'].includes(c))) return null;
  return name;
}

// A step can include a secondary hint, a marked-up action, and a screenshot.
// Break only at structural children, keeping each instruction in one piece.
function sentence(nodes) {
  if (!nodes.length) return;
  const tokens = [];
  const raw = nodes.map(node => {
    if (node.nodeName === '#text') return text(node);
    const kind = inline(node);
    const label = kind === tag(node) && kind !== 'code';
    const id = tokens.push({ node, kind, label });
    return '{' + kind + id + '}' + (label ? text(node.childNodes[0]) + '{end' + id + '}' : '');
  }).join('');
  if (!nodes.some(n => n.nodeName === '#text' && /[a-z]/i.test(text(n)))) return;
  const key = clean(raw);
  if (noLabels.test(key)) return;
  return { key, tokens, nodes, leading: raw.match(/^\s*/)[0], trailing: raw.match(/\s*$/)[0] };
}

export function guideParts(message, tokens) {
  // These two browser names are alternative nodes. Exactly one is visible.
  if (tokens[0]?.kind === 'browser' && tokens[1]?.kind === 'browser' && !message.includes('{browser1}{browser2}')) return;
  const parts = [], seen = new Set(), marker = /\{([a-z]+)(\d+)\}/g;
  let pos = 0;
  for (let match; (match = marker.exec(message));) {
    if (match.index !== pos) parts.push(message.slice(pos, match.index));
    const [, kind, id] = match;
    const token = tokens[+id - 1];
    if (!token || kind !== token.kind || seen.has(token)) return;
    seen.add(token);
    pos = marker.lastIndex;
    if (token.label) {
      const end = marker.exec(message);
      if (!end || end[0] !== '{end' + id + '}' || end.index === pos) return;
      parts.push({ node: token.node, label: message.slice(pos, end.index) });
      pos = marker.lastIndex;
    } else parts.push({ node: token.node });
  }
  if (seen.size !== tokens.length) return;
  if (pos !== message.length) parts.push(message.slice(pos));
  return parts;
}

// Runtime variables are data. Never use a real version, device model,
// installer size, filename, or active app name as a translation key.
export function guideText(value, t) {
  const key = clean(value);
  const full = '. Open full screenshot';
  if (key.endsWith(full))
    return t('{caption}. Open full screenshot', { caption: guideText(key.slice(0, -full.length), t) });
  const android = /^Android ([0-9.L]+) example(?: · (.+))?$/.exec(key);
  if (android) {
    const caption = t('Android {version} example', { version: android[1] });
    return android[2] ? caption + ' · ' + t(android[2]) : caption;
  }
  const model = /^See My Files on the Galaxy (S\d+) \(PDF\)$/.exec(key);
  if (model) return t('See My Files on the Galaxy {model} (PDF)', { model: model[1] });
  const version = /^(Install on|Mac beta ·) macOS (\d+(?:\.\d+)*) or later$/.exec(key);
  if (version) return t(version[1] + ' macOS {version} or later', { version: version[2] });
  const size = /^(· )?(\d+) MB$/.exec(key);
  if (size) return (size[1] || '') + t('{size} MB', { size: size[2] });
  return t(key);
}

export function guideMessages(root, visit) {
  function walk(node, ignoreLabel = false) {
    const name = tag(node);
    if (noCopy.has(name) || (name === 'template' && node.ownerDocument) || (node !== root && attr(node, 'translate') === 'no') || attr(node, 'data-filename') != null ||
        /\blogo-(top|main)\b/.test(attr(node, 'class'))) return;
    if (name) {
      for (const attribute of attrs) {
        const key = attr(node, attribute);
        if (key && /[A-Za-z]/.test(key)) visit({ key, node, attribute });
      }
      // A platform action copies this to a visible heading when clicked.
      if (node.attrs && attr(node, 'data-title')) visit({ key: attr(node, 'data-title') });
      if (name === 'meta' && /^(description|(og|twitter):(title|description|image:alt))$/.test(attr(node, 'property') || attr(node, 'name')))
        visit({ key: attr(node, 'content') });
    }
    if (ignoreLabel) return;
    let group = [];
    const flush = () => {
      if (group.length > 1 && group.every(n => n.nodeName === '#text')) {
        for (const node of group) { const part = sentence([node]); if (part) visit(part); }
        group = [];
        return;
      }
      const entry = sentence(group);
      if (entry) visit(entry);
      for (const child of group) if (tag(child)) {
        const kind = inline(child);
        walk(child, !!entry && (kind === tag(child) || ['code', 'filename', 'version', 'build', 'size'].includes(kind)));
      }
      group = [];
    };
    for (const child of Array.from(node.content?.childNodes || node.childNodes || [])) {
      if (child.nodeName === '#text' || inline(child)) group.push(child);
      else {
        flush();
        if (tag(child)) walk(child);
      }
    }
    flush();
  }
  walk(root);
}
