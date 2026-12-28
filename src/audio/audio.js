/* Audio: synthesized engine, drift, and boost loops per local player; a small
   pool of rival engine voices and a positional crowd loop at the start/finish
   grandstands; one-shot effects (generated samples when present, synthesized
   otherwise); announcer lines; and looping music with crossfades and a
   final-lap lift. */
import { SAMPLES, MUSIC, VOICE } from '../content/audio-manifest.js';
import { clamp, makeRng, hashString } from '../core/util.js';
import P from '../platform/platform.js';
import { padAsMac } from '../platform/browser.js';
import { missingFile } from '../core/tally.js';
import { RecordedVoice } from './recordings.js';
import { Announcer, scriptFor } from './announcer.js';
import { follow } from './output.js';

// The sound follows the picture: a screen plays for everyone who watches their kart on it, whether they drive with its
// own controls or with a phone, and with or without a driver of its own.
// Each shared set lasts for one race. Keep it out of the next race's mix.
const displayMix = new WeakMap();
function audioDrivers(race) {
  const shared = race.net?.shared;
  if (!shared?.size) return race.players;
  if (!displayMix.has(shared)) displayMix.set(shared, [...race.players, ...shared]);
  return displayMix.get(shared);
}
const onDisplay = k => !!k?.race?.net?.shared?.has(k);
const driver = k => k?.isPlayer || onDisplay(k);

/* The game's files are on the device (an app's copy): no music is slow to come, and no sound costs data. */
const onDevice = P.mode === 'bundled';

// Relative trims for especially sustained or hot source recordings. Short pickups and
// incoming warnings keep their transient, while the long boost/rocket tails sit under them.
const SAMPLE_TRIM = {
  boost: .47, rocket: .29, siren: .50, hit_big: .61, shock: .64, count: .57, go: .49,
  crowd: .56, burnout: .63, lap: .66, finish: .66, finish_good: .72, ui_move: .65,
};
const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
// Short original device sounds. The boost cues have their own propulsion tail.
const ROUTE_CUE_SOUNDS = {
  messageSent: [
    { noise: true, f: 630, f1: 3200, dur: .24, vol: .17 },
    { f: 696, f1: 1160, dur: .10, vol: .16 },
    { f: 1390, dur: .12, vol: .10, delay: .065 },
  ],
  messageFiltered: [
    { type: 'triangle', f: 612, f1: 404, dur: .11, vol: .13 },
    { type: 'triangle', f: 382, f1: 292, dur: .12, vol: .08, delay: .072 },
  ],
  miniStartup: [
    { noise: true, f: 370, f1: 2200, dur: .31, vol: .18, q: .85 },
    { type: 'triangle', f: NOTE(59), dur: .17, vol: .14 },
    { f: NOTE(64), dur: .19, vol: .14, delay: .045 },
    { f: NOTE(71), dur: .24, vol: .14, delay: .095 },
  ],
  glassSlide: [
    { noise: true, f: 720, f1: 3900, dur: .28, vol: .19, q: 1.7 },
    { f: 1080, f1: 1760, dur: .13, vol: .12, attack: .018 },
    { f: 1760, f1: 1460, dur: .18, vol: .10, delay: .096 },
  ],
  ringsClosed: [
    { type: 'triangle', f: NOTE(72), dur: .13, vol: .13 },
    { type: 'triangle', f: NOTE(77), dur: .13, vol: .13, delay: .057 },
    { f: NOTE(81), dur: .23, vol: .16, delay: .114 },
  ],
  assistantError: [
    { type: 'triangle', f: 860, f1: 1160, dur: .095, vol: .15 },
    { type: 'triangle', f: 507, f1: 264, dur: .15, vol: .17, delay: .092 },
    { noise: true, f: 1500, f1: 740, dur: .085, vol: .08, delay: .13 },
  ],
  albumPlayback: [
    { type: 'triangle', f: NOTE(55), dur: .16, vol: .19 },
    { type: 'triangle', f: NOTE(65), dur: .14, vol: .14, delay: .05 },
    { type: 'triangle', f: NOTE(68), dur: .085, vol: .13, delay: .116 },
    { noise: true, f: 2400, f1: 260, dur: .12, vol: .22, q: 2.1, delay: .17 },
  ],
  thermalBurst: [
    { noise: true, f: 370, f1: 980, dur: .35, vol: .25, q: .6 },
    { type: 'triangle', f: 93, f1: 266, dur: .29, vol: .19, attack: .035 },
    { type: 'triangle', f: 143, f1: 77, dur: .18, vol: .12, delay: .12 },
  ],
};
/* A tenth of a second of silence as a WAV file, for the iPhone playback-category workaround. */
const SILENT_WAV = (() => {
  const n = 800, b = new Uint8Array(44 + n), v = new DataView(b.buffer), str = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data'); v.setUint32(40, n, true); b.fill(128, 44);
  let bin = ''; for (const x of b) bin += String.fromCharCode(x);
  return 'data:audio/wav;base64,' + (typeof btoa === 'function' ? btoa(bin) : '');
})();

export class AudioEngine {
  constructor(save) {
    this.announcer = new Announcer();
    this.localized = new RecordedVoice();
    this.save = save; this.ctx = null; this.muted = false; this.buffers = new Map(); this.loading = new Map();
    this.vol = { music: save.settings.music, sfx: save.settings.sfx };
    this.loops = []; this.musicId = null; this.musicNode = null; this.musicRate = 1; this.seq = null; this.lastVoiceT = -Infinity; this.voiceRequest = 0; this.cool = new Map();
    this.playingId = null; this.musicGen = 0;
    this.baseMusicId = null; this.starOn = false;   // the track's own music, and whether the star theme has taken it over
    this.scoreChapter = 0; this.parkedSequence = null;
    this.hushed = false;        // another screen has the sound: see hush()
    this.asleep = false;        // put to sleep by suspend(): new music does not wake it, only a return or a press does
    this.others = P.otherAudio; // the player's own music or podcast is playing (an app says so): it goes on, and the game's music stays out of it
    P.on('otherAudio', d => { this.others = d.on === true; if (this.ctx) this._playbackSession(); this.setVolumes(this.vol.music, this.vol.sfx); });
    this._wakeSpeakers();
  }

  /** The first audio context of a visit takes Chrome an eighth of a second on the page's own thread, while the
      browser starts its sound service, and the first press on the title creates ours. Asking an unused element for
      the default speakers starts that service in the background instead: no sound, no permission, and the context is
      then ready in about a millisecond. Only Chromium has `userAgentData`; Safari creates its context quickly anyway. */
  _wakeSpeakers() {
    if (!globalThis.navigator?.userAgentData) return;
    try { new Audio().setSinkId?.('')?.catch(() => {}); } catch { /* the first press pays for it, as before */ }
  }

  /** Create or resume the context. Browsers only allow this after a user gesture, and iPhones only
      count the end of a touch (touchend, pointerup, click), so this is called from all of them. */
  unlock() {
    if (P.audioHeld || this.hushed) { this.asleep = true; return; }
    this.asleep = false;
    this._playbackSession();
    if (this.ctx) {
      // 'interrupted' is what an iPhone reports after a call, Siri, or a trip to another app
      if (this.ctx.state !== 'running') this.ctx.resume?.().catch(() => {});
      if (!this.kicked && this.ctx.state === 'running') this._kick();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    follow(ctx);   // to the speakers the player chose
    this.master = ctx.createGain(); this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -10; this.comp.knee.value = 10; this.comp.ratio.value = 6;
    this.comp.attack.value = .006; this.comp.release.value = .14;
    // The compressor still passes a transient when a full grid finishes under lightning.
    // Shape only the loudest peaks and leave a decibel for peaks between samples.
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) => {
      const x = i / 512 - 1, magnitude = Math.abs(x);
      const limited = magnitude <= .8 ? x : Math.sign(x) * (.8 + .14 * Math.tanh((magnitude - .8) / .14));
      return limited * .87;
    });
    this.master.connect(this.comp); this.comp.connect(ceiling); ceiling.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.motors = ctx.createGain(); this.motors.gain.value = .72; this.motors.connect(this.sfx);
    this.mus = ctx.createGain(); this.musicDuck = ctx.createGain();
    this.mus.connect(this.musicDuck); this.musicDuck.connect(this.master);
    // one second of white noise shared by every noise-based sound
    const nb = this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.setVolumes(this.vol.music, this.vol.sfx, true);
    this.preload(['ui_move', 'ui_select', 'ui_back', 'ui_start', 'voice:title']);
    if (this.pendingTrack) this._raceSounds(this.pendingTrack);
    if (ctx.state !== 'running') ctx.resume?.().catch(() => {});
    ctx.addEventListener?.('statechange', () => { if (ctx.state === 'running' && !this.kicked) this._kick(); });
    this._kick();
    if (this.pendingMusic) { const id = this.pendingMusic; this.pendingMusic = null; this._play(id); }
  }
  /** An iPhone plays web audio as "ambient" sound, which the ring/silent switch mutes. A game the player
      started on purpose should be heard, so ask for the playback category: through the audio session
      where the browser has one, and by keeping a silent media element playing where it does not. That
      category stops whatever else is playing, so beside the player's own music it is "ambient" after all. */
  _playbackSession() {
    try {
      if (this.asleep || P.audioHeld) return;
      const type = this.others ? 'ambient' : 'playback';
      if (navigator.audioSession) { if (navigator.audioSession.type !== type) navigator.audioSession.type = type; return; }
      // On older WebKit the silent loop itself takes over playback, even with the music gain at zero.
      if (this.others) { this.silent?.pause(); return; }
      this.legacyApple ??= /iPhone|iPad|iPod/.test(navigator.userAgent) || padAsMac();
      if (!this.legacyApple || (this.silent && !this.silent.paused)) return;
      const a = this.silent || (this.silent = Object.assign(document.createElement('audio'), { loop: true, preload: 'auto', src: SILENT_WAV }));
      a.setAttribute('playsinline', ''); a.setAttribute('x-webkit-airplay', 'deny');
      a.play().catch(() => {});   // refused outside a gesture: the next one tries again
    } catch { /* not supported here */ }
  }
  /** One silent sample, started inside the gesture: older iPhones only start the clock once something has played. */
  _kick() {
    try { const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, 22050); s.connect(this.ctx.destination); s.start(0); this.kicked = this.ctx.state === 'running'; } catch { /* nothing to do */ }
  }
  /** This phone only steers: the screen that shows its kart plays the music and the sounds, in step with the picture. Two
      devices a moment apart in one room are an echo. Nothing is made here meanwhile, so nothing is waiting to be heard
      when the race comes back to this phone. */
  hush(on) {
    if (on === this.hushed) return;
    this.hushed = on;
    if (on) { this.stopLoops(); this.suspend(); } else this.resumeIfAllowed();
  }
  /** Coming back to the tab: pick the sound back up if the browser lets us without a new gesture. */
  resumeIfAllowed() {
    if (P.audioHeld || this.hushed) return;
    if (!this.ctx && P.platform === 'android') return this.unlock();
    this.asleep = false;
    if (this.ctx) this._playbackSession();
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume?.().catch(() => {});
  }
  /** The tab went to the background: stop making sound until it is back. */
  suspend() { this.asleep = true; this.announcer.stop(); this.stopRouteCues(); if (this.ctx?.state === 'running' || this.ctx?.state === 'interrupted') this.ctx.suspend?.().catch(() => {}); this.silent?.pause?.(); }
  get t() { return this.ctx.currentTime; }
  setVolumes(music, sfx, immediate = false) {
    this.vol.music = music; this.vol.sfx = sfx;
    if (this.muted || !sfx) { this.announcer.stop(); this.stopRouteCues(); }
    if (!this.ctx) return;
    const t = this.t;
    const musicGain = this.muted || this.others ? 0 : music * (this.pausedLoops ? .32 : .92);
    const fxGain = this.muted ? 0 : sfx * .8;
    for (const [gain, value] of [[this.mus.gain, musicGain], [this.sfx.gain, fxGain]]) {
      gain.cancelScheduledValues(t);
      if (immediate) gain.setValueAtTime(value, t);
      else gain.setTargetAtTime(value, t, .012);
    }
    if (!fxGain) {
      this.musicDuck.gain.cancelScheduledValues(t);
      this.musicDuck.gain.setValueAtTime(1, t);
    }
  }
  toggleMute() { this.muted = !this.muted; this.setVolumes(this.vol.music, this.vol.sfx); }
  /** Music makes space for the announcer and for local impacts without changing the slider. */
  duck(sec = .45, depth = .55, delay = 0) {
    if (!this.ctx || this.muted || this.hushed || !this.vol.sfx || this.pausedLoops) return;
    const g = this.musicDuck.gain, t = this.t + delay;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else { const held = g.value; g.cancelScheduledValues(t); g.setValueAtTime(held, t); }
    g.linearRampToValueAtTime(depth, t + .028); g.setValueAtTime(depth, t + Math.max(.04, sec - .16));
    g.linearRampToValueAtTime(1, t + sec);
  }

  /* ---------- samples ---------- */
  load(name) {
    if (this.ctx && name.startsWith('voice:')) this.localized.preload(this.ctx, name.slice(6));
    const url = name.startsWith('voice:') ? VOICE[name.slice(6)] : SAMPLES[name]; if (!url || !this.ctx) return Promise.resolve(null);
    if (this.buffers.has(name)) return Promise.resolve(this.buffers.get(name));
    if (!this.loading.has(name)) {
      const p = fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(b => this.ctx.decodeAudioData(b)).then(buf => { this.buffers.set(name, buf); return buf; }).catch(() => { missingFile(url, 'sound'); return null; });
      this.loading.set(name, p);
      /* Free the slot once the request settles. A success is served from buffers after this; a
         failure (an offline blip, a 503) must not poison the sound for the rest of the session,
         so the next load() asks again. Callers above still share the one in-flight request. */
      p.then(() => { if (this.loading.get(name) === p) this.loading.delete(name); });
    }
    return this.loading.get(name);
  }
  preload(names) { for (const n of names) this.load(n); }
  // A room link may leave this edition immediately. Keep the race library out of the menu,
  // and load only the selected track's announcement while the grid is being prepared.
  _raceSounds(track) {
    this.pendingTrack = this.ctx ? null : track;
    if (!this.ctx) return;
    this.preload(['count', 'go', 'crowd', 'coin', 'item_box', 'boost', 'hit', 'voice:track_' + track,
      'voice:count_3', 'voice:count_2', 'voice:count_1', 'voice:go', 'voice:finish', 'voice:winner', 'voice:final_lap']);
    if (onDevice || !navigator.connection?.saveData) {
      this.preload(Object.keys(SAMPLES));
      this.preload(Object.keys(VOICE).filter(line => !line.startsWith('track_')).map(line => 'voice:' + line));
    }
  }
  /** Play a sample if it is loaded. Returns true if it played. */
  sample(name, { vol = 1, rate = 1, pan = 0, delay = 0, bus = null } = {}) {
    if (!this.ctx) return false;
    const buf = this.buffers.get(name); if (!buf) { this.load(name); return false; }
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = vol;
    let node = g;
    if (pan && this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); node = p; }
    s.connect(g); node.connect(bus || this.sfx); s.start(this.t + delay);
    return true;
  }

  /* ---------- synthesis helpers ---------- */
  tone({ type = 'sine', f = 440, f1 = null, dur = 0.15, vol = 0.2, attack = 0.005, delay = 0, pan = 0, curve = 'exp', bus = this.sfx }) {
    const c = this.ctx, t0 = this.t + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (f1 != null) { if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur); else o.frequency.linearRampToValueAtTime(f1, t0 + dur); }
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = g; if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); node = p; }
    o.connect(g); node.connect(bus); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  noise({ dur = 0.2, vol = 0.2, type = 'bandpass', f = 1000, f1 = null, q = 1, attack = 0.004, delay = 0, pan = 0, bus = this.sfx }) {
    const c = this.ctx, t0 = this.t + delay, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; s.loop = true; fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t0);
    if (f1 != null) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = g; if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); node = p; }
    s.connect(fl); fl.connect(g); node.connect(bus); s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.03);
  }
  arp(notes, { type = 'triangle', step = 0.07, dur = 0.14, vol = 0.16, delay = 0, pan = 0 } = {}) { notes.forEach((n, i) => this.tone({ type, f: NOTE(n), dur, vol, delay: delay + i * step, pan })); }

  /** Play a named effect: the generated sample if there is one, otherwise the synthesized version. */
  play(name, o = {}) {
    if (!this.ctx || this.muted || this.hushed) return;
    // per-sound cooldown so eight karts cannot stack the same effect in one frame
    const now = this.t, last = this.cool.get(name) ?? -Infinity, gap = o.gap ?? 0.04;
    if (now - last < gap) return; this.cool.set(name, now);
    const vol = o.vol ?? 1, pan = o.pan ?? 0;
    if (this.sample(name, { vol: vol * (o.sampleVol ?? .9) * (SAMPLE_TRIM[name] ?? 1), rate: o.rate ?? 1, pan })) return;
    const S = SYNTH[name]; if (S) S(this, vol, pan, o);
  }
  ui(kind) { this.play('ui_' + kind, { vol: 0.8 }); }

  /* ---------- announcer ---------- */
  say(line, { delay = 0, force = false } = {}) {
    if (!this.ctx || this.muted || this.hushed || !this.vol.sfx || (!VOICE[line] && !scriptFor(line))) return;
    if (!force && this.t - this.lastVoiceT < 1.2) return;
    const when = this.t + delay, request = ++this.voiceRequest, key = 'voice:' + line;
    this.lastVoiceT = when;
    const speak = buf => {
      if (!buf || request !== this.voiceRequest || this.muted || !this.vol.sfx || this.t > when + .4) return;
      const wait = Math.max(0, when - this.t);
      const start = this.t + wait;
      if (this.voice) {
        this.voice.g.gain.setTargetAtTime(0, start, .009);
        this.voice.source.stop(start + .04);
      }
      const source = this.ctx.createBufferSource(), g = this.ctx.createGain();
      source.buffer = buf; g.gain.value = 1.04; source.connect(g); g.connect(this.sfx);
      this.voice = { source, g };
      source.onended = () => {
        source.disconnect(); g.disconnect();
        if (this.voice?.source === source) this.voice = null;
      };
      source.start(start);
      this.duck(buf.duration + .18, .49, wait);
    };
    const recorded = () => {
      if (this.buffers.has(key)) speak(this.buffers.get(key));
      else this.load(key).then(speak);
    };
    // Never wait for a download on a timed cue. Keep the fallback warm in
    // case the device has neither the downloaded clip nor a matching voice.
    this.announcer.stop();
    const choose = () => {
      if (request !== this.voiceRequest || this.muted || !this.vol.sfx || this.asleep || this.t > when + .4) return;
      const clip = this.localized.decoded.get(line);
      if (clip) speak(clip);
      else if (!this.announcer.play(line, Math.max(0, when - this.t), this.vol.sfx, recorded)) recorded();
    };
    this.localized.preload(this.ctx, line);
    // Give the opening title and course introductions their existing lead-in
    // to finish decoding. The countdown always takes the immediate path.
    if (delay > .05 && this.localized.pending.has(line)) {
      this.load(key);
      this.announcer.timer = setTimeout(choose, (delay - .04) * 1000);
    } else choose();
  }

  /* ---------- continuous kart loops ---------- */
  _makeLoop(bus = this.motors) {
    const c = this.ctx, out = c.createGain(); out.gain.value = 0;
    // a stereo panner per loop: frame() parks each split-screen engine on its own side
    let panNode = null, tail = out;
    if (c.createStereoPanner) { panNode = c.createStereoPanner(); out.connect(panNode); tail = panNode; }
    tail.connect(bus);
    // engine: two detuned saws and a sub, through a low-pass that opens with revs, chopped by a "putt" tremolo
    const o1 = c.createOscillator(), o2 = c.createOscillator(), sub = c.createOscillator(), lp = c.createBiquadFilter(), eg = c.createGain(), trem = c.createOscillator(), tg = c.createGain();
    o1.type = 'sawtooth'; o2.type = 'sawtooth'; sub.type = 'square'; lp.type = 'lowpass'; lp.Q.value = 2.5; eg.gain.value = 0.5;
    trem.type = 'sawtooth'; tg.gain.value = 0.28; trem.connect(tg); tg.connect(eg.gain);
    const sg = c.createGain(); sg.gain.value = 0.5;
    o1.connect(lp); o2.connect(lp); sub.connect(sg); sg.connect(lp); lp.connect(eg); eg.connect(out);
    // tyres: band-passed noise for drifting; low rumble off the road; wind at speed; jet for boosts
    const mkNoise = (type, f, q) => { const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(bus); s.start(0, Math.random()); return { s, fl, g }; };
    const L = { out, panNode, o1, o2, sub, lp, trem, drift: mkNoise('bandpass', 2400, 5), rumble: mkNoise('lowpass', 220, 0.7), wind: mkNoise('highpass', 2600, 0.5), jet: mkNoise('bandpass', 700, 0.8), rev: 0 };
    for (const o of [o1, o2, sub, trem]) o.start();
    return L;
  }
  _killLoops(keep = 0, loops = this.loops) { for (const L of loops.splice(keep)) { for (const o of [L.o1, L.o2, L.sub, L.trem]) { try { o.stop(); } catch { /* already stopped */ } } for (const n of [L.drift, L.rumble, L.wind, L.jet]) { try { n.s.stop(); } catch { /* already stopped */ } n.g.disconnect(); } L.out.disconnect(); L.panNode?.disconnect(); } }

  // Replay one engine into the movie's own mix, without the results music,
  // the announcer, microphone input, or sounds from other screens.
  reelMotor(bus) {
    const loop = this._makeLoop(bus);
    return {
      drive: (dt, k) => this._driveLoop(loop, dt, k, false, false, .8, 0),
      stop: () => this._killLoops(0, [loop]),
    };
  }

  _driveLoop(L, dt, k, frozen, quiet, k1, pan) {
    const t = this.t;
    const sp = clamp(k.speed / k.baseTop, 0, 1.6), on = !quiet && k.rescueT <= 0;
    // revs chase speed, with a blip when revving on the grid and a lift in the air
    const target = frozen ? (k.revving ? 0.75 + Math.sin(t * 22) * 0.08 : 0.12) : clamp(sp * 0.85 + (k.grounded ? 0 : 0.18) + (k.boostT > 0 ? 0.2 : 0), 0.1, 1.5);
    L.rev += (target - L.rev) * Math.min(1, dt * 7);
    const f = 52 + L.rev * 150;
    L.o1.frequency.setTargetAtTime(f, t, 0.03); L.o2.frequency.setTargetAtTime(f * 1.008 + 1, t, 0.03); L.sub.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    L.trem.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    L.lp.frequency.setTargetAtTime(380 + L.rev * 1900, t, 0.05);
    L.out.gain.setTargetAtTime(on ? (0.085 + L.rev * 0.05) * k1 * (k.shrinkT > 0 ? 0.6 : 1) : 0, t, 0.06);
    if (k.shrinkT > 0) { L.o1.frequency.setTargetAtTime(f * 1.6, t, 0.03); L.o2.frequency.setTargetAtTime(f * 1.61, t, 0.03); }
    const drifting = on && k.drifting && k.grounded;
    L.drift.g.gain.setTargetAtTime(drifting ? (0.06 + k.driftTier * 0.02) * k1 : 0, t, 0.05);
    L.drift.fl.frequency.setTargetAtTime(2000 + k.driftTier * 700 + Math.sin(t * 30) * 150, t, 0.05);
    const off = on && k.grounded && k.starT <= 0 && (k.surface.offroad || k.surface.rumble > 0.3);   // starred: off-road is silent, like the road
    L.rumble.g.gain.setTargetAtTime(off ? 0.22 * clamp(sp, 0, 1) * k1 : 0, t, 0.08);
    L.wind.g.gain.setTargetAtTime(on ? 0.03 * clamp(sp - 0.5, 0, 1) * k1 : 0, t, 0.1);
    L.jet.g.gain.setTargetAtTime(on && (k.boostT > 0 || k.bulletT > 0) ? 0.16 * k1 : 0, t, 0.05);
    L.jet.fl.frequency.setTargetAtTime(600 + sp * 500, t, 0.1);
    if (L.panNode) L.panNode.pan.setTargetAtTime(pan, t, 0.05);
  }

  /** Per rendered frame during a race. */
  frame(dt, race, view) {
    // The track keeps rendering behind results. Do not rebuild the engines we just stopped.
    if (race.state === 'done' && !this.loops.length && !this.rivalPool) return;
    const players = audioDrivers(race), chapters = THEMES[this.baseMusicId]?.chapters;
    if (chapters && this.baseMusicId === race.track.id) {
      // Split screen has one soundtrack. Follow the furthest local racer and never rewind it.
      for (const k of players) {
        const chapter = Math.min(chapters.length - 1, k.lap - 1);
        this.scoreChapter = Math.max(this.scoreChapter, chapter);
      }
      const score = this.parkedSequence || this.seq;
      if (score?.chapters) score.requestedChapter = this.scoreChapter;
    }
    if (!this.ctx || this.hushed) return;
    const quiet = race.state === 'done' || this.pausedLoops;
    while (this.loops.length < players.length) this.loops.push(this._makeLoop());
    if (this.loops.length > players.length) this._killLoops(players.length);
    const n = Math.max(1, players.length), k1 = 1 / Math.sqrt(n);
    players.forEach((k, i) => this._driveLoop(this.loops[i], dt, k, race.frozen, quiet, k1, n === 1 ? 0 : (i % 2 ? .35 : -.35)));
    // hype-cycle star: while any local player is starred, the music IS the star theme (Mario Kart rules);
    // when it expires the track's own music comes back. Checked every frame, swapped only on the edge.
    const anyStar = race.state !== 'done' && players.some(k => k.starT > 0 && !k.finished);
    this.setStarTheme(anyStar);
    // Chapter scores keep the final-lap lift after the leading local racer finishes.
    const finalLap = chapters ? this.scoreChapter === chapters.length - 1 : race.laps > 1 && players.some(k => !k.finished && k.lap >= race.laps);
    const want = finalLap ? 1.1 : 1;
    if (!anyStar && want !== this.musicRate) this.setMusicRate(want);
    if (this.parkedSequence) this.parkedSequence.rate = want;
    this._updateRivals(dt, race, quiet, players);
    this._crowdTick(dt, race, players);
    void view;
  }
  stopLoops() { if (this.ctx) { this._killLoops(); this._killRivals(); } }

  /* ---------- rival engines (#149) ----------
     A fixed pool of two light engine voices, lent to the nearest rival karts
     and driven from the primary player's kart, so an approach from behind is
     heard before it is seen. Distance sets the volume, the rival's own speed
     sets the pitch, and its bearing sets the stereo pan. */
  _makeRivalVoice() {
    const c = this.ctx, out = c.createGain(); out.gain.value = 0;
    let panNode = null, tail = out;
    if (c.createStereoPanner) { panNode = c.createStereoPanner(); out.connect(panNode); tail = panNode; }
    tail.connect(this.motors);
    // the local engine recipe, minus the tyre, wind, and boost noise chains
    const o1 = c.createOscillator(), o2 = c.createOscillator(), sub = c.createOscillator(), lp = c.createBiquadFilter(), eg = c.createGain(), trem = c.createOscillator(), tg = c.createGain(), sg = c.createGain();
    o1.type = 'sawtooth'; o2.type = 'sawtooth'; sub.type = 'square'; lp.type = 'lowpass'; lp.Q.value = 2.5; eg.gain.value = 0.5;
    trem.type = 'sawtooth'; tg.gain.value = 0.28; trem.connect(tg); tg.connect(eg.gain);
    sg.gain.value = 0.5;
    o1.connect(lp); o2.connect(lp); sub.connect(sg); sg.connect(lp); lp.connect(eg); eg.connect(out);
    for (const o of [o1, o2, sub, trem]) o.start();
    return { out, panNode, o1, o2, sub, lp, trem, rev: 0, kart: null, arm: 0, coolUntil: 0 };
  }
  _killRivals() {
    if (!this.rivalPool) return;
    for (const V of this.rivalPool) { for (const o of [V.o1, V.o2, V.sub, V.trem]) { try { o.stop(); } catch { /* already stopped */ } } V.out.disconnect(); V.panNode?.disconnect(); }
    this.rivalPool = null;
  }
  _updateRivals(dt, race, quiet, players) {
    const me = players[0];
    if (!me) { this._killRivals(); return; }
    if (!this.rivalPool) this.rivalPool = [this._makeRivalVoice(), this._makeRivalVoice()];
    const t = this.t, sy = Math.sin(me.yaw), cy = Math.cos(me.yaw), near = [];
    for (const k of race.karts) {
      if (players.includes(k) || k.finished || k.rescueT > 0) continue;
      const dx = k.x - me.x, dz = k.z - me.z, d = Math.hypot(dx, dz);
      if (d > 46) continue;
      // fwd > 0: the rival is ahead of me; side > 0: on my right
      near.push({ k, d, fwd: dx * sy + dz * cy, side: dz * sy - dx * cy });
    }
    near.sort((a, b) => a.d - b.d);
    for (let i = 0; i < this.rivalPool.length; i++) {
      const V = this.rivalPool[i], C = near[i];
      if (!C || quiet) { V.out.gain.setTargetAtTime(0, t, 0.09); V.kart = null; V.arm = 0; continue; }
      const k = C.k;
      if (V.kart !== k) { V.kart = k; V.arm = 0; }
      const sp = clamp(k.speed / k.baseTop, 0, 1.6);
      const target = race.frozen ? 0.12 : clamp(sp * 0.85 + (k.grounded ? 0 : 0.18) + (k.boostT > 0 ? 0.2 : 0), 0.1, 1.5);
      V.rev += (target - V.rev) * Math.min(1, dt * 7);
      const f = (52 + V.rev * 150) * 0.94;   // a shade under the local pitch recipe, so a rival never phases as my own engine
      V.o1.frequency.setTargetAtTime(f, t, 0.03); V.o2.frequency.setTargetAtTime(f * 1.008 + 1, t, 0.03);
      V.sub.frequency.setTargetAtTime(f * 0.5, t, 0.03); V.trem.frequency.setTargetAtTime(f * 0.5, t, 0.03);
      V.lp.frequency.setTargetAtTime(380 + V.rev * 1900, t, 0.05);
      const att = Math.pow(clamp(1 - C.d / 42, 0, 1), 1.5);
      V.out.gain.setTargetAtTime(att * (0.045 + Math.min(V.rev, 1.2) * 0.07) * (k.shrinkT > 0 ? 0.6 : 1), t, 0.07);
      if (V.panNode) V.panNode.pan.setTargetAtTime(clamp(C.side / Math.max(10, C.d), -1, 1), t, 0.05);
      // a pass-by: the rival crosses from clearly behind to clearly ahead (or the reverse, as I pass them)
      if (V.arm === -1 && C.fwd > 2.5) { if (t >= V.coolUntil) { this._whoosh(C, 1); V.coolUntil = t + 1; } V.arm = 1; }
      else if (V.arm === 1 && C.fwd < -2.5) { if (t >= V.coolUntil) { this._whoosh(C, -1); V.coolUntil = t + 1; } V.arm = -1; }
      else if (V.arm === 0) V.arm = C.fwd < -2.5 ? -1 : C.fwd > 2.5 ? 1 : 0;
    }
  }
  /** The air a passing kart pushes past the listener: a band sweep, rising as
      they come through, falling as they drop behind. */
  _whoosh(C, dir) {
    this.noise({ dur: 0.38, vol: 0.22 * clamp(1 - C.d / 25, 0.3, 1), type: 'bandpass', f: dir > 0 ? 600 : 2400, f1: dir > 0 ? 2400 : 600, q: 1.1, pan: clamp(C.side / Math.max(8, C.d), -1, 1) });
  }

  /* ---------- crowd (#148) ----------
     One loop of the crowd sample under a low-pass, gain-driven. In a race it
     follows the local players' distance to the start/finish line (the
     grandstands live there), builds through the final lap, and jumps on line
     crossings and finishes; on the results and podium screens it settles to
     a low bed. It routes through the sfx bus, so the mute and the sfx volume
     apply as they do to every other effect. */
  _crowdBed() {
    const B = this.crowd || (this.crowd = { gain: null, excite: 0 });
    if (!this.ctx || B.gain) return B;
    const buf = this.buffers.get('crowd');
    if (!buf) { this.load('crowd'); return B; }
    const c = this.ctx, src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 850;
    const g = c.createGain(); g.gain.value = 0;
    src.connect(fl); fl.connect(g); g.connect(this.sfx);
    src.start(0, buf.duration > 0.2 ? Math.random() * (buf.duration - 0.1) : 0);
    B.gain = g;
    return B;
  }
  _crowdMode(mode) {
    this.crowdModeWanted = mode;
    if (mode === 'off' && !this.crowd?.gain) return;
    this.crowdDuck = false;   // a pause in some earlier race must not mute this one
    if (!this.ctx) return;
    const B = this._crowdBed();
    if (!B.gain) { this.load('crowd').then(buf => { if (buf && this.crowdModeWanted === mode && !this.pausedLoops) this._crowdMode(mode); }); return; }
    if (mode === 'ambient') B.gain.gain.setTargetAtTime(0.15, this.t, 0.9);
    else if (mode === 'off') B.gain.gain.setTargetAtTime(0, this.t, 0.4);
    if (mode !== 'race') B.excite = 0;
  }
  _exciteCrowd(v) { const B = this.crowd || (this.crowd = { gain: null, excite: 0 }); B.excite = Math.min(1, B.excite + v); }
  _crowdTick(dt, race, players) {
    // A session built before the first unlock never delivered its start
    // event (event() drops everything pre-context), so if a live race is
    // running and no mode was ever set, engage the crowd from here.
    if (this.crowdModeWanted === undefined && race.state !== 'done' && players.length) this._crowdMode('race');
    if (this.crowdModeWanted === 'off') return;
    const B = this._crowdBed(); if (!B.gain) return;
    if (this.crowdDuck) { B.gain.gain.setTargetAtTime(0, this.t, 0.12); return; }
    if ((this.crowdModeWanted || 'off') !== 'race') return;   // ambient and off levels are held by _crowdMode
    B.excite = Math.max(0, B.excite - dt * 0.3);
    const L = race.track.length, lines = race.track.lapLines; let prox = 0, runIn = 0;
    for (const p of players) {
      const d = lines ? Math.min(Math.abs(p.raceDistance), Math.abs(race.distance - p.s)) : Math.min(p.s, L - p.s);
      prox = Math.max(prox, clamp(1 - d / 48, 0, 1));
      const runInStart = lines?.at(-2) ?? 0, runInEnd = lines?.at(-1) ?? L;
      if (!p.finished && race.laps > 1 && p.lap >= race.laps) runIn = Math.max(runIn, 0.1 + 0.2 * clamp((p.s - runInStart) / (runInEnd - runInStart), 0, 1));
    }
    const t = this.t, wander = 0.92 + 0.08 * Math.sin(t * 0.6) * Math.sin(t * 0.23 + 1.7);
    let target = clamp((0.36 * prox * prox + runIn + B.excite * 0.45) * wander, 0, 0.8);
    if (race.frozen) target *= 0.55;   // on the grid and in the flyover the crowd is there, not yet loud
    B.gain.gain.setTargetAtTime(target, t, 0.3);
  }

  /* ---------- events from the game ---------- */
  routeCue(name, [x, , width], players) {
    const parts = ROUTE_CUE_SOUNDS[name];
    if (!parts || this.ctx?.state !== 'running' || this.muted || !this.vol.sfx || this.pausedLoops) return false;
    if (!this.routeBus) {
      this.routeBus = this.ctx.createGain(); this.routeBus.connect(this.sfx);
    }
    const pan = (x * 2 + width - 1) * .7, scale = 1 / Math.sqrt(players);
    for (const { noise, ...part } of parts) {
      const options = { ...part, vol: part.vol * scale, pan, bus: this.routeBus };
      if (noise) this.noise(options); else this.tone(options);
    }
    return true;
  }

  stopRouteCues() {
    const bus = this.routeBus;
    if (!bus) return;
    this.routeBus = null;
    // Fade this bus permanently so already-scheduled notes stay silent after resuming.
    bus.gain.setTargetAtTime(0, this.t, .006);
    setTimeout(() => bus.disconnect(), 50);
  }

  kartEvent(e, kart, local) {
    if (!this.ctx) return;
    local ||= onDisplay(kart);
    const v = local ? 1 : this._nearness(kart); if (v <= 0.02) return;
    // A pass on the finishing step can queue 'first_place' just before 'finish'.
    if ((e.type === 'rankUp' || e.type === 'rankDown') && kart.finished && kart.race.net) return;
    switch (e.type) {
      case 'coin': if (local) this.play('coin', { rate: 1 + Math.min(kart.coins, 10) * 0.02 }); break;
      case 'hop': if (local) this.play('hop', { vol: 0.6 }); break;
      case 'land': if (local && e.data > 5) { this.play('land', { vol: clamp(e.data / 18, 0.3, 1) }); if (e.data > 12) this.play('thud', { vol: clamp((e.data - 10) / 10, 0.3, 0.8) }); } break;
      case 'driftTier': if (local && e.data > 0) this.play('tier' + e.data); break;
      case 'miniTurbo': this.play('miniturbo', { vol: v, rate: 0.9 + e.data * 0.1 }); if (local) this.play('mt_pop' + clamp(e.data, 1, 3)); break;
      case 'boost': if (e.data !== 'mini') this.play('boost', { vol: v * (e.data === 'draft' ? .6 : .9), rate: e.data === 'draft' ? 1.2 : 1 }); break;
      case 'trick': if (local) this.play('trick'); break;
      case 'rocketStart': if (local) { this.say(e.data >= 1 ? 'rocket_start' : 'nice_start'); } break;
      case 'burnout': if (local) this.play('burnout'); break;
      case 'hit': this.play(e.data.kind === 'tumble' ? 'hit_big' : e.data.kind === 'zap' ? 'zap' : 'hit', { vol: v }); if (local) { this.play('spin', { vol: 0.7 }); this.play('thud', { vol: e.data.kind === 'tumble' ? 1 : 0.7 }); this.duck(e.data.kind === 'tumble' ? 0.7 : 0.45); } break;
      case 'wall': this.play('wall', { vol: v * clamp(e.data.v / 14, 0.3, 1) }); break;
      case 'bump': this.play('bump', { vol: v * clamp(e.data.v / 10, 0.3, 1) }); break;
      case 'roulette': if (local) this.play('roulette'); break;
      case 'itemReady': if (local) this.play('item_ready'); break;
      case 'itemUse': if (!['boost', 'boost3', 'golden'].includes(e.data)) this.play(USE_SOUND[e.data] || 'item_use', { vol: v }); break;
      case 'shieldBlock': this.play('block', { vol: v }); break;
      case 'dodged': if (local) this.play('block', { vol: .72, rate: 1.22 }); break;
      case 'incoming': if (local) this.play('warning', { gap: 0.8 }); break;
      case 'rescue': if (local) this.play('rescue'); break;
      case 'inked': if (local) this.play('ink'); break;
      case 'robbed': if (local) this.play('steal'); break;
      case 'lap': if (local) { if (e.data === kart.race.laps && kart.race.laps > 1) { this._exciteCrowd(0.55); this.play('crowd', { vol: 0.55, gap: 0.6 }); } else if (e.data > 1) this._exciteCrowd(0.3); if (e.data > 1 && e.data <= kart.race.laps) { if (e.data === kart.race.laps) { this.play('final_sting'); this.say('final_lap', { force: true, delay: 0.35 }); } else this.play('lap'); } } break;
      case 'finish': if (local) {
        const podium = !kart.race.net && kart.race.mode !== 'timetrial' && e.data <= 3;
        this.play('line'); this.play(podium ? 'finish_good' : 'finish');
        this.say(podium && e.data === 1 ? 'winner' : 'finish', { force: true, delay: .4 });
        this._exciteCrowd(1); this.play('crowd', { vol: podium ? .85 : .6, gap: .6 });
      } break;
      case 'rankUp': if (local && kart.race.mode !== 'timetrial' && kart.race.time > 4) { this.play(e.data === 1 ? 'rank_first' : 'rank_up', { vol: e.data === 1 ? 0.8 : 0.5 }); if (e.data === 1) this.say('first_place'); } break;
      case 'rankDown': if (local && kart.race.mode !== 'timetrial' && kart.race.time > 4) this.play('rank_down', { vol: 0.4 }); break;
    }
  }
  raceEvent(e, race) {
    if (!this.ctx) return;
    switch (e.type) {
      case 'count': this.play('count', { gap: 0.3 }); this.say('count_' + e.data, { force: true }); break;
      case 'go': this.play('go'); this.say('go', { force: true }); this.play('crowd', { vol: 0.5 }); break;
      case 'boxBreak': this.play('item_box', { vol: driver(e.data.kart) ? 1 : this._nearness(e.data.kart) * 0.7 }); break;
      case 'kartHit': // the item's owner hears the connection land — before this, a hit was silent for the player who caused it
        if (driver(e.data.by)) this.play('hitmark', { vol: driver(e.data.victim) ? 0.5 : 0.9, gap: 0.1 });
        break;
      case 'blueHit': this.play('explosion', { vol: this._nearPoint(race, e.data.x, e.data.z, 90) }); break;
      case 'explosion': this.play('explosion', { vol: this._nearPoint(race, e.data.x, e.data.z, 90) }); break;
      case 'lightning': this.play('lightning'); break;
      case 'shock': this.play('shock', { vol: this._nearPoint(race, e.data.x, e.data.z, 70) }); break;
      case 'ink': this.play('ink', { vol: 0.6 }); break;
      case 'blueArrive': if (driver(e.data.target)) this.play('warning', { rate: 1.3, gap: 0.5 }); break;
      case 'blueStrike': if (driver(e.data.target)) this.play('warning', { rate: 1.7, gap: 0.25 }); break;
      case 'finish': this._exciteCrowd(0.15); break;   // every kart home stirs the grandstand a little
      case 'shotBounce': this.play('bounce', { vol: this._nearPoint(race, e.data.x, e.data.z, 40) * 0.6 }); break;
    }
  }
  event(name, data) {
    if (name === 'introStart' || name === 'countdownStart') this._raceSounds(data?.id);
    if (!this.ctx) return;
    if (name === 'pause' || name === 'resume') {
      this._pauseMix(name === 'pause');
      if (this.pausedLoops) this.play('ui_back');
    } else if (name === 'results') {
      this.stopLoops(); this.setMusicRate(1);
      if (data === 1) this.say('you_win', { delay: .3 });
      this._crowdMode('ambient');
    } else if (name === 'podium') {
      this.play('finish_good'); this.say(data === 1 ? 'champion' : 'cup_over', { force: true, delay: .5 }); this._crowdMode('ambient');
    } else if (name === 'introStart' || name === 'countdownStart') {
      if (name === 'introStart') this.stopLoops();
      this._pauseMix(false); this._crowdMode('race');
    }
  }
  _pauseMix(paused) {
    this.pausedLoops = paused; this.crowdDuck = paused;
    if (paused) this.announcer.stop();
    if (paused) this.stopRouteCues();
    if (paused && this.crowd?.gain) this.crowd.gain.gain.setTargetAtTime(0, this.t, .08);
    // Race.frame() stops entirely in the pause menu; fade all ongoing engines and tyres here.
    this.motors.gain.setTargetAtTime(paused ? 0 : .72, this.t, .035);
    this.setVolumes(this.vol.music, this.vol.sfx);
  }
  racerPicked(r) { this.play('ui_select'); void r; }
  _nearness(kart) { const race = kart.race; return this._nearPoint(race, kart.x, kart.z, 45); }
  _nearPoint(race, x, z, range) { let best = 1e9; for (const p of audioDrivers(race)) best = Math.min(best, Math.hypot(p.x - x, p.z - z)); return clamp(1 - best / range, 0, 1); }

  /* ---------- music ---------- */
  /** The star theme takes the music over while a local player is starred, and hands it back after.
      Called every frame from frame(); converges from any state, so a race that ends mid-star (the
      game calls music('results') itself) or a pause can never leave the wrong theme playing. (#134) */
  setStarTheme(on) {
    this.starOn = on;
    if (!this.ctx) return;
    const want = on ? 'star' : this.baseMusicId;
    if (want && want !== this.musicId) this._requestMusic(want);
  }
  /** Ask for a theme (a track id, 'menu', 'results', or 'star' via setStarTheme).
      The request is remembered even before the audio context exists. */
  music(id) {
    if (id === 'menu') {
      this.pendingTrack = null;
      this.stopLoops();   // a paused race can leave its motors and the rival voices' karts behind
      if (this.ctx) this._pauseMix(false);
      this._crowdMode('off');
    }
    if (id && id !== 'star') this.baseMusicId = id;   // the music the race/menu asked for; the star theme borrows the slot, it does not replace this (#134)
    const restart = !!THEMES[id]?.chapters;
    if (restart) this.scoreChapter = 0;
    this._requestMusic(id, restart);
  }
  _requestMusic(id, restart = false) {
    this.musicId = id;
    if (!this.ctx) { this.pendingMusic = id; return; }
    this._play(id, restart);
  }
  _play(id, restart = false) {
    if (id === this.playingId && !restart) return;
    this.playingId = id; this.musicRate = 1;
    const gen = ++this.musicGen, t = this.t;
    if (this.ctx.state === 'suspended' && !this.asleep) this.ctx.resume?.().catch(() => {});
    clearTimeout(this.musicWatchdog);
    if (id === 'star' && this.seq?.chapters) {
      this.parkedSequence = this.seq;
      this.seq.setParked(true);
    } else this.seq?.stop();
    this.seq = null;
    if (this.parkedSequence && id !== 'star') {
      const parked = this.parkedSequence;
      this.parkedSequence = null;
      if (id === parked.id && !restart) {
        this.seq = parked; this.musicRate = parked.rate;
        parked.setParked(false);
        return;
      }
      parked.stop();
    }
    if (this.musicNode) {
      const old = this.musicNode;
      old.g.gain.cancelScheduledValues(t); old.g.gain.setTargetAtTime(0, t, .065);
      if (id === 'star' && old.id === this.baseMusicId) this.parkedTheme = old;
      else old.s.stop(t + .4);
      this.musicNode = null;
    }
    if (this.parkedTheme) {
      const parked = this.parkedTheme;
      if (id === parked.id) {
        this.parkedTheme = null; this.musicNode = parked;
        parked.g.gain.cancelScheduledValues(t); parked.g.gain.setTargetAtTime(1, t, .065);
        this.setMusicRate(1); return;
      }
      if (id !== 'star') { parked.s.stop(t + .4); this.parkedTheme = null; }
    }
    if (!id) return;
    const url = MUSIC[id];
    const startSeq = () => {
      if (this.seq || this.musicNode || gen !== this.musicGen) return;
      this.seq = id === 'star' ? new StarSequencer(this) : new Sequencer(this, id, this.scoreChapter);
      this.seq.rate = this.musicRate; this.seq.start();
    };
    if (!url) { startSeq(); return; }
    const key = 'music:' + id;
    const startBuf = buf => {
      if (gen !== this.musicGen) return;
      clearTimeout(this.musicWatchdog);
      this.seq?.stop(); this.seq = null;
      this._loopMusic(buf, id);
    };
    if (this.buffers.has(key)) { startBuf(this.buffers.get(key)); return; }
    // Cached files start directly. If the network stalls, the in-browser band takes over.
    if (!onDevice) this.musicWatchdog = setTimeout(startSeq, 1200);
    if (!this.loading.has(key)) {
      const pending = fetch(url).then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.arrayBuffer(); })
        .then(bytes => this.ctx.decodeAudioData(bytes)).then(buf => {
          // The older recordings have free-time endings. Fold their heads into their tails
          // once; the audio clock can now own the seam at any playback speed, even in a stalled tab.
          if (!THEMES[id]) this._prepareSeam(buf);
          return buf;
        }).finally(() => this.loading.delete(key));
      this.loading.set(key, pending);
    }
    this.loading.get(key).then(buf => {
      if (gen !== this.musicGen) return;
      for (const k of this.buffers.keys()) if (k.startsWith('music:') && k !== 'music:menu') this.buffers.delete(k);
      this.buffers.set(key, buf); startBuf(buf);
    }).catch(() => { if (gen === this.musicGen) { clearTimeout(this.musicWatchdog); startSeq(); } });
  }
  _prepareSeam(buf) {
    const frames = Math.min(Math.round(buf.sampleRate * 1.2), Math.floor(buf.length / 4));
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const data = buf.getChannelData(ch), tail = buf.length - frames;
      for (let i = 0; i < frames; i++) {
        const fade = i / frames;
        data[tail + i] = data[tail + i] * (1 - fade) + data[i] * fade;
      }
    }
  }
  _loopMusic(buf, id) {
    const c = this.ctx, t = this.t, s = c.createBufferSource(), g = c.createGain();
    s.buffer = buf; s.loop = true;
    s.loopStart = THEMES[id] ? 0 : Math.min(1.2, buf.duration / 4);
    s.playbackRate.value = this.musicRate;
    g.gain.setValueAtTime(0, t); g.gain.setTargetAtTime(1, t, .055);
    s.connect(g); g.connect(this.mus); s.onended = () => { s.disconnect(); g.disconnect(); };
    this.musicNode = { id, s, g }; s.start(t);
  }
  setMusicRate(rate) {
    this.musicRate = rate;
    if (this.musicNode) this.musicNode.s.playbackRate.setTargetAtTime(rate, this.t, .22);
    if (this.seq) this.seq.rate = rate;
  }
}

const USE_SOUND = { leak: 'leak', pinkslip: 'lob', subpoena: 'serve', subpoena3: 'serve', tweet: 'tweet', antitrust: 'siren', star: 'star', crash: 'lightning', pr: 'shock', smear: 'ink', insider: 'ghost', bailout: 'rocket', dividend: 'coin' };

/* Synthesized versions of every effect, used until a generated sample exists (and as a fallback offline). */
const SYNTH = {
  ui_move: a => a.tone({ type: 'triangle', f: 660, f1: 880, dur: 0.06, vol: 0.12 }),
  // Short, then long. The two reeds bend together like a toy horn.
  ui_honk: (a, v) => {
    for (const [delay, dur] of [[0, .22], [.19, .43]]) {
      for (const f of [392, 494]) {
        a.tone({ type:'triangle', f, f1:f * .91, dur, delay, attack:.016, vol:.22 * v });
        a.tone({ type:'square', f, f1:f * .91, dur, delay, attack:.016, vol:.045 * v });
      }
    }
  },
  ui_select: a => { a.tone({ type: 'triangle', f: 660, dur: 0.08, vol: 0.16 }); a.tone({ type: 'triangle', f: 990, dur: 0.14, vol: 0.16, delay: 0.07 }); },
  // checker wipe: a rising rush as the tiles flip in, a softer falling one as they flip away
  wipe_cover: a => { a.noise({ dur: 0.32, vol: 0.13, type: 'bandpass', f: 500, f1: 3200, q: 1.2, attack: 0.05 }); a.tone({ type: 'triangle', f: 220, f1: 520, dur: 0.28, vol: 0.05, attack: 0.04 }); },
  wipe_reveal: a => a.noise({ dur: 0.36, vol: 0.09, type: 'bandpass', f: 3000, f1: 700, q: 1, attack: 0.03 }),
  ui_back: a => a.tone({ type: 'triangle', f: 520, f1: 330, dur: 0.12, vol: 0.14 }),
  ui_start: a => a.arp([72, 76, 79, 84], { step: 0.06, dur: 0.2, vol: 0.18 }),
  coin: (a, v, p, o) => { const r = o.rate || 1; a.tone({ type: 'square', f: 988 * r, dur: 0.07, vol: 0.1 * v }); a.tone({ type: 'square', f: 1319 * r, dur: 0.22, vol: 0.1 * v, delay: 0.07 }); },
  hop: (a, v) => a.tone({ type: 'sine', f: 300, f1: 620, dur: 0.1, vol: 0.14 * v }),
  land: (a, v) => { a.tone({ type: 'sine', f: 150, f1: 50, dur: 0.16, vol: 0.4 * v }); a.noise({ dur: 0.1, vol: 0.15 * v, type: 'lowpass', f: 900, f1: 200 }); },
  tier1: a => a.tone({ type: 'square', f: 880, f1: 1320, dur: 0.1, vol: 0.09 }),
  tier2: a => a.tone({ type: 'square', f: 1100, f1: 1760, dur: 0.11, vol: 0.1 }),
  tier3: a => { a.tone({ type: 'square', f: 1320, f1: 2200, dur: 0.12, vol: 0.11 }); a.tone({ type: 'square', f: 1760, f1: 2640, dur: 0.12, vol: 0.08, delay: 0.05 }); },
  miniturbo: (a, v) => { a.noise({ dur: 0.35, vol: 0.2 * v, type: 'bandpass', f: 500, f1: 3500, q: 1.5 }); a.tone({ type: 'sawtooth', f: 220, f1: 880, dur: 0.25, vol: 0.1 * v }); },
  boost: (a, v) => { a.noise({ dur: 0.7, vol: 0.3 * v, type: 'bandpass', f: 300, f1: 4200, q: 1.2 }); a.tone({ type: 'sawtooth', f: 160, f1: 720, dur: 0.45, vol: 0.14 * v }); },
  trick: a => a.arp([76, 81, 88], { type: 'square', step: 0.05, dur: 0.1, vol: 0.09 }),
  burnout: a => a.noise({ dur: 0.8, vol: 0.25, type: 'bandpass', f: 1400, f1: 500, q: 3 }),
  hit: (a, v) => { a.tone({ type: 'square', f: 420, f1: 90, dur: 0.3, vol: 0.2 * v }); a.noise({ dur: 0.2, vol: 0.3 * v, type: 'lowpass', f: 2400, f1: 300 }); },
  hit_big: (a, v) => { a.tone({ type: 'sawtooth', f: 300, f1: 40, dur: 0.6, vol: 0.25 * v }); a.noise({ dur: 0.5, vol: 0.4 * v, type: 'lowpass', f: 3000, f1: 150 }); },
  spin: a => { for (let i = 0; i < 4; i++) a.tone({ type: 'triangle', f: 900 - i * 120, f1: 500 - i * 60, dur: 0.16, vol: 0.08, delay: i * 0.17 }); },
  zap: (a, v) => a.noise({ dur: 0.25, vol: 0.3 * v, type: 'highpass', f: 3000, q: 4 }),
  wall: (a, v) => { a.noise({ dur: 0.14, vol: 0.35 * v, type: 'bandpass', f: 900, q: 2 }); a.tone({ type: 'square', f: 130, f1: 60, dur: 0.12, vol: 0.2 * v }); },
  bump: (a, v) => a.tone({ type: 'sine', f: 240, f1: 90, dur: 0.12, vol: 0.3 * v }),
  roulette: a => { for (let i = 0; i < 12; i++) a.tone({ type: 'square', f: 700 + (i % 4) * 160, dur: 0.05, vol: 0.06, delay: i * 0.09 }); },
  item_box: (a, v) => { a.noise({ dur: 0.18, vol: 0.2 * v, type: 'highpass', f: 4000 }); a.arp([84, 88, 91, 96], { step: 0.035, dur: 0.12, vol: 0.1 * v }); },
  item_ready: a => a.arp([79, 84, 91], { type: 'square', step: 0.06, dur: 0.16, vol: 0.11 }),
  item_use: (a, v) => a.noise({ dur: 0.25, vol: 0.2 * v, type: 'bandpass', f: 800, f1: 2600, q: 2 }),
  drop: (a, v) => a.tone({ type: 'sine', f: 520, f1: 180, dur: 0.2, vol: 0.2 * v }),
  throw: (a, v) => a.noise({ dur: 0.3, vol: 0.25 * v, type: 'bandpass', f: 600, f1: 3000, q: 2.5 }),
  leak: (a, v) => { a.noise({ dur: 0.22, vol: 0.3 * v, type: 'lowpass', f: 900, f1: 240, q: 2 }); a.tone({ type: 'sine', f: 300, f1: 90, dur: 0.18, vol: 0.2 * v }); a.noise({ dur: 0.12, vol: 0.14 * v, type: 'bandpass', f: 2400, f1: 3600, q: 3, delay: 0.05 }); },
  serve: (a, v) => { a.noise({ dur: 0.28, vol: 0.26 * v, type: 'bandpass', f: 900, f1: 3800, q: 2 }); a.tone({ type: 'square', f: 190, f1: 70, dur: 0.09, vol: 0.16 * v, delay: 0.16 }); },
  lob: (a, v) => { a.tone({ type: 'sine', f: 500, f1: 1250, dur: 0.3, vol: 0.13 * v }); a.noise({ dur: 0.2, vol: 0.12 * v, type: 'bandpass', f: 700, f1: 2400, q: 2.5 }); },
  hitmark: (a, v) => { a.tone({ type: 'square', f: 1560, dur: 0.06, vol: 0.13 * v }); a.tone({ type: 'square', f: 2090, dur: 0.1, vol: 0.11 * v, delay: 0.05 }); },
  tweet: (a, v) => { for (let i = 0; i < 3; i++) a.tone({ type: 'sine', f: 2200 + i * 300, f1: 3000 + i * 300, dur: 0.07, vol: 0.12 * v, delay: i * 0.08 }); },
  siren: (a, v) => { for (let i = 0; i < 4; i++) a.tone({ type: 'sawtooth', f: i % 2 ? 620 : 880, dur: 0.16, vol: 0.12 * v, delay: i * 0.16 }); },
  star: a => a.arp([72, 76, 79, 84, 88, 91, 96], { type: 'square', step: 0.05, dur: 0.12, vol: 0.1 }),
  lightning: a => { a.noise({ dur: 0.7, vol: 0.5, type: 'lowpass', f: 6000, f1: 200 }); a.tone({ type: 'sawtooth', f: 90, f1: 30, dur: 0.8, vol: 0.3 }); },
  shock: (a, v) => { a.tone({ type: 'sawtooth', f: 180, f1: 700, dur: 0.3, vol: 0.25 * v }); a.noise({ dur: 0.35, vol: 0.25 * v, type: 'bandpass', f: 1200, f1: 300, q: 1 }); },
  explosion: (a, v) => { a.noise({ dur: 0.9, vol: 0.6 * v, type: 'lowpass', f: 2600, f1: 80 }); a.tone({ type: 'sine', f: 110, f1: 30, dur: 0.7, vol: 0.5 * v }); },
  ink: (a, v) => a.noise({ dur: 0.3, vol: 0.3 * v, type: 'lowpass', f: 1200, f1: 200, q: 3 }),
  ghost: a => a.tone({ type: 'sine', f: 400, f1: 900, dur: 0.5, vol: 0.15, curve: 'lin' }),
  rocket: a => { a.noise({ dur: 1.2, vol: 0.35, type: 'bandpass', f: 200, f1: 2600, q: 0.8 }); a.tone({ type: 'sawtooth', f: 80, f1: 400, dur: 1.0, vol: 0.2 }); },
  steal: a => a.arp([84, 79, 76, 72], { step: 0.06, dur: 0.12, vol: 0.12 }),
  block: (a, v) => a.tone({ type: 'square', f: 1400, f1: 700, dur: 0.12, vol: 0.14 * v }),
  bounce: (a, v) => a.tone({ type: 'sine', f: 500, f1: 800, dur: 0.07, vol: 0.14 * v }),
  warning: (a, v, p, o) => { const r = o.rate || 1; for (let i = 0; i < 3; i++) a.tone({ type: 'square', f: 1250 * r, dur: 0.08, vol: 0.12, delay: i * 0.16 }); },
  rescue: a => a.tone({ type: 'triangle', f: 700, f1: 200, dur: 0.6, vol: 0.16, curve: 'lin' }),
  count: a => a.tone({ type: 'square', f: 440, dur: 0.22, vol: 0.2 }),
  go: a => { a.tone({ type: 'square', f: 880, dur: 0.6, vol: 0.22 }); a.tone({ type: 'square', f: 1320, dur: 0.6, vol: 0.12 }); },
  lap: a => a.arp([79, 84, 88], { type: 'square', step: 0.08, dur: 0.18, vol: 0.12 }),
  finish: a => a.arp([72, 76, 79, 84], { type: 'square', step: 0.11, dur: 0.3, vol: 0.14 }),
  finish_good: a => a.arp([72, 76, 79, 84, 88, 91, 96], { type: 'square', step: 0.09, dur: 0.34, vol: 0.14 }),
  rank_up: a => a.tone({ type: 'triangle', f: 700, f1: 1100, dur: 0.1, vol: 0.14 }),
  // into the lead: the overtake blip, then a bright fifth on top
  rank_first: a => { a.tone({ type: 'triangle', f: 700, f1: 1100, dur: 0.1, vol: 0.14 }); a.tone({ type: 'square', f: NOTE(88), dur: 0.16, vol: 0.07, delay: 0.08 }); a.tone({ type: 'square', f: NOTE(95), dur: 0.24, vol: 0.06, delay: 0.15 }); },
  // mini-turbo release, layered over the sample: each tier hits harder. Blue is a tight thump; orange adds a rising
  // saw; purple adds a bright crack and a sparkle on top, so a held drift pays out a sound worth waiting for.
  mt_pop1: a => { a.tone({ type: 'sine', f: 180, f1: 70, dur: 0.12, vol: 0.22 }); a.noise({ dur: 0.08, vol: 0.12, type: 'highpass', f: 2600 }); },
  mt_pop2: a => { a.tone({ type: 'sine', f: 160, f1: 55, dur: 0.18, vol: 0.28 }); a.tone({ type: 'sawtooth', f: 260, f1: 1040, dur: 0.22, vol: 0.06 }); a.noise({ dur: 0.12, vol: 0.16, type: 'highpass', f: 2200 }); },
  mt_pop3: a => { a.tone({ type: 'sine', f: 150, f1: 45, dur: 0.24, vol: 0.32 }); a.tone({ type: 'sawtooth', f: 300, f1: 1500, dur: 0.26, vol: 0.07 }); a.noise({ dur: 0.16, vol: 0.22, type: 'bandpass', f: 5200, q: 0.8 }); a.arp([96, 100, 103], { type: 'square', step: 0.045, dur: 0.1, vol: 0.05, delay: 0.06 }); },
  // weight under a hit or a heavy landing: a low body thump and a mid knock that small speakers can still carry
  thud: (a, v) => { a.tone({ type: 'sine', f: 110, f1: 38, dur: 0.28, vol: 0.45 * v }); a.tone({ type: 'triangle', f: 240, f1: 120, dur: 0.09, vol: 0.18 * v }); },
  // the final lap: a rising brass-like sting, louder and longer than a lap tick
  final_sting: a => { a.arp([67, 72, 76], { type: 'sawtooth', step: 0.09, dur: 0.14, vol: 0.07 }); a.tone({ type: 'sawtooth', f: NOTE(79), dur: 0.55, vol: 0.08, delay: 0.27 }); a.tone({ type: 'square', f: NOTE(84), dur: 0.55, vol: 0.05, delay: 0.27 }); a.noise({ dur: 0.5, vol: 0.06, type: 'highpass', f: 6000, delay: 0.27 }); },
  // crossing the line: a cymbal splash over a boom
  line: a => { a.noise({ dur: 0.9, vol: 0.16, type: 'highpass', f: 5000, attack: 0.003 }); a.tone({ type: 'sine', f: 90, f1: 40, dur: 0.5, vol: 0.35 }); },
  rank_down: a => a.tone({ type: 'triangle', f: 600, f1: 380, dur: 0.12, vol: 0.12 }),
};

/* Apple Park's live score and the offline versions of the recorded Offshore Cup scores
   (tools/score-offshore.mjs). */
const THEMES = {
  'apple-park': {
    bpm: 132, root: 50, prog: [0, 5, 7, 5], minor: false,
    // Plaza and visitor center: a bright plucked hook and a round, bouncing bass.
    leadWave: 'triangle', leadCut: 3100, leadVol: .12, leadLength: .92,
    bassWave: 'triangle', bassVol: .23, bassCut: 850, padVol: .055,
    kick: [0, 3, 4], kickVol: .38, snareVol: .12, hatOdd: .065,
    lead: [7, null, 11, 9, null, 7, 4, null, 12, null, 9, 7, 5, null, 9, null,
           7, null, 11, 9, null, 7, 2, 4, 12, 9, 5, null, 4, 5, 7, null],
    bass: [0, null, 7, 12, 0, null, 7, null],
    chapters: [null, {
      // Office and keynote: clipped square lead, short chord stabs, and syncopated bass.
      leadWave: 'square', leadCut: 1680, leadVol: .078, leadLength: .55,
      bassWave: 'sawtooth', bassVol: .19, bassCut: 470,
      padWave: 'square', padVol: .032, padCut: 1200, padLength: 2.2,
      kick: [0, 2, 5, 6], kickVol: .43, snareVol: .15, hatEven: .032, hatOdd: .092,
      lead: [7, null, 11, 9, null, 7, 4, 7, 12, null, 9, 7, 5, 7, 9, null,
             7, null, 11, 9, null, 7, 2, 4, 12, 9, 5, null, 4, 5, 7, 9],
      bass: [0, 12, null, 7, 0, 12, 7, null],
    }, {
      // Solar roof: the hook opens out into two registers over a full dance beat.
      leadWave: 'sawtooth', leadCut: 2900, leadVol: .09, leadOctaveVol: .048,
      bassWave: 'sawtooth', bassVol: .23, bassCut: 750,
      padWave: 'sawtooth', padVol: .052, padCut: 1450,
      kick: [0, 2, 4, 6], kickVol: .47, snareVol: .19, hatEven: .05, hatOdd: .11,
      lead: [7, null, 11, 9, null, 7, 4, 7, 12, null, 9, 7, 5, 9, 12, null,
             7, null, 11, 9, null, 7, 14, 16, 12, 9, 5, null, 16, 14, 12, 9],
      bass: [0, 12, 0, 7, 0, 12, 7, 12],
    }],
  },
  /* Davos: mock-heroic alpine fanfare — brass-ish saw lead, oom-pah bass. */
  'davos': {
    bpm: 118, root: 50, prog: [0, 7, 5, 4], minor: false,
    leadWave: 'sawtooth', leadCut: 1800, leadVol: 0.07, padVol: 0.045,
    lead: [12, null, 7, null, 4, 7, 12, null, 16, null, 12, null, 9, null, 7, null, 12, null, 11, null, 9, null, 7, null, 9, null, 7, null, 4, null, 2, null],
    bass: [0, null, 7, null, 0, null, 7, null],
  },
  /* Boring Tunnel: subterranean techno — four-on-the-floor, driving octave
     bass, a sparse two-note drone for a lead, no pad. The tunnel is bare. */
  'boring-tunnel': {
    bpm: 134, root: 45, prog: [0, 0, 3, 5], minor: true,
    leadWave: 'square', leadCut: 1400, leadVol: 0.05, bassCut: 500, padVol: 0,
    kick: [0, 2, 4, 6], kickVol: 0.55, snareVol: 0.18, hatEven: 0.03, hatOdd: 0.09,
    lead: [12, null, null, null, null, null, 12, null, null, null, null, null, null, null, 15, null, null, null, null, null, null, null, 12, null, null, null, null, null, 10, null, null, null],
    bass: [0, 0, 12, 0, 0, 0, 12, 0],
  },
  /* International Waters: a rolling sea-shanty — fife-like triangle lead that
     never sits still, bom-bom bass, everything bouncing. */
  'international-waters': {
    bpm: 138, root: 48, prog: [0, 5, 7, 5], minor: false,
    leadWave: 'triangle', leadCut: 3200, leadVol: 0.075, snareVol: 0.16, padVol: 0.04,
    lead: [7, 12, 11, 12, 16, null, 14, null, 12, 9, 7, 9, 12, null, 7, null, 7, 12, 11, 12, 19, null, 16, null, 14, 12, 11, 9, 7, null, null, null],
    bass: [0, null, 7, null, 0, null, 7, null],
  },
  /* WeWork Memorial: elevator bossa-funk for a dead office — soft triangle
     everything, syncopated bass, no snare, the kick turned down. Smooth. */
  'wework-memorial': {
    bpm: 102, root: 50, prog: [0, 5, 7, 9], minor: false,
    leadWave: 'triangle', leadCut: 1600, leadVol: 0.06, bassWave: 'triangle', bassVol: 0.16,
    kickVol: 0.3, snare: [], hatEven: 0.02, hatOdd: 0.035, padVol: 0.05,
    lead: [12, null, null, 11, null, null, 9, null, 12, null, null, 14, null, null, 12, null, 9, null, null, 11, null, null, 12, null, 16, null, null, 14, null, null, 12, null],
    bass: [0, null, 7, null, null, 10, null, 7],
  },
  /* No 'star' entry here: the invincibility-star theme is the dedicated
     StarSequencer below (#134), reached via music('star'). */
};

/** Tiny procedural band, used for any track or menu without generated music (and when offline). */
class Sequencer {
  constructor(audio, id, chapter = 0) {
    this.a = audio; this.id = id; this.rate = 1; this.step = 0; this.timer = null; this.next = 0;
    const rng = makeRng(hashString(id || 'menu') + 3);
    this.bpm = id === 'menu' ? 112 : 126 + Math.floor(rng() * 5) * 6;
    this.root = 45 + Math.floor(rng() * 7);                                  // bass root (MIDI)
    const progs = [[0, 5, 3, 7], [0, 3, 5, 7], [0, 7, 5, 3], [0, 5, 7, 5], [0, 8, 3, 10]];
    this.prog = progs[Math.floor(rng() * progs.length)];
    this.minor = rng() < 0.4;
    const scale = this.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
    const lead = Array.from({ length: 32 }, (_, i) => (rng() < (i % 4 === 0 ? 0.9 : 0.5) ? scale[Math.floor(rng() * scale.length)] + (rng() < 0.3 ? 12 : 0) : null));
    const bass = Array.from({ length: 8 }, (_, i) => (i % 2 === 0 || rng() < 0.5 ? (rng() < 0.25 ? 12 : rng() < 0.2 ? 7 : 0) : null));
    // an authored theme replaces the dice: its own hook, tempo, and band
    const theme = THEMES[id];
    if (theme) {
      this.bpm = theme.bpm; this.root = theme.root; this.prog = theme.prog; this.minor = !!theme.minor;
    }
    const arrangement = {
      lead, leadWave: 'square', leadVol: .055, leadCut: 2600, leadLength: .85,
      bass, bassWave: 'sawtooth', bassVol: .2, bassCut: 700,
      padWave: 'triangle', padVol: .05, padCut: 2400, padLength: 7,
      kick: [0, 4], kickVol: .5, snare: [2, 6], snareVol: .22,
      hatEven: .04, hatOdd: .07,
      ...theme,
    };
    this.out = audio.mus;
    if (theme?.chapters) {
      this.chapters = theme.chapters.map(part => ({ ...arrangement, ...part }));
      this.chapter = this.requestedChapter = chapter;
      this.out = audio.ctx.createGain(); this.out.connect(audio.mus);
    }
    this.arrangement = this.chapters ? this.chapters[chapter] : arrangement;
  }
  start() { this.next = this.a.t + 0.1; this.tick(); }
  stop() {
    clearTimeout(this.timer); this.stopped = true;
    if (this.chapters) this.setParked(true);
  }
  setParked(parked) {
    this.parked = parked;
    this.out.gain.cancelScheduledValues(this.a.t);
    this.out.gain.setTargetAtTime(parked ? 0 : 1, this.a.t, .035);
    if (!parked) { clearTimeout(this.timer); this.tick(); }
  }
  tick() {
    if (this.stopped) return;
    const a = this.a, c = a.ctx, spb = 60 / (this.bpm * this.rate) / 2;   // eighth notes
    if (this.next < c.currentTime) { const missed = Math.ceil((c.currentTime - this.next) / spb); this.step += missed; this.next += missed * spb; }
    while (!this.parked && this.next < c.currentTime + 0.25) {
      const s = this.step, bar = Math.floor(s / 8) % 4, beat = s % 8, t = this.next, root = this.root + this.prog[bar];
      if (beat === 0 && this.chapter !== this.requestedChapter) {
        this.chapter = this.requestedChapter;
        this.arrangement = this.chapters[this.chapter];
      }
      const p = this.arrangement;
      const voice = (type, f, dur, vol, cut) => { const o = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter(); o.type = type; o.frequency.value = f; fl.type = 'lowpass'; fl.frequency.value = cut; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(fl); fl.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur + 0.02); };
      const nz = (dur, vol, type, f) => { const src = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); src.buffer = a.noiseBuf; fl.type = type; fl.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); src.connect(fl); fl.connect(g); g.connect(this.out); src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02); };
      const b = p.bass[beat]; if (b != null) voice(p.bassWave, NOTE(root - 12 + b), spb * 0.9, p.bassVol, p.bassCut);
      if (p.kick.includes(beat)) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); g.gain.setValueAtTime(p.kickVol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16); o.connect(g); g.connect(this.out); o.start(t); o.stop(t + 0.2); }
      if (p.snare.includes(beat)) nz(0.12, p.snareVol, 'bandpass', 1900);
      nz(0.03, beat % 2 ? p.hatOdd : p.hatEven, 'highpass', 7000);
      if (beat === 0 && p.padVol > 0) for (const iv of this.minor ? [0, 3, 7] : [0, 4, 7]) voice(p.padWave, NOTE(root + 12 + iv), spb * p.padLength, p.padVol, p.padCut);
      const l = p.lead[s % 32];
      if (l != null) {
        voice(p.leadWave, NOTE(this.root + 24 + l), spb * p.leadLength, p.leadVol, p.leadCut);
        if (p.leadOctaveVol) voice('triangle', NOTE(this.root + 12 + l), spb * .85, p.leadOctaveVol, 2600);
      }
      this.next += spb; this.step++;
    }
    this.timer = setTimeout(() => this.tick(), 60);
  }
}

/** The hype-cycle star theme: a relentless two-bar arpeggio loop that takes the music over while a
    local player is starred, Mario Kart style. Fixed tempo (the final-lap rate lift does not apply),
    seamless by construction, and it stops the moment it is swapped out — notes already scheduled are
    sixteenths, so the handover rings out in under a tenth of a second. */
class StarSequencer {
  constructor(audio) {
    this.a = audio; this.rate = 1; this.step = 0; this.timer = null; this.next = 0;
    this.bpm = 172;
    // I–V–vi–IV in C, as MIDI roots; the arpeggio walks each chord up two octaves and back down
    this.chords = [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]];
    this.arp = [0, 1, 2, 3, 2, 1];   // chord tones + the octave, indexed into an extended tone list
  }
  start() { this.next = this.a.t + 0.06; this.tick(); }
  stop() { clearTimeout(this.timer); this.stopped = true; }
  tick() {
    if (this.stopped) return;
    const a = this.a, c = a.ctx, s16 = 60 / this.bpm / 4;   // sixteenth notes
    if (this.next < c.currentTime) { const missed = Math.ceil((c.currentTime - this.next) / s16); this.step += missed; this.next += missed * s16; }
    while (this.next < c.currentTime + 0.25) {
      const s = this.step, bar = Math.floor(s / 16) % 4, six = s % 16, t = this.next;
      const voice = (type, f, dur, vol, cut) => { const o = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter(); o.type = type; o.frequency.value = f; fl.type = 'lowpass'; fl.frequency.value = cut; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(fl); fl.connect(g); g.connect(a.mus); o.start(t); o.stop(t + dur + 0.02); };
      const nz = (dur, vol, type, f) => { const src = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); src.buffer = a.noiseBuf; fl.type = type; fl.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); src.connect(fl); fl.connect(g); g.connect(a.mus); src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02); };
      const chord = this.chords[bar], tones = [chord[0], chord[1], chord[2], chord[0] + 12];
      voice('square', NOTE(tones[this.arp[six % 6]] + 12), s16 * 0.95, 0.075, 3200);
      if (six % 2 === 0) voice('sawtooth', NOTE(chord[0] - 12), s16 * 1.7, 0.16, 800);            // bass, eighth notes
      if (six % 8 === 4) nz(0.1, 0.16, 'bandpass', 1900);                                       // backbeat
      nz(0.03, six % 2 ? 0.05 : 0.028, 'highpass', 7500);                                       // hats
      if (six === 0) voice('triangle', NOTE(chord[2] + 24), s16 * 3, 0.05, 4000);                // bar sparkle
      this.next += s16; this.step++;
    }
    this.timer = setTimeout(() => this.tick(), 60);
  }
}
