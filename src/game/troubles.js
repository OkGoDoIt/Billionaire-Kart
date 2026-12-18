/* What can go wrong with the picture, told to the tally (docs/problems.md): the drawing surface taken away and whether it
   came back, a shader this device would not build, a texture or model that did not load. Also the numbers of memory that
   a page can have, for the trail. */
import * as THREE from 'three';
import { track, missingFile } from '../core/tally.js';
import { measureWith, step } from '../core/flight.js';

const GONE_MS = 10000;   // report a long interruption even if the picture eventually returns

export function watchPicture(app, canvas) {
  const { renderer } = app.gfx, racing = () => ({ racing: !!app.session && !app.attract, track: app.attract ? undefined : app.session?.config.trackId, quality: app.gfx.qualityName });
  let lostAt = 0, gone = 0;
  canvas.addEventListener('webglcontextlost', () => {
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
    track('shader_fail', { ...racing(), message: log.slice(0, 600) || 'no word from the driver', where: (/#define SHADER_NAME (\S+)/.exec(gl.getShaderSource(fragment) || '') || [])[1] });
  };
  THREE.DefaultLoadingManager.onError = url => missingFile(url, 'loader');
  measureWith(() => {
    const { memory, programs } = renderer.info, heap = performance.memory?.usedJSHeapSize;   // (the heap: Chrome and its relatives only)
    return { geometries: memory.geometries, textures: memory.textures, shaders: programs?.length, heap: heap ? Math.round(heap / 1048576) : undefined };
  });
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
  conn.on('close', () => {
    if (online.conn !== conn || online.bye || online.updating || !online.inRace() || document.hidden) return;
    lost = Date.now();
    track('online_lost', { racing: true, state: online.room?.phase });
  });
  conn.on('welcome', () => {
    if (lost && online.conn === conn) track('online_back', { after: Math.round((Date.now() - lost) / 1000), racing: online.inRace() });
    lost = 0;
  });
}
