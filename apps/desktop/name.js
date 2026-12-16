'use strict';
/* The player's first name, as this Linux computer has it, for the name field in a friends' room (contract: suggestedName).
   Only a suggestion: the page shows it, and the player can change or clear it. It is the full name of the account, its first
   word. A Steam Deck's own account, a guest, or an account that was never given a name suggests nothing.
   Windows, the Mac, and Steam have their own sources. Plain Node, unit-tested. */
const fs = require('node:fs');
const { execFile } = require('node:child_process');

const MAX = 16;   // what a room name may hold
const NOBODY = new Set(['deck', 'steam', 'user', 'guest', 'admin', 'administrator', 'root', 'live', 'ubuntu', 'debian', 'fedora', 'mint', 'bazzite', 'liveuser', 'gamer', 'me', 'test', 'default', 'owner', 'player']);

/** On one line and at most 16 characters: the whole words that fit, never part of one. Null when not even the first does. */
function fit(name) {
  let out = '';
  for (const word of String(name || '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').split(/\s+/).filter(Boolean)) {
    const more = out ? out + ' ' + word : word;
    if (more.length > MAX) break;
    out = more;
  }
  return out || null;
}

/** The first name in a line of the account list ("login:x:1000:1000:Sam Doe,,,:/home/sam:/bin/bash"). */
function firstName(line) {
  const fields = String(line || '').split(':'), first = (fields[4] || '').split(',')[0].trim().split(/\s+/)[0];
  return /\p{L}/u.test(first) && !NOBODY.has(first.toLowerCase()) ? fit(first) : null;
}

/** An account kept elsewhere (a company's, a university's) is not in the file, and its answer may take a while. */
function find(uid, done, { read = f => fs.readFileSync(f, 'utf8'), run = execFile } = {}) {
  let line;
  try { line = read('/etc/passwd').split('\n').find(l => l.split(':')[2] === String(uid)); } catch { /* asked below */ }
  if (line) return done(firstName(line));
  try { run('getent', ['passwd', String(uid)], { timeout: 5000 }, (e, out) => done(e ? null : firstName(String(out).split('\n')[0]))); } catch { done(null); }
}

/** The name there is now: in the snapshot of the next page, and told to this one. */
function suggest(kit, name) {
  if (!kit.caps.includes('suggestedName')) kit.caps.push('suggestedName');
  if ((kit.fields.suggestedName ?? null) === name) return;
  kit.fields.suggestedName = name;
  kit.send('identity.changed', { suggestedName: name });
}

function attach(kit) {
  if (kit.os !== 'linux') return;
  suggest(kit, null);
  find(process.getuid(), name => { if (name && !kit.fields.suggestedName) suggest(kit, name); });
}

module.exports = { attach, suggest, fit, firstName, find };
