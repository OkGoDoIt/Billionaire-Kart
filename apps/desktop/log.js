'use strict';
/* The app's own log, on the player's computer and nowhere else: userData/logs/game.log, and the one before it
   (game.old.log), half a megabyte each. A program with a window has no console on Windows, and on a Mac and Linux nobody has
   one open, so this is how "it closed by itself" can be answered. Crash files are beside it in Crashpad/ (main.js).
   It never holds a room's code, a name, a link, or where the player's own folders are: every line goes through clean().
   "Copy details" (Options) puts the end of it on the clipboard, with what the app runs on. Nothing is sent.
   Plain Node, unit-tested. */
const nodeFs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX = 512 * 1024, LINE_MAX = 600, TAIL = 40;

/** A line as it may be kept: no room codes, no saved progress in a link, no part of a link after its path, no home folder. */
function clean(text, home = os.homedir()) {
  let s = String(text).replace(/[\r\n]+\s*/g, ' | ');
  if (home && home.length > 2) for (const h of [home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\'), encodeURI(home.replace(/\\/g, '/'))]) s = s.split(h).join('~');
  s = s.replace(/7656\d{13}/g, '…').replace(/(\+bkroom )\w+/gi, '$1…')
    .replace(/([?&#](?:room|i|c|moved)=)[^\s&#'")]*/gi, '$1…').replace(/(--room=|\bbkart:\/\/)\S*/gi, '$1…')
    .replace(/(https?:\/\/[^\s?#'")]*)[?#][^\s'")]*/gi, '$1').replace(/(\/[rs]\/)[A-Za-z0-9]{4,}/g, '$1…');
  return s.length > LINE_MAX ? s.slice(0, LINE_MAX) + '…' : s;
}

class LogFile {
  constructor({ dir, fs = nodeFs, now = () => new Date(), home }) {
    Object.assign(this, { fs, now, home, file: path.join(dir, 'game.log'), old: path.join(dir, 'game.old.log') });
    this.lines = []; this.size = 0; this.works = true;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const had = fs.existsSync(this.file) ? fs.readFileSync(this.file, 'utf8') : '';
      this.size = Buffer.byteLength(had);
      this.lines = had.split('\n').filter(Boolean).slice(-TAIL).map(line => clean(line, home));   // the run before this one: after a crash, that is the one to read
    } catch { this.works = false; }
  }
  write(...parts) {
    const line = `${this.now().toISOString()} ${clean(parts.map(p => (typeof p === 'string' ? p : p instanceof Error ? p.stack : String(p))).join(' ').trim(), this.home)}`;
    this.lines.push(line); if (this.lines.length > TAIL) this.lines.shift();
    if (!this.works) return;
    try {
      if (this.size + line.length > MAX) { this.fs.renameSync(this.file, this.old); this.size = 0; }
      this.fs.appendFileSync(this.file, line + '\n');
      this.size += Buffer.byteLength(line) + 1;
    } catch { this.works = false; }   // a full or locked disk is not worth an error, nor a try at every line
  }
  tail(n = TAIL) { return this.lines.slice(-n); }
}

module.exports = { LogFile, clean, MAX, TAIL };
