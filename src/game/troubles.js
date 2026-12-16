/* What can go wrong with the picture, told to the tally (docs/problems.md): the drawing surface taken away and whether it
   came back, a shader this device would not build, a texture or model that did not load. Also the numbers of memory that
   a page can have, for the trail. */
import * as THREE from 'three';
import { track, missingFile } from '../core/tally.js';
import { measureWith } from '../core/flight.js';

const GONE_MS = 10000;   // a drawing surface that has not come back by then is not coming

export function watchPicture(app, canvas) {
  const { renderer } = app.gfx, racing = () => ({ racing: !!app.session && !app.attract, track: app.attract ? undefined : app.session?.config.trackId, quality: app.gfx.qualityName });
  let lostAt = 0, gone = 0;
  canvas.addEventListener('webglcontextlost', () => {
    lostAt = Date.now(); track('gl_lost', racing());
    clearTimeout(gone); gone = setTimeout(() => { if (!document.hidden) track('gl_gone', racing()); }, GONE_MS);
  });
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
