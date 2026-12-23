/* What a player or a reviewer can read in a copy of the game, and whether an edition may show it (editions/<name>/edition.json,
   docs/native/app-store-edition.md). Shared by tools/edition-check.mjs, which looks at a whole copy, and tools/live.mjs, which
   looks at the few files of a live update. */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validEntry } from '../src/i18n/index.js';

/** As seen.json and the race version name a file. */
export const hash = data => createHash('sha256').update(data).digest('hex').slice(0, 12);
/** A picture, or a sound with words in it: something to look at or listen to, which no check can do. */
export const needsLook = p => /\.(webp|png|jpe?g|gif|svg|avif)$/.test(p) || p.startsWith('assets/audio/voice/');

/** A script's strings (each piece of a template literal is one), and its code with every string emptied. */
export function read(code) {
  const strings = [], n = code.length, open = [];   // open: how deep each `${` was opened
  let rest = '', i = 0, last = '', word = '', depth = 0, comments = 0;
  const plain = s => s.replace(/\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(\r?\n)|([\s\S]))/g, (_, a, b, c, line, d) => a || b || c ? String.fromCodePoint(parseInt(a || b || c, 16)) : line ? '' : ({ n: '\n', t: '\t', r: '\r', 0: '\0' })[d] ?? d);
  /** From just after a quote to just after its end, or to a `${`: true for the latter. */
  const string = q => {
    const from = i;
    while (i < n && code[i] !== q && !(q === '`' && code[i] === '$' && code[i + 1] === '{')) i += code[i] === '\\' ? 2 : 1;
    strings.push(plain(code.slice(from, i)));
    if (code[i] === q) { i++; return false; }
    i += 2; open.push(depth); return true;
  };
  const took = (text, end) => { rest += text; last = end; word = ''; };
  while (i < n) {
    const c = code[i];
    if (c === '"' || c === "'") { i++; string(c); took('""', '"'); continue; }
    if (c === '`') { i++; string('`') ? took('`${', '{') : took('""', '"'); continue; }
    if (c === '}' && open.length && open.at(-1) === depth) { open.pop(); i++; string('`') ? took('}${', '{') : took('}`', '"'); continue; }
    if (c === '/' && code[i + 1] === '/') { comments++; while (i < n && code[i] !== '\n') i++; continue; }
    if (c === '/' && code[i + 1] === '*') { comments++; i = code.indexOf('*/', i) + 2; continue; }
    if (c === '/' && (!last || '(,=:[!&|?{;+-*%~^<>'.includes(last) || /^(return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield)$/.test(word))) {
      const from = i++;
      for (let set = false; code[i] !== '/' || set; i++) { if (code[i] === '\\') i++; else if (code[i] === '[') set = true; else if (code[i] === ']') set = false; }
      while (/[a-z]/.test(code[++i])) { /* its flags */ }
      took(code.slice(from, i), ')'); continue;
    }
    if (c === '{') depth++; else if (c === '}') depth--;
    if (/[\w$]/.test(c)) word = /[\w$]/.test(code[i - 1] || '') ? word + c : c; else if (!/\s/.test(c)) word = '';
    if (!/\s/.test(c)) last = c;
    rest += c; i++;
  }
  return { strings, rest, comments };
}
/** What a person would see of a piece of markup: its text, and the attributes that are shown or read aloud. */
const visible = text => text.replace(/<[a-z!/][^>]*>/gi, tag => ' ' + [...tag.matchAll(/\b(?:alt|title|aria-label|placeholder|label)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map(m => m[1] ?? m[2]).join(' ') + ' ');
/** An id, a path, or a key, not a word: no spaces and no capitals. The save and the wire use them, so they stay. */
const isId = text => /^[a-z0-9_$./:#?=&*{}~,()[\]-]+$/.test(text.trim());

/** Every piece of text in a script, a page, a style sheet, or a JSON file that somebody could read. */
export function texts(path, body) {
  const all = [];
  if (path.endsWith('.js')) all.push(...new Set(read(body).strings));
  else if (path.endsWith('.html')) {
    for (const [, script] of body.matchAll(/<script>([\s\S]*?)<\/script>/g)) all.push(...new Set(read(script).strings));
    for (const line of body.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '').split('\n')) {
      all.push(line);
      for (const [, shown] of line.matchAll(/<meta\b[^>]*\b(?:name|property)="[^"]*(?:title|description)"[^>]*\bcontent="([^"]*)"/g)) all.push(shown);
    }
  } else if (path.endsWith('.css')) for (const [, a, b] of body.matchAll(/\bcontent:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g)) all.push(a ?? b);
  else if (/\.(json|webmanifest)$/.test(path) && path !== 'bundle.json') JSON.parse(body, (_, v) => { if (typeof v === 'string' && !/^https?:/.test(v)) all.push(v); return v; });
  return all;
}

/* A banned entry with a capital is a name that is also an ordinary word ("Bill", "Mac"): it counts as written or all
   in capitals. An entry in lower case counts however it is written. A plural or a possessive counts too. */
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]").replace(/\s+/g, '[\\s-]+');

/** For one edition.json: `text(file, text)` says what is wrong with a piece of text, as { emoji, word }, each a line for the
    report. `unused()` is the exceptions in `allowed` that nothing has needed so far. */
export function wordCheck({ banned = [], allowed = [] }) {
  const words = banned.map(w => ({ word: w, re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${w === w.toLowerCase() ? escape(w) : `${escape(w)}|${escape(w.toUpperCase())}`})(?:['’]?s)?(?![\\p{L}\\p{N}])`, w === w.toLowerCase() ? 'iu' : 'u') }));
  const used = new Set();
  return {
    text(file, text) {
      const wrong = {};
      if (isId(text)) return wrong;
      const emoji = text.match(/(?![\0-\xff™])\p{Emoji}(?!\ufe0e)/u);
      if (emoji) wrong.emoji = `${file}: ${emoji[0]} (write it as ${emoji[0]}\\ufe0e)`;
      const shown = visible(text).replace(/\s+/g, ' ').trim(), hits = words.filter(w => w.re.test(shown)).map(w => w.word);
      if (!hits.length) return wrong;
      const exception = allowed.find(a => a.file === file && (a.text === shown || a.text === text));
      if (exception) used.add(exception);
      else wrong.word = `${file}: ${shown.length > 160 ? shown.slice(0, 157) + '…' : shown}   [${hits.join(', ')}]`;
      return wrong;
    },
    unused: () => allowed.filter(a => !used.has(a)),
  };
}

/** The banned words as a language with letters of its own writes them, which wordCheck() cannot find: { <language>: [word] }. They
    are the website's translations of those very words, in the folder `locales`. A short one can also be a piece of another word. */
export function namesIn(locales, { banned = [] }) {
  const words = new Set(banned.map(w => w.toLowerCase())), names = {};
  for (const f of readdirSync(locales, { recursive: true }).filter(f => f.endsWith('.json')))
    for (const [line, to] of Object.entries(JSON.parse(readFileSync(join(locales, f), 'utf8')))) if (words.has(line.toLowerCase()) && !/\p{Script=Latin}/u.test(to)) (names[f.split(/[/.]/)[0]] ??= []).push(to);
  return names;
}

/** The English lines put right by hand (reworded.json), each with its newest wording: { lines: { <old>: <new> }, wrong: [why] }.
    `known` says whether the game has a line today. */
export function rewordings(list, known) {
  const lines = {}, wrong = [];
  for (const old of Object.keys(list)) {
    let line = list[old];
    for (const seen = new Set([old]); Object.hasOwn(list, line) && !seen.has(line);) { seen.add(line); line = list[line]; }
    if (known(old)) wrong.push(`the game still says ${JSON.stringify(old)}`);
    else if (!known(line)) wrong.push(`the game does not say ${JSON.stringify(line)}`);
    else if (!validEntry(old, line)) wrong.push(`${JSON.stringify(line)} has other placeholders than the line before it`);
    else lines[old] = line;
  }
  return { lines, wrong };
}
