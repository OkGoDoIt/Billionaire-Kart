'use strict';
/* Smoke mode (architecture 10.3, 12 E2): `--smoke` starts the app with a hidden window on the bundled copy, waits
   for the game's app.ready and a rendered frame, prints one line of JSON, and exits 0; on any failure, or after the
   timeout, it prints the reason and exits 1. CI runs the real packaged app this way on Windows and Linux.

     <app> --smoke [--smoke=<absolute path>.json] [--smoke-timeout=<seconds>]
       (with a path, the line is also written there, and the captured window next to it as <path>.png)
     on macOS add -ApplePersistenceIgnoreState YES: after a run that was cut off, macOS otherwise asks whether to
       reopen windows, and the run waits for an answer until it times out
     --smoke-race           then also drive a lap's first seconds on the autopilot, with a picture of it as <path>.race.png
     env BK_SOFTWARE_GL=1   software rendering (Mesa in the Snap, SwiftShader elsewhere) for machines without a GPU

   It is honoured in packaged builds on purpose (the review's one exception, 10.3): it can only force the bundled
   origin, it never widens the allow-list, and it runs on a throwaway profile and save folder, so the player's own
   save, window size, and cookies are never touched. The parsing below is plain Node and unit-tested. */

const DEFAULT_TIMEOUT_S = 120;

/* -> null (not a smoke run) or { out, timeoutMs, softwareGl }. Anything malformed is ignored, not guessed. */
function smokeOptions(argv, env = {}) {
  if (!Array.isArray(argv)) return null;
  const arg = name => argv.find(a => typeof a === 'string' && (a === '--' + name || a.startsWith('--' + name + '=')));
  const smoke = arg('smoke');
  if (!smoke) return null;
  const val = smoke.includes('=') ? smoke.slice(smoke.indexOf('=') + 1) : '';
  const abs = /^(\/|[A-Za-z]:[\\/])/.test(val);
  const out = val && abs && /\.json$/i.test(val) && val.length < 1000 && !val.includes('\0') ? val : null;
  const t = arg('smoke-timeout');
  const secs = t ? Number(t.slice(t.indexOf('=') + 1)) : NaN;
  const timeoutMs = (Number.isInteger(secs) && secs >= 5 && secs <= 900 ? secs : DEFAULT_TIMEOUT_S) * 1000;
  return { out, timeoutMs, softwareGl: env.BK_SOFTWARE_GL === '1', ...(argv.includes('--smoke-race') && { race: true }) };
}

/* The command-line switches for software rendering (the same set tools/boot-check.mjs uses in CI). */
const SOFTWARE_GL = [['use-angle', 'swiftshader'], ['enable-unsafe-swiftshader'], ['ignore-gpu-blocklist']];

/* Runs inside the page after app.ready: the renderer string, and whether frames are being drawn. */
const PAGE_CHECK = `(async () => {
  if (window.BKShell?.store === 'snap') {
    if (window.require || window.process || window.BKShell.caps.includes('updates')) return { error: 'unexpected Snap renderer privileges' };
  }
  const r = window.BK && window.BK.gfx && window.BK.gfx.renderer;
  if (!r) return { error: 'no renderer on window.BK' };
  const gl = r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  const t1 = performance.now();   // the title is drawn; its loading screen fades out next
  while (document.getElementById('boot') && performance.now() - t1 < 10000) await new Promise(res => setTimeout(res, 100));
  const before = r.info.render.frame;
  const t0 = performance.now();
  while (r.info.render.frame <= before && performance.now() - t0 < 10000) await new Promise(res => requestAnimationFrame(res));
  // On Mesa the GPU can still be presenting the loading screen several frames after the page removed it.
  if (window.BKShell?.store === 'snap') for (let i = 0; i < 5; i++) await new Promise(res => requestAnimationFrame(res));
  return { renderer, frames: r.info.render.frame, drawing: r.info.render.frame > before, webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext };
})()`;

/* A race on the autopilot, as tools/boot-check.mjs starts one, and how far it has come. */
const RACE = '/?track=silicon-valley&r=elon&auto=1&intro=0&seed=4&laps=1', RACE_S = 5;
const RACE_CHECK = `(() => { const r = window.BK && window.BK.race; return r ? { time: r.time, frames: window.BK.gfx.renderer.info.render.frame, at: performance.now() } : null; })()`;

/* Whether a captured picture has more than one colour (a black or blank window fails). `bitmap` is BGRA. */
function hasPicture(bitmap) {
  if (!bitmap || bitmap.length < 8) return false;
  const seen = new Set();
  const step = Math.max(4, Math.floor(bitmap.length / 4 / 4000) * 4);
  for (let i = 0; i + 2 < bitmap.length; i += step) {
    seen.add((bitmap[i] >> 3) << 10 | (bitmap[i + 1] >> 3) << 5 | (bitmap[i + 2] >> 3));
    if (seen.size > 8) return true;
  }
  return false;
}

/* One smoke run. `report(obj, code)` prints and exits. Call the on* hooks from main.js. */
class Smoke {
  constructor({ opts, build, version, os, arch, report, log = () => {}, now = Date.now }) {
    Object.assign(this, { opts, build, version, os, arch, report, log, now });
    this.t0 = now();
    this.errors = [];
    this.over = false;
    this.timer = setTimeout(() => this.fail(`timeout: ${this.stage} after ${Math.round(opts.timeoutMs / 1000)} s`), opts.timeoutMs);
    this.stage = 'no app.ready';
  }

  attach(win) { this.win = win; }

  /* Anything that means the copy in the app is broken. */
  problem(what) { if (!this.over && this.errors.length < 20) this.errors.push(String(what).slice(0, 300)); }
  onConsole(level, message, source) { if (level === 'error' || level === 3) this.problem(`console: ${message}${source ? ' (' + source + ')' : ''}`); }
  on404(p) { this.problem('missing file: ' + p); }
  onFailLoad(code, url) { this.fail(`load failed ${code} ${url}`); }
  onGone(reason) { this.fail('renderer gone: ' + reason); }
  onBootFailed(reason) { this.fail('the game did not start: ' + (reason || 'bootFailed')); }

  async onReady() {
    if (this.over || this.readyAt) return;
    this.readyAt = this.now();
    this.stage = 'no frame drawn';
    try {
      const wc = this.win.webContents;
      const r = await wc.executeJavaScript(PAGE_CHECK, true);
      if (r && r.error) return this.fail(r.error);
      if (!r || !r.drawing) return this.fail('no frame drawn after app.ready');
      this.stage = 'no picture';
      const img = await wc.capturePage();
      const size = img.getSize();
      if (!hasPicture(img.toBitmap())) return this.fail(`the window is blank (${size.width}x${size.height})`);
      if (this.opts.out) { try { require('node:fs').writeFileSync(this.opts.out.replace(/\.json$/i, '.png'), img.toPNG()); } catch { /* the line still says it all */ } }
      if (this.errors.length) return this.fail(this.errors[0]);
      const race = this.opts.race ? await this.race(wc) : undefined;
      if (this.over) return;
      if (this.errors.length) return this.fail(this.errors[0]);
      this.finish({ ok: true, renderer: r.renderer, webgl2: r.webgl2, frames: r.frames, size: `${size.width}x${size.height}`, readyMs: this.readyAt - this.t0, race });
    } catch (e) { this.fail('check failed: ' + (e && e.message || e)); }
  }

  /* Until the race's own clock says five seconds; the run's timeout ends it otherwise. A frame a second is enough: what is
     asked is whether a race runs here at all. */
  async race(wc) {
    this.stage = 'no race';
    await wc.loadURL(new URL(wc.getURL()).href.replace(/^(bkapp:\/\/game).*/, '$1') + RACE);
    let first = null, now = null;
    while (!this.over && !(now && now.time > RACE_S)) {
      await new Promise(done => setTimeout(done, 500));
      now = await wc.executeJavaScript(RACE_CHECK, true).catch(() => null);
      if (now && now.time > 0 && !first) first = now;
    }
    if (this.over) return null;
    const img = await wc.capturePage();
    if (!hasPicture(img.toBitmap())) throw new Error('the race is blank');
    if (this.opts.out) { try { require('node:fs').writeFileSync(this.opts.out.replace(/\.json$/i, '.race.png'), img.toPNG()); } catch { /* as above */ } }
    return { seconds: Math.round(now.time * 10) / 10, fps: first && now.at > first.at ? Math.round((now.frames - first.frames) / (now.at - first.at) * 10000) / 10 : null };
  }

  fail(reason) { this.finish({ ok: false, reason: String(reason).slice(0, 500), errors: this.errors.length ? this.errors : undefined }); }

  finish(result) {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.timer);
    const line = { ok: result.ok, build: this.build || null, renderer: result.renderer ?? null, ms: this.now() - this.t0, ...result,
      version: this.version, os: this.os, arch: this.arch, mode: 'bundled', softwareGl: this.opts.softwareGl };
    this.report(line, result.ok ? 0 : 1);
  }
}

module.exports = { smokeOptions, Smoke, hasPicture, SOFTWARE_GL, PAGE_CHECK, DEFAULT_TIMEOUT_S };
