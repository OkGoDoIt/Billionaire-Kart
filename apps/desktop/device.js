'use strict';
/* What the game runs on, for its play statistics: the answer to device.info, and device.changed while something in it
   changes (docs/native/amendments.md, "What the game runs on"). Nothing here runs before a page first asks, so a player
   who turned statistics off costs nothing; the two exceptions are the clock at the first load and a page that crashed.
   Every field is optional: what cannot be known is left out, never guessed.
   Plain Node: the Electron parts are passed in, so the tests run it without Electron. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const GAP_MS = 1000;                    // between two device.changed
const LOOK_MS = 5000;                   // Electron tells of no change of network, so the app looks
const TOOL_MS = 800;                    // a system tool that takes longer is done without: the answer is due within a second
const LAUNCH_MAX_MS = 60000;            // a longer launch is a clock that was set meanwhile
const EXITS = ['crash', 'web_process', 'normal'];

/** Only what is known: no null, no empty text, no number that is none. */
const known = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && !Number.isNaN(v)));
const tenth = v => Math.round(v * 10) / 10;

/** `pmset -g batt`. A Mac without a battery has no such line. */
function macBattery(text) {
  const m = /\b(\d{1,3})%;\s*([a-z ]+)/i.exec(text || '');
  return m ? { battery: tenth(m[1] / 100), charging: /^(charg|finishing)/i.test(m[2]) } : {};
}

/** The maker and the model in `reg query HKLM\HARDWARE\DESCRIPTION\System\BIOS`. */
function windowsModel(text) {
  const value = name => new RegExp(`^\\s*${name}\\s+REG_SZ\\s+(.+?)\\s*$`, 'm').exec(text || '')?.[1];
  return { maker: board(value('SystemManufacturer')), model: board(value('SystemProductName')) };
}
/** A computer built from parts often carries the board maker's own placeholder. */
const board = s => (/^(to be filled|default string|system (manufacturer|product)|o\.?e\.?m|not (applicable|specified)|none$|unknown)/i.test(s || '') ? undefined : s);

const read = file => { try { return fs.readFileSync(file, 'utf8').trim(); } catch { return undefined; } };
const tool = (file, args) => new Promise(done => { try { execFile(file, args, { timeout: TOOL_MS, windowsHide: true }, (e, out) => done(e ? '' : out)); } catch { done(''); } });

/** "SteamOS 3.7" from /etc/os-release; the kernel's number would say nothing. */
function linuxVersion(text) {
  const value = name => new RegExp(`^${name}="?([^"\\n]*)"?$`, 'm').exec(text || '')?.[1];
  return [value('NAME'), value('VERSION_ID')].filter(Boolean).join(' ');
}
function linuxBattery(root = '/sys/class/power_supply') {
  let names = [];
  try { names = fs.readdirSync(root); } catch { /* no such folder */ }
  for (const n of names) {
    const at = f => read(path.join(root, n, f));
    if (at('type') !== 'Battery' || at('scope') === 'Device' || !at('capacity')) continue;   // Device: a controller's or a mouse's
    return { battery: tenth(at('capacity') / 100), charging: ['Charging', 'Full'].includes(at('status')) };
  }
  return {};
}

/** The parts that need this system's own way of asking. */
async function machine(platform) {
  if (platform === 'darwin') {
    const [model, batt] = await Promise.all([tool('/usr/sbin/sysctl', ['-n', 'hw.model']), tool('/usr/bin/pmset', ['-g', 'batt'])]);
    return { maker: 'Apple', model: model.trim(), ...macBattery(batt) };
  }
  if (platform === 'win32') return windowsModel(await tool(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', 'HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS']));
  const dmi = f => board(read('/sys/class/dmi/id/' + f));
  return { maker: dmi('sys_vendor'), model: dmi('product_name'), osVersion: linuxVersion(read('/etc/os-release')), ...linuxBattery() };
}

/** device.changed: only to a page that has asked, only when something changed, at most one a second, and the last
    state always gets through. */
class Changes {
  constructor(send, { now = Date.now, later = setTimeout } = {}) {
    Object.assign(this, { send, now, later });
    this.told = null;                   // what the page knows; null until it asks
    this.last = null; this.at = 0; this.waiting = false;
  }
  page(state) { this.told = state && JSON.stringify(state); }
  saw(state) {
    this.last = state;
    if (this.waiting || !this.told || JSON.stringify(state) === this.told) return;
    const since = this.now() - this.at;
    if (since >= 0 && since < GAP_MS) {
      this.waiting = true;
      this.later(() => { this.waiting = false; this.saw(this.last); }, GAP_MS - since);
      return;
    }
    this.at = this.now(); this.page(state);
    this.send(state);
  }
}

class Device {
  /** `file`: where the end of a run is noted. `facts()`: what Electron knows. `online()`, `thermal()`: now. */
  constructor({ file, versions, send, facts = () => ({}), online = () => true, thermal = () => undefined, onThermal = () => {}, startedAt = null,
    platform = process.platform, look = () => machine(platform), now = Date.now }) {
    Object.assign(this, { file, versions, facts, online, thermal, onThermal, startedAt, look, now });
    this.changes = new Changes(send);
    this.launchMs = undefined; this.noted = null; this.watching = false;
  }

  /** A page is asked to load: the first time ends the launch. */
  loading() {
    if (this.launchMs !== undefined) return;
    const ms = this.startedAt ? Math.round(this.now() - this.startedAt) : NaN;
    this.launchMs = ms >= 0 && ms < LAUNCH_MAX_MS ? ms : null;
  }
  /** A new document: it hears of changes once it has asked. */
  page() { this.changes.page(null); }

  /* The file says what the next launch will report. A run that answered starts as a "crash", and only a clean end makes it
     "normal": a computer that loses power, or a player who forces the app to quit, leaves it at that. */
  _note(reason) {
    this.lastExit();
    this.noted = reason;
    try { fs.writeFileSync(this.file, JSON.stringify({ reason, at: this.now() })); } catch { /* then the next launch does not know */ }
  }
  /** How the run before this one ended; read once, before this run writes its own. */
  lastExit() {
    if (this._last === undefined) {
      this._last = null;
      try { const { reason, at } = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (EXITS.includes(reason) && Number.isFinite(at)) this._last = { reason, at }; } catch { /* none, or damaged */ }
    }
    return this._last;
  }
  webProcessEnded() { if (this.noted !== 'normal') this._note('web_process'); }
  ended() { if (this.noted === 'crash') this._note('normal'); }

  /** What can change while the game runs. Online says nothing of how: only its absence is certain. */
  state() {
    const thermal = this.thermal();
    return known({ network: this.online() === false ? 'none' : null, thermal: ['nominal', 'fair', 'serious', 'critical'].includes(thermal) ? thermal : null });
  }

  async info() {
    const lastExit = this.lastExit();
    if (!this.noted) this._note('crash');
    if (!this.watching) {
      this.watching = true;
      const look = () => this.changes.saw(this.state());
      this.onThermal(look);
      setInterval(look, LOOK_MS).unref();
    }
    const { running, visiting, checked } = this.versions;
    const more = await Promise.resolve(this.look()).catch(() => ({}));
    const state = this.state();
    this.changes.page(state);
    return known({ arch: process.arch, memoryMb: Math.round(os.totalmem() / 1048576), ...known(this.facts()), ...known(more), ...state,
      launchMs: this.launchMs, lastExit, copy: running === visiting ? 'kept' : running.downloaded ? 'downloaded' : 'shipped', update: checked });
  }
}

module.exports = { Device, Changes, known, macBattery, windowsModel, linuxVersion, linuxBattery, GAP_MS };
