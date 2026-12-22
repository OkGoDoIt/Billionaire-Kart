// Messages and other preview readers do not run the site's JavaScript.
// For explicit ?lang links keep the working page, including its startup
// scripts, and borrow only the sharing fields from its static translation.
// Serving the static page directly would redirect to this same URL forever.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseFragment } from 'parse5';

const fields = /<title>[^<]*<\/title>|<meta (?:name|property)="(description|og:[^"]+|twitter:[^"]+)"[^>]*>/g;
export function sharePage(html, preview, tag) {
  const local = new Map();
  for (const [element, key] of preview.split('</head>', 1)[0].matchAll(fields))
    local.set(key || 'title', element);
  if (!local.has('og:title') || !local.has('og:url')) throw Error('No preview for ' + tag);
  const stop = html.indexOf('</head>');
  const head = html.slice(0, stop).replace(fields, (original, key = 'title') => {
    const value = local.get(key);
    if (!value) throw Error('Missing ' + tag + ' ' + key);
    if (original === value) return original;
    // The sender and reader can have different languages. Restore the source
    // keys before applying the reader's pack, including after a failed load.
    const source = key === 'title' ? original.slice(7,-8).replaceAll('"', '&quot;')
      : original.match(/content="([^"]*)"/)[1];
    return value.replace('>', () => ' data-share-source="' + source + '">');
  });
  return head + html.slice(stop);
}

export async function sharePages(root, paths, tags) {
  for (const path of paths) {
    if (path.startsWith('t/')) continue; // Short links already keep the launch script.
    const dir = join(root, path);
    const html = await readFile(join(dir, path ? 'index.html' : 'home.html'), 'utf8');
    for (const tag of tags) {
      const preview = await readFile(join(dir, tag + '.html'), 'utf8');
      await writeFile(join(dir, 'entry.' + tag + '.html'), sharePage(html, preview, tag));
    }
  }
  // Reuse just the headline, description, image label and locale for a
  // reader who shares again in a different language. No website pack fetch
  // during game startup. Read attributes as text to decode HTML entities.
  const cards = new Map(), copy = {};
  for (const tag of ['en', ...tags]) {
    const home = await readFile(join(root, tag === 'en' ? 'home.html' : tag + '.html'), 'utf8');
    const fieldsByName = new Map();
    copy[tag] = {};
    for (const [element, key] of home.split('</head>', 1)[0].matchAll(fields)) {
      if (!key || key === 'description' || key.startsWith('og:video')) continue;
      fieldsByName.set(key, element);
      if (/^og:(title|description|image:alt|locale)$/.test(key))
        copy[tag][key.slice(3)] = parseFragment(element).childNodes[0].attrs.find(a => a.name === 'content').value;
    }
    cards.set(tag, fieldsByName);
  }
  const labels = JSON.stringify(copy).replaceAll('<','\\u003c');
  // Only the hosted launch pages need social cards. Don't edit either signed
  // index file or add a localized HTML variant to an offline bundle.
  for (const [file, prefix, route] of [['index.html', 'play', '/play'], ['pad/index.html', 'pad/entry', '/pad/']]) {
    const shell = await readFile(join(root, file), 'utf8');
    const base = shell.replace(/<meta (?:name="description"|name="twitter:|property="og:)[^>]+>\s*/g, '')
      .replace(/<link rel="canonical"[^>]+>\s*/, '');
    for (const [tag, elements] of cards) {
      const english = tag === 'en';
      const url = 'https://billionaire-kart.okgodoit.com' + route;
      const card = ['<link rel="canonical" href="' + url + '">',
        elements.get('og:description').replace('property="og:description"', 'name="description"'),
        '<script id="bk-cards" type="application/json">' + labels + '</script>'];
      for (const [key, element] of elements) {
        card.push(key === 'og:url' ? '<meta property="og:url" content="' + url + (english ? '' : '?hl=' + tag) + '">' : element);
      }
      const html = base.replace('</head>', () => card.join('\n') + '\n</head>');
      await writeFile(join(root, prefix + '.' + (english ? 'index' : tag) + '.html'), html);
    }
  }
}
