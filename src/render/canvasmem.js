/* Canvas memory. Safari on iPhone and iPad caps the TOTAL backing-store memory of every canvas on the page
   ("Total canvas memory use exceeds the maximum limit") and paints any canvas made past the cap blank. Tracks draw
   their signs and surfaces onto canvases, and several props keep those textures in module caches, so without help
   every track visited in a session stays alive: a four-race cup passes the cap and later textures come up blank.

   releaseCanvases(root) runs when a race is torn down. Every texture under `root` gives up its copy on the graphics
   card (three.js never frees one by itself, so each race used to leave about thirty behind, its backdrop among
   them); one that is used again is simply sent again. Each large canvas texture also gets a bitmap copy and the
   canvas shrinks to 1x1. A bitmap is not canvas memory. If anything reads the
   texture's image again (a cached texture reused by a later race, or the renderer re-uploading after a lost
   context) the canvas grows back and the bitmap is drawn onto it first, so nothing is ever blank. */
const KEYS = ['map', 'emissiveMap', 'alphaMap', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'lightMap', 'displacementMap', 'specularMap', 'gradientMap'];
const states = new WeakMap();   // Source -> { canvas, w, h, bmp, released }

/** Every texture that the materials under `root` draw with. */
export function sceneTextures(root) {
  const out = new Set();
  const add = t => { if (t && t.isTexture) out.add(t); };
  root.traverse(o => {
    for (const m of [].concat(o.material || [])) {
      for (const k of KEYS) add(m[k]);
      if (m.uniforms) for (const u of Object.values(m.uniforms)) add(u?.value);
    }
  });
  return out;
}

function restore(st) {
  const { canvas, w, h, bmp } = st;
  st.released = false;
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  if (bmp && g) g.drawImage(bmp, 0, 0);
}

function install(src, st) {
  Object.defineProperty(src, 'data', {
    configurable: true, enumerable: true,
    get() { if (st.released) restore(st); return st.canvas; },
    set(v) { Object.defineProperty(src, 'data', { value: v, writable: true, configurable: true, enumerable: true }); states.delete(src); st.bmp?.close?.(); },
  });
}

/* `texs`: every texture that shows one picture (a texture and its clones share a Source, and one copy on the
   graphics card). The card's copy goes only when all of them are disposed, so they are handled together. */
async function release(texs, minPx) {
  const src = texs[0].source;
  // Relinquish GPU memory even if the browser cannot allocate a bitmap under pressure.
  for (const tex of texs) if (!tex.isRenderTargetTexture) tex.dispose();
  const known = states.get(src);
  if (src.painted || known?.released) return;   // reading src.data would repaint or restore it
  const c = src.data;
  if (!known && (typeof HTMLCanvasElement === 'undefined' || !(c instanceof HTMLCanvasElement) || c.width * c.height < minPx)) return;
  let bmp;
  try { bmp = await createImageBitmap(c); }
  catch { return; }   // keep the original and move on to the next picture
  if (states.get(src) !== known || known?.released || src.data !== c) { bmp.close?.(); return; }
  const st = known || { canvas: c };
  st.w = c.width; st.h = c.height;
  st.bmp?.close?.(); st.bmp = bmp;
  c.width = 1; c.height = 1;
  st.released = true;
  if (!known) { states.set(src, st); install(src, st); }
}

let sending = false;
/** The canvas of `tex` shows what draw(g, w, h) paints and nothing else, so it can go once the graphics card has the
    picture (sendAndLetGo): a canvas takes twice its pixels in Safari, beside the copy on the card. It is painted again when
    it has to be sent again. Whoever else reads the image may be about to paint on it, so from then on the canvas stays. */
export function canGo(tex, draw) {
  const src = tex.source, w = src.data.width, h = src.data.height;
  let canvas = src.data;
  const stays = c => { src.painted = false; src.letGo = null; Object.defineProperty(src, 'data', { value: c, writable: true, configurable: true, enumerable: true }); return c; };
  src.painted = true;
  src.letGo = () => { if (canvas) canvas.width = canvas.height = 0; canvas = null; };
  Object.defineProperty(src, 'data', {
    configurable: true, enumerable: true, set: stays,
    get() {
      if (!canvas) { canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; draw(canvas.getContext('2d'), w, h); }
      return sending ? canvas : stays(canvas);
    },
  });
  return tex;
}
/** Send the textures that show one picture to the graphics card, and let its canvas go if it can. How many pixels that was. */
export function sendAndLetGo(renderer, texs) {
  const src = texs[0].source;
  sending = true;
  try {
    const image = src.data, pixels = image ? image.width * image.height : 0;
    if (pixels) for (const t of texs) renderer.initTexture(t);
    src.letGo?.();
    return pixels || 0;
  } finally { sending = false; }
}

/** Free the graphics-card copy of every texture under `root`, and the canvas memory behind the large canvas ones; they come back on demand.
    One canvas after another, because each is copied first. Resolves when all of it is free: the next scene waits for that. */
export async function releaseCanvases(root, minPx = 32768) {
  try {
    const pictures = new Map();   // Source -> the textures that show it
    for (const t of sceneTextures(root)) { const list = pictures.get(t.source); if (list) list.push(t); else pictures.set(t.source, [t]); }
    for (const texs of pictures.values()) await release(texs, minPx);
  } catch { /* memory housekeeping must never break a race */ }
}
