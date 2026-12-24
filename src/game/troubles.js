/* What can go wrong with the picture, told to the tally (docs/problems.md): the drawing surface taken away and whether it
   came back, a shader this device would not build, a texture or model that did not load. Also the numbers of memory that
   a page can have, for the trail. */
import * as THREE from 'three';
import { track, missingFile, monitorFrames } from '../core/tally.js';
import { measureWith, step } from '../core/flight.js';
import P from '../platform/platform.js';

const GONE_MS = 10000;   // report a long interruption even if the picture eventually returns

export function watchPicture(app, canvas) {
  const { renderer } = app.gfx, racing = () => ({ racing: !!app.session && !app.attract, track: app.attract ? undefined : app.session?.config.trackId, quality: app.gfx.qualityName });
  let lostAt = 0, gone = 0, failed = [];
  canvas.addEventListener('webglcontextlost', () => {
    failed.forEach(clearTimeout); failed = [];
    lostAt = Date.now(); track('gl_lost', racing());
    if (!app.session?.net) app._pauseRacing();
    if (app.attract && app.session?.def.thumb) app.gfx.preview(app.session.def.thumb);
    clearTimeout(gone); gone = setTimeout(() => { if (!document.hidden) track('gl_gone', racing()); }, GONE_MS);
  }, { capture: true });   // take the counts before Gfx releases the old context’s resources
  canvas.addEventListener('webglcontextrestored', () => { clearTimeout(gone); track('gl_back', { ms: Date.now() - lostAt }); });
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    if (gl.isContextLost()) return;   // nothing builds on a surface that is gone
    const log = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].filter(Boolean).join(' | ').trim();
    console.error('shader:', log);
    const said = { ...racing(), message: log.slice(0, 600) || 'no word from the driver', where: (/#define SHADER_TYPE (\S+)/.exec(gl.getShaderSource(fragment) || '') || [])[1] };
    // When the driver has just given up, whatever is being built fails a moment before the page hears that the picture is lost
    failed.push(setTimeout(() => track('shader_fail', said), 1000));
  };
  THREE.DefaultLoadingManager.onError = url => missingFile(url, 'loader');
  measureWith(() => {
    const { memory, programs } = renderer.info, heap = performance.memory?.usedJSHeapSize;   // (the heap: Chrome and its relatives only)
    return { geometries: memory.geometries, textures: memory.textures, shaders: programs?.length, heap: heap ? Math.round(heap / 1048576) : undefined };
  });
  let timer;
  monitorFrames(active => {
    if (active === !!app.meter) return;
    if (active) {
      const meter = app.meter = app.gfx.meter = new FrameMeter();
      const sample = () => {
        if (document.hidden) return;
        try { P.frameSample(meter.sample(app)); } catch { /* diagnostics must never interrupt play */ }
      };
      sample();
      timer = setInterval(sample, 1000);
    } else {
      clearInterval(timer);
      app.meter = app.gfx.meter = null;
      P.frameSample({ reset: true });
    }
  });
}

// All per-frame work is local arithmetic. Send one small summary to the app each second.
// The frame gap includes time outside JavaScript. Drawing measures the CPU side of WebGL.
class FrameMeter {
  constructor() {
    this.since = performance.now();
    this.last = this.since;
    this.reset();
  }
  reset() {
    this.frames = this.gap = this.work = this.draw = this.menu = this.build = 0;
  }
  frame(start, end) {
    this.frames++;
    this.gap = Math.max(this.gap, end - this.last);
    this.last = end;
    this.work = Math.max(this.work, end - start);
  }
  sample(app) {
    const now = performance.now(), g = app.gfx, info = g.renderer.info;
    const summary = {
      span: Math.round(now - this.since), frames: this.frames, gap: Math.round(this.gap),
      idle: Math.round(now - this.last),
      work: Math.round(this.work), draw: Math.round(this.draw), menu: Math.round(this.menu), build_ms: Math.round(this.build),
      scene: g.contextLost ? 'lost' : g.restoring ? 'restoring' : app.staging ? 'loading' :
        app.attract ? 'demo' : app.session ? 'race' : app.showroom ? 'showroom' : 'menu',
      quality: g.qualityName, calls: info.render.calls, triangles: info.render.triangles,
      textures: info.memory.textures, geometries: info.memory.geometries, shaders: info.programs?.length,
      width: g.canvas.width, height: g.canvas.height,
    };
    this.since = now;
    this.reset();
    return summary;
  }
}

const watched = new WeakSet();
/** Observe the existing connection and staging events. No change to the wire or to the code that decides a race. */
export function watchOnline(online) {
  const { room, conn, you } = online;
  const race = room.race;
  step('race', { track: race.trackId, online: true, humans: race.slots.filter(s => s.member).length, tv: !race.slots.some(s => s.member === you) || undefined });
  if (!conn || watched.has(conn)) return;
  watched.add(conn);
  let lost = 0;
  conn.on('close', ({ code, clean, timeout }) => {
    if (online.conn !== conn || !online.raceVisible()) return;
    lost = Date.now();
    track('online_lost', { racing: true, state: online.room.phase, code_no: code, clean, timeout });
  });
  conn.on('welcome', () => {
    if (lost && online.conn === conn) track('online_back', { after: (Date.now() - lost) / 1000, racing: online.inRace() });
    lost = 0;
  });
}
