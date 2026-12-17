'use strict';
/* An optional first name in the list under the field when the player edits their name in a friends' room.
   Only an OS account can supply it. Never delivered at boot or as an identity.changed event: those values
   can go straight to an online room. */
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
  return /^\p{L}[\p{L}\p{M}.'’-]*$/u.test(first) && !NOBODY.has(first.toLowerCase()) ? fit(first) : null;
}

/** An account kept elsewhere (a company's, a university's) is not in the file, and its answer may take a while. */
function find(uid, done, { read = f => fs.readFileSync(f, 'utf8'), run = execFile } = {}) {
  let line;
  try { line = read('/etc/passwd').split('\n').find(l => l.split(':')[2] === String(uid)); } catch { /* asked below */ }
  if (line) return done(firstName(line));
  try { run('getent', ['passwd', String(uid)], { timeout: 5000 }, (e, out) => done(e ? null : firstName(String(out).split('\n')[0]))); } catch { done(null); }
}

function attach(kit, { run = execFile, lookup = find } = {}) {
  if (kit.pkg.store === 'steam' || kit.env.BK_STEAM || (kit.os === 'windows' && !kit.helper)) return;
  kit.caps.push('firstName');
  kit.on('identity.firstName', (_args, answer) => {
    if (!answer) return;
    if (!kit.win?.isFocused()) return answer.fail('denied');
    const done = name => answer.ok({ name });
    if (kit.os === 'macos') run('/usr/bin/id', ['-F'], { timeout: 2000 }, (e, out) => done(e ? null : require('./mac').firstName(out)));
    else if (kit.os === 'windows') kit.helper.fullName(full => done(require('./windows').firstName(full)));
    else lookup(process.getuid?.(), done);
  });
}

module.exports = { attach, fit, firstName, find };
