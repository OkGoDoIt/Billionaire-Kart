/* Pacing the work of repainting pictures and sending them to the graphics card.

   Both happen on the page's own thread. Sending one 2048-pixel sign sheet takes 2 to 20 ms on a fast laptop and
   several times that on a phone, and three.js does it in the middle of the first frame that draws with the
   texture. A track that repaints six sheets when the lap changes used to stall that one frame for all six.

   While a race is running (pace(true)), a canvas texture marked with `needsUpdate = true` waits here instead and
   is sent at the top of a frame, about one sheet's worth of pixels a frame, in the order asked. A canvas
   texture's first upload is never held back, and nothing waits while a scene is being built or the screen is
   covered. later(fn) does the same for the painting itself: one job a frame. send(texture) is for an image file
   that has just arrived: one a frame, because the browser takes the first image of a frame in a millisecond or
   two and makes every other one in that frame wait about 20 ms. */
import * as THREE from 'three';

const FRAME_PIXELS = 2048 * 2048;
const mark = Object.getOwnPropertyDescriptor(THREE.Texture.prototype, 'needsUpdate').set;
const jobs = [];             // paint jobs waiting, oldest first
const images = [];           // image textures waiting for their first upload, oldest first
const waiting = new Set();   // canvas textures waiting to be sent again, oldest first
const early = new Set();     // textures sent here before anything had drawn them; see sendNow()
let pacing = false;

Object.defineProperty(THREE.CanvasTexture.prototype, 'needsUpdate', {
  configurable: true,
  set(value) { if (value === true && pacing && this.version > 0) waiting.add(this); else mark.call(this, value); },
});

/** Run a repaint now, or in its turn (one a frame) while a race is running. */
export function later(paint) { if (pacing) jobs.push(paint); else paint(); }

/** An image texture's picture has arrived: upload it now, or in its turn (one a frame) while a race is running. */
export function send(tex) { if (pacing) images.push(tex); else mark.call(tex, true); }

/** Start pacing (a race is on screen), or stop (it is being torn down: repaints still waiting are dropped with it,
    and textures still waiting are marked as usual, in case something else shows them later). */
export function pace(on) {
  pacing = on;
  if (on) return;
  jobs.length = 0;
  for (const tex of images.splice(0)) mark.call(tex, true);
  for (const tex of waiting) mark.call(tex, true);
  waiting.clear();
  for (const tex of early) tex.dispose();
  early.clear();
}

/* Send a texture to the graphics card now, in view or not, so it is not left for the middle of the first frame
   that draws with it (where several can land together). One that nothing has drawn yet may never be drawn: a
   track with no hoardings still paints their banner, and a second horizon may never be swapped in. Tearing the
   race down frees what it finds in the scene, which would miss those, so they are remembered and freed when
   pacing stops. Freeing one that is still in use is harmless: it is sent again the next time it is drawn. */
function sendNow(renderer, tex) {
  const p = renderer.properties;
  if (!(p.has(tex) && p.get(tex).__webglTexture)) early.add(tex);
  mark.call(tex, true);
  renderer.initTexture(tex);
}

/** Do one frame's share. Called at the top of every frame. */
export function drain(renderer) {
  if (jobs.length) jobs.shift()();
  if (images.length) sendNow(renderer, images.shift());
  let pixels = 0;
  for (const tex of waiting) {
    const image = tex.image, n = image ? image.width * image.height : 0;
    if (pixels && pixels + n > FRAME_PIXELS) break;
    waiting.delete(tex); pixels += n;
    sendNow(renderer, tex);
  }
}
