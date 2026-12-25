/* Props for Silicon Valley Circuit: the PIVOT TO AI tower, robotaxis, rental
   scooters, a container "micro-loft" block, the deflating unicorn, and the sign
   kit (a canvas atlas, a static-geometry baker, and text fitting) the joke signs
   are made with. Builders return a THREE.Group on y = 0, facing +Z. Canvas work
   happens only when a function is called, so the module imports cleanly in Node. */
import { translatedSign } from '../render/sign-text.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sheet, loadTexture, whenFontsArrive } from '../render/textures.js';
import { joinSolids } from '../render/solids.js';
import { ModelBuilder, box, sphere, cyl, cone, capsule, torus, tube, lathe, plastic, paint, glow, MAT } from './build.js';

export const FONT = '"Luckiest Guy", "Arial Black", sans-serif';
const bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);   // plain box, for parts too small to need rounding
export const SANS = '"Arial Black", "Helvetica Neue", Arial, sans-serif';

/* ---------- sign kit ---------- */
/** Fit text to a width, in up to `lines` lines; draws centred at (cx, cy). Returns the size used. */
export function fitText(g, text, cx, cy, maxW, size, font, fill, { lines = 2, stroke = null, lw = 0, maxH = 0 } = {}) {
  const localized = translatedSign(g, text, cx, cy, maxW, maxH, size, font, lines, fill, stroke, lw);
  if (localized !== null) return localized;
  const words = text.split(' '); let ls = [text];
  g.font = `${size}px ${font}`;
  if (lines > 1 && g.measureText(text).width > maxW && words.length > 1) {
    let best = 1, bd = 1e9; for (let k = 1; k < words.length; k++) { const d = Math.abs(words.slice(0, k).join(' ').length - words.slice(k).join(' ').length); if (d < bd) { bd = d; best = k; } }
    ls = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
  }
  let s = size; const widest = () => Math.max(...ls.map(l => g.measureText(l).width));
  while ((widest() > maxW || (maxH && s * 1.05 * ls.length > maxH)) && s > 10) { s -= 2; g.font = `${s}px ${font}`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  ls.forEach((l, k) => { const y = cy + (k - (ls.length - 1) / 2) * s * 1.05; if (stroke) { g.lineWidth = lw; g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(l, cx, y); } g.fillStyle = fill; g.fillText(l, cx, y); });
  return s;
}

/** A painted board: background, optional border, big text (optionally a small kicker line above it). */
export const signDraw = (text, { bg = '#ffffff', fg = '#1a1d29', font = FONT, size = 130, border = null, kicker = null, kfg = null, lines = 2, pad = 0.07, shadow = true } = {}) => (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  const sh = g.createLinearGradient(0, 0, w, h); sh.addColorStop(0, 'rgba(255,255,255,0.14)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.12)'); g.fillStyle = sh; g.fillRect(0, 0, w, h);
  if (border) { g.strokeStyle = border; g.lineWidth = Math.max(6, h * 0.045); g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth); }
  let top = 0;
  if (kicker) { top = h * 0.26; fitText(g, kicker, w / 2, h * 0.16, w * (1 - pad * 2), h * 0.16, SANS, kfg || fg, { lines: 1 }); }
  const cy = top + (h - top) * 0.53, maxH = (h - top) * 0.86;
  if (shadow) fitText(g, text, w / 2 + 4, cy + 5, w * (1 - pad * 2), size, font, 'rgba(0,0,0,0.25)', { lines, maxH });
  fitText(g, text, w / 2, cy, w * (1 - pad * 2), size, font, fg, { lines, maxH });
};

/** A red marker line through a word, as if someone crossed it out in a hurry. */
export function strike(g, x0, x1, y, h, color = '#e0202a') {
  g.save(); g.strokeStyle = color; g.lineCap = 'round'; g.lineWidth = h * 0.11;
  g.beginPath(); g.moveTo(x0, y + h * 0.08); g.lineTo(x1, y - h * 0.1); g.stroke();
  g.lineWidth = h * 0.06; g.beginPath(); g.moveTo(x0 + h * 0.2, y - h * 0.06); g.lineTo(x1 - h * 0.1, y + h * 0.12); g.stroke();
  g.restore();
}

/** From behind, a panel is a plain painted board (the gray of Datacenter Dash's sign backs), never mirrored lettering. */
const plainBack = sh => {
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <map_fragment>', '#include <map_fragment>\n  const vec3 BACK = vec3(0.105, 0.125, 0.159);\n  if (!gl_FrontFacing) diffuseColor.rgb = BACK;')
    .replace('#include <emissivemap_fragment>', 'vec3 glow = totalEmissiveRadiance;\n#include <emissivemap_fragment>\n  if (!gl_FrontFacing) totalEmissiveRadiance = glow * BACK;');
};

/** Text panels packed into big canvases, one mesh per canvas. Redraws once the web fonts arrive.
    place() bakes a panel into the page's static mesh; mesh() returns a standalone panel for things that move.
    A panel is lettered on its front only: place2() letters both sides.
    cutout: for panels that do not fill their rectangle; on the others' pages what is left out would be black. They show from
    the front only, so that a second one behind, for the other side, does not peep out past the edge. */
export function makeAtlas(group, { S = 2048, emissive = 0.3, cutout = false } = {}) {
  const pages = [];
  const newPage = () => {
    const sheet = new Sheet(S), tex = sheet.tex;
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: emissive, roughness: 0.6, side: cutout ? THREE.FrontSide : THREE.DoubleSide, alphaTest: cutout ? 0.5 : 0 });
    if (!cutout) mat.onBeforeCompile = plainBack;
    const p = { sheet, mat, pos: [], nrm: [], uv: [], x: 0, y: 0, row: 0, get items() { return sheet.items; }, set items(list) { sheet.items = list; } }; pages.push(p); return p;
  };
  newPage();
  const alloc = (w, h) => {
    let p = pages[pages.length - 1];
    if (p.x + w > S) { p.x = 0; p.y += p.row + 4; p.row = 0; }
    if (p.y + h > S) { p = newPage(); }
    const r = { p, x: p.x, y: p.y, w, h }; p.x += w + 4; p.row = Math.max(p.row, h); return r;
  };
  const uvOf = r => [(r.x + 1) / S, 1 - (r.y + r.h - 1) / S, (r.x + r.w - 1) / S, 1 - (r.y + 1) / S];
  const api = {
    add(w, h, draw) { const r = alloc(w, h); r.draw = draw; r.p.items.push(r); return r; },
    /** A flat panel centred at c=[x,y,z], facing yaw (0 = +Z), w by h metres, tilted back by `tilt`. */
    place(r, c, yaw, w, h, tilt = 0) {
      const p = r.p, [u0, v0, u1, v1] = uvOf(r);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw), fx = Math.sin(yaw), fz = Math.cos(yaw);
      const ux = -fx * Math.sin(tilt), uy = Math.cos(tilt), uz = -fz * Math.sin(tilt);
      const nx = fx * Math.cos(tilt), ny = Math.sin(tilt), nz = fz * Math.cos(tilt);
      const P = (sx, sy) => [c[0] + rx * w / 2 * sx + ux * h / 2 * sy, c[1] + uy * h / 2 * sy, c[2] + rz * w / 2 * sx + uz * h / 2 * sy];
      const q = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], t = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      for (const k of [0, 1, 2, 0, 2, 3]) { p.pos.push(...q[k]); p.nrm.push(nx, ny, nz); p.uv.push(...t[k]); }
    },
    /** Two faces back to back, so the sign reads the right way round from both sides. With posts at c, the gap clears them. */
    place2(r, c, yaw, w, h, gap = 0.06) {
      const fx = Math.sin(yaw) * gap, fz = Math.cos(yaw) * gap;
      api.place(r, [c[0] + fx, c[1], c[2] + fz], yaw, w, h); api.place(r, [c[0] - fx, c[1], c[2] - fz], yaw + Math.PI, w, h);
    },
    /** A standalone panel (w by h, facing +Z, centred) sharing the page material. */
    mesh(r, w, h, mat = null) {
      const g = new THREE.PlaneGeometry(w, h), [u0, v0, u1, v1] = uvOf(r), uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
      return new THREE.Mesh(g, mat || r.p.mat);
    },
    /** Paint every page again. Mid-race the pages are done one a frame (paint-queue.js): all at once is a stall. */
    paint() { for (const p of pages) p.sheet.paint(); },
    flush() {
      api.paint();
      for (const p of pages) if (p.pos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, p.mat); m.matrixAutoUpdate = false; group.add(m);
      }
      whenFontsArrive(() => api.paint());
    },
  };
  return api;
}

/** Merges static props into one mesh per material (and per shadow casting).
    With `sun` (the light that casts the shadows) the props are drawn by finish instead: joinSolids turns everything plain
    into one mesh, each kind of glossy paint is another, and one more mesh, which only the sun sees, casts for them all. */
export function makeBaker(group, shadows, { sun = null } = {}) {
  const buckets = new Map(), finishes = new Map(), casters = [];
  /** The finish a paint is drawn with: nearby roughness values look the same at kart speed, so three gloss levels will do. */
  const finish = (mat, g) => {
    if (!mat.isMeshStandardMaterial || mat.map || mat.transparent || mat.emissive.getHex() || mat.vertexColors || mat.normalMap || mat.alphaMap) return mat;
    const roughness = mat.roughness < 0.3 ? 0.22 : mat.roughness < 0.64 ? 0.45 : 0.82, metalness = Math.round(mat.metalness * 4) / 4;
    if (!mat.isMeshPhysicalMaterial && mat.side === THREE.FrontSide) return plastic(mat.color.getHex(), roughness, metalness);
    // glossy paint keeps its clear coat, with the colors in the vertices
    const clearcoat = mat.isMeshPhysicalMaterial ? Math.round(mat.clearcoat * 2) / 2 : 0;
    const key = [mat.type, roughness, metalness, clearcoat, mat.clearcoatRoughness, mat.side].join('/');
    if (!finishes.has(key)) {
      const shared = mat.clone();
      shared.color.set(0xffffff); shared.vertexColors = true; shared.roughness = roughness; shared.metalness = metalness;
      if (shared.isMeshPhysicalMaterial) shared.clearcoat = clearcoat;
      finishes.set(key, shared);
    }
    tint(g, mat.color);
    return finishes.get(key);
  };
  const push = (mat, g, cast) => {
    if (sun) {
      if (cast && shadows && !mat.transparent && mat.side === THREE.FrontSide) { casters.push(g); cast = false; }
      mat = finish(mat, g); cast &&= shadows;
    }
    let lists = buckets.get(mat);
    if (!lists) buckets.set(mat, lists = [[], []]);
    lists[cast && !mat.transparent ? 0 : 1].push(g);
  };
  const norm = (geo, matrix) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.clearGroups();
    if (matrix) {
      g.applyMatrix4(matrix);
      if (matrix.determinant() < 0) for (const a of Object.values(g.attributes)) { const s = a.itemSize, arr = a.array; for (let i = 0; i < a.count; i += 3) for (let k = 0; k < s; k++) { const t = arr[(i + 1) * s + k]; arr[(i + 1) * s + k] = arr[(i + 2) * s + k]; arr[(i + 2) * s + k] = t; } }
    }
    return g;
  };
  return {
    /** Bake a placed object (and remove it from the scene). */
    add(obj, cast = true) { obj.updateMatrixWorld(true); obj.traverse(o => { if (o.isMesh && !o.isInstancedMesh) push(o.material, norm(o.geometry, o.matrixWorld), cast); }); obj.removeFromParent(); },
    /** Bake a prop many times: parts from partsOf(), one Matrix4 per copy. */
    copies(parts, matrices, cast = true) { for (const m of matrices) for (const pt of parts) push(pt.material, norm(pt.geometry, m), cast); },
    flush() {
      if (casters.length) group.add(shadowOf(casters, sun));
      for (const [mat, lists] of buckets) lists.forEach((list, k) => {
        if (!list.length) return;
        const geo = mergeGeometries(list, false); list.forEach(g => g.dispose());
        geo.computeBoundingSphere();
        const m = new THREE.Mesh(geo, mat); m.castShadow = k === 0 && shadows; m.receiveShadow = false; m.matrixAutoUpdate = false; m.userData.part = !!sun; group.add(m);
      });
      buckets.clear(); casters.length = 0;
    },
  };
}

/** Put one color into a geometry's vertices. */
function tint(g, color) {
  const rgb = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
}

/** One mesh that casts the shadow of many: it is in the sun's view and never in a camera's. */
function shadowOf(list, sun) {
  const g = new THREE.BufferGeometry(), total = list.reduce((n, o) => n + o.attributes.position.count, 0);
  for (const name of ['position', 'normal']) {   // split screen's simplifier reads the normals
    const all = new Float32Array(total * 3); let at = 0;
    for (const { attributes } of list) { all.set(attributes[name].array, at); at += attributes[name].array.length; }
    g.setAttribute(name, new THREE.BufferAttribute(all, 3));
  }
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  m.name = 'shadows'; m.castShadow = true; m.matrixAutoUpdate = false;
  m.intersectsFrustum = frustum => frustum === sun.shadow.getFrustum() && frustum.intersectsObject(m);
  return m;
}

/** One coat of paint for every part of a model but those in `keep`'s material: the colors go into the vertices. */
function oneCoat(model, coat, keep) {
  const parts = model.children.filter(o => o.material !== keep);
  for (const o of parts) { tint(o.geometry, o.material.color); o.removeFromParent(); }
  const m = new THREE.Mesh(mergeGeometries(parts.map(o => o.geometry)), coat);
  m.castShadow = true; model.add(m);
  return model;
}

/* ---------- models ---------- */
/** The pivot tower: two lattice legs and a framed board w by h, its centre at userData.boardY. The board itself is an atlas panel. */
export function pivotTower({ w = 36, h = 36, legs = 16 } = {}) {
  const grp = new THREE.Group(), b = new ModelBuilder(), top = legs + h;
  for (const sx of [-1, 1]) {
    const x = sx * w * 0.3;
    for (const [dx, dz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) b.add('steel', bx(0.5, top - 1, 0.5), { p: [x + dx, (top - 1) / 2, -2 + dz] });
    for (let y = 3; y < top - 2; y += 4.5) { b.add('steel', bx(2.9, 0.3, 0.3), { p: [x, y, -0.8] }); b.add('steel', bx(2.9, 0.3, 0.3), { p: [x, y, -3.2] }); b.add('steel', bx(0.3, 0.3, 2.9), { p: [x - 1.2, y, -2] }); b.add('steel', bx(0.3, 0.3, 2.9), { p: [x + 1.2, y, -2] }); }
    b.add('base', box(5, 1.2, 5, 0.2, 1), { p: [x, 0.6, -2] });
  }
  b.add('frame', box(w + 1.6, h + 1.6, 1.2, 0.3, 2), { p: [0, legs + h / 2, -0.75] });
  b.add('steel', box(w + 2, 0.5, 2.6, 0.1, 1), { p: [0, legs - 0.6, 0.6] });            // catwalk
  for (let i = 0; i < 6; i++) b.add('lamp', box(1.4, 0.5, 1.4, 0.1, 1), { p: [(i - 2.5) * w * 0.18, legs - 0.2, 1.5] });
  grp.add(b.build({ steel: plastic(0xb9bfca, 0.4, 0.7), base: plastic(0x8b93a6, 0.8), frame: plastic(0x1a1d29, 0.5, 0.2), lamp: glow(0xfff0c8, 1.0) }));
  grp.userData.boardY = legs + h / 2;
  return grp;
}

/** A model with its plain parts joined into one (see solids.js). */
export const joined = model => { joinSolids(model); return model; };

let rowSolids = null;
/** The same for a model that will be instanced. It gets a material of its own: three.js works out the shader again
    each time it meets one material on an instanced mesh and then on a plain one. */
function joinedRow(model) {
  for (const o of joined(model).children) if (o.material.name === 'solids') {
    if (!rowSolids) { rowSolids = o.material.clone(); rowSolids.onBeforeCompile = o.material.onBeforeCompile; }
    o.material = rowSolids;
  }
  return model;
}

/** A white robotaxi with a spinning-sensor hat. Instance it. Nose on +Z. */
export function robotaxi() {
  const b = new ModelBuilder();
  b.add('body', box(2.0, 0.9, 4.6, 0.35, 2), { p: [0, 0.8, 0] });
  b.add('glass', box(1.8, 0.75, 2.5, 0.3, 2), { p: [0, 1.55, -0.2] });
  b.add('body', box(1.82, 0.12, 2.3, 0.05, 1), { p: [0, 1.95, -0.2] });
  b.add('dark', cyl(0.42, 0.48, 0.42, 14), { p: [0, 2.2, -0.2] });
  b.add('sensor', cyl(0.36, 0.36, 0.2, 14), { p: [0, 2.48, -0.2] });
  for (const [x, z] of [[0.95, 1.45], [-0.95, 1.45], [0.95, -1.45], [-0.95, -1.45]]) b.add('tyre', cyl(0.38, 0.38, 0.3, 14), { p: [x, 0.38, z], r: [0, 0, Math.PI / 2] });
  for (const x of [0.62, -0.62]) { b.add('hazard', box(0.4, 0.14, 0.08, 0.03, 1), { p: [x, 0.95, 2.3] }); b.add('hazard', box(0.4, 0.14, 0.08, 0.03, 1), { p: [x, 0.95, -2.3] }); }
  for (const s of [1, -1]) b.add('dark', sphere(0.16, 8, 6), { p: [s * 1.05, 1.3, 0.75] });
  return joinedRow(b.build({ body: paint(0xf4f5f7, { rough: 0.3, clear: 0.7 }), glass: plastic(0x1d2633, 0.15, 0.4), dark: MAT.dark, sensor: plastic(0x3a414c, 0.3, 0.5), tyre: MAT.rubber, hazard: glow(0xffa21a, 1.4) }));
}

/** A rental scooter lying around. Instance or bake it. */
export function scooter(color = 0x22c55e) {
  const b = new ModelBuilder();
  b.add('deck', bx(0.32, 0.1, 1.2), { p: [0, 0.18, 0] });
  b.add('frame', cyl(0.035, 0.035, 1.05, 6), { p: [0, 0.68, 0.6], r: [-0.18, 0, 0] });
  b.add('frame', cyl(0.03, 0.03, 0.55, 6), { p: [0, 1.18, 0.7], r: [0, 0, Math.PI / 2] });
  for (const z of [0.6, -0.55]) b.add('tyre', cyl(0.15, 0.15, 0.07, 10), { p: [0, 0.15, z], r: [0, 0, Math.PI / 2] });
  b.add('deck', bx(0.2, 0.12, 0.2), { p: [0, 1.0, 0.68] });
  return b.build({ deck: paint(color, { rough: 0.4, clear: 0.4 }), frame: MAT.dark, tyre: MAT.rubber });
}

/** Shipping containers stacked into "luxury micro-lofts": windows, AC units, potted plants. Front on +Z. */
export function containerStack() {
  const b = new ModelBuilder(), L = 12, H = 2.6, D = 2.45;
  const cols = ['c0', 'c1', 'c2', 'c3', 'c4'];
  let k = 0;
  for (const [x, row] of [[-12.4, 0], [0, 0], [12.4, 0], [-6.2, 1], [6.2, 1], [0, 2]]) {
    const y = row * H, c = cols[k++ % cols.length];
    b.add(c, box(L, H - 0.05, D, 0.06, 1), { p: [x, y + H / 2, 0] });
    for (let r = -5.4; r <= 5.4; r += 0.45) b.add(c, bx(0.12, H - 0.3, 0.06), { p: [x + r, y + H / 2, D / 2 + 0.02] });   // corrugation
    for (const wx of [-3, 2]) { b.add('trim', bx(1.9, 1.3, 0.1), { p: [x + wx, y + 1.4, D / 2 + 0.06] }); b.add('glass', bx(1.7, 1.1, 0.1), { p: [x + wx, y + 1.4, D / 2 + 0.1] }); }
    b.add('ac', bx(0.9, 0.6, 0.5), { p: [x + 4.6, y + 0.6, D / 2 + 0.3] });
    b.add('leaf', sphere(0.35, 8, 6), { p: [x - 5, y + 0.55, D / 2 + 0.35] });
  }
  return b.build({ c0: paint(0xd9442c, { rough: 0.6 }), c1: paint(0x1f6bff, { rough: 0.6 }), c2: paint(0x2a9d55, { rough: 0.6 }), c3: paint(0xe8a92a, { rough: 0.6 }), c4: paint(0x7b5cff, { rough: 0.6 }), trim: plastic(0xf4f4f0, 0.5), glass: plastic(0x5f8fc0, 0.2, 0.3), ac: plastic(0xc8ccd2, 0.5, 0.3), leaf: plastic(0x3f9a3a, 0.8) });
}

/** A unicorn party balloon, ~L metres nose to tail, facing +Z. userData.head droops as it deflates. */
export function unicorn({ L = 26 } = {}) {
  const grp = new THREE.Group(), s = L / 26;
  const body = new ModelBuilder();
  body.add('pink', sphere(1, 24, 16), { p: [0, 0, 0], s: [5.2 * s, 4.6 * s, 9 * s] });
  for (const [x, z] of [[2.8, 5], [-2.8, 5], [2.8, -5], [-2.8, -5]]) { body.add('pink', capsule(1.3 * s, 6 * s, 6, 12), { p: [x * s, -6.4 * s, z * s] }); body.add('gold', cyl(1.4 * s, 1.5 * s, 1.0 * s, 12), { p: [x * s, -10.6 * s, z * s] }); }
  const rainbow = ['r0', 'r1', 'r2', 'r3', 'r4'];
  for (let i = 0; i < 5; i++) body.add(rainbow[i], sphere(1.5 * s, 12, 8), { p: [0, (1.6 - i * 0.6) * s, (-9 - i * 1.6) * s], s: [1, 1, 1.3] });   // tail
  const mats = { pink: paint(0xffb3d9, { rough: 0.25, clear: 0.9 }), white: paint(0xffffff, { rough: 0.25, clear: 0.9 }), gold: paint(0xffc928, { rough: 0.25, metal: 0.6, clear: 0.8 }), eye: MAT.black, r0: paint(0xff4d6d, { rough: 0.3, clear: 0.8 }), r1: paint(0xff9a1a, { rough: 0.3, clear: 0.8 }), r2: paint(0xffe04a, { rough: 0.3, clear: 0.8 }), r3: paint(0x2ee6a6, { rough: 0.3, clear: 0.8 }), r4: paint(0x5aa0ff, { rough: 0.3, clear: 0.8 }) };
  const coat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.27, clearcoat: 0.85, clearcoatRoughness: 0.12 });
  grp.add(oneCoat(body.build(mats), coat, mats.gold));
  const head = new THREE.Group(), hb = new ModelBuilder();
  hb.add('pink', capsule(2.4 * s, 4 * s, 6, 14), { p: [0, 2.8 * s, 1.2 * s], r: [0.6, 0, 0] });                 // neck
  hb.add('white', sphere(1, 20, 14), { p: [0, 6.6 * s, 4.2 * s], s: [3.1 * s, 3.2 * s, 4.4 * s] });           // head
  hb.add('pink', sphere(1, 16, 10), { p: [0, 5.6 * s, 7.6 * s], s: [2.3 * s, 2.0 * s, 1.8 * s] });            // snout
  hb.add('gold', cone(0.9 * s, 6.5 * s, 14), { p: [0, 11.2 * s, 5.2 * s], r: [0.35, 0, 0] });                  // horn
  for (const x of [1.4, -1.4]) { hb.add('pink', cone(0.7 * s, 2.4 * s, 10), { p: [x * s, 10 * s, 2.6 * s], r: [-0.2, 0, x > 0 ? -0.3 : 0.3] }); hb.add('eye', sphere(0.55 * s, 10, 8), { p: [x * 1.6 * s, 7.4 * s, 6.6 * s] }); }
  for (let i = 0; i < 5; i++) hb.add(rainbow[i], sphere(1.4 * s, 12, 8), { p: [0, (9.4 - i * 1.5) * s, (2.2 - i * 0.9) * s] });   // mane
  head.add(oneCoat(hb.build(mats), coat, mats.gold)); head.position.set(0, 1.5 * s, 6 * s); grp.add(head);
  grp.userData.head = head;
  return grp;
}

/** An empty group: the model for collision-only obstacles (the fountain island is drawn by decorate). */
export const nothing = () => new THREE.Group();

/** A plain post for signs: a cylinder of height h. */
export function post(h = 8, r = 0.25, color = 0x3a414c) {
  const b = new ModelBuilder(); b.add('p', cyl(r, r * 1.15, h, 8), { p: [0, h / 2, 0] });
  return b.build({ p: plastic(color, 0.5, 0.4) });
}

/** A wall clock face ring and hub (the face is an atlas panel, the hands are separate). */
export function clockRim(r = 3) {
  const b = new ModelBuilder(); b.add('rim', torus(r, r * 0.08, 8, 40), {}); b.add('rim', cyl(r * 0.08, r * 0.08, 0.5, 8), { r: [Math.PI / 2, 0, 0] });
  return b.build({ rim: plastic(0x1a1d29, 0.4, 0.3) });
}

/* ---------- the landmarks (playtest dressing): the tower, the garage ---------- */
/* (The Golden Gate is no longer a prop: since #168 the lap drives over its deck, and the towers,
   cables and girders are built from the track's own samples in silicon-valley.js decorate().) */

/** A vermilion bridge toll booth on a pier, with a cream visor and a glazed clerk's window. */
export function tollBooth() {
  const b = new ModelBuilder();
  b.add('pier', bx(8, 16, 5), { p: [0,-7.8,0] });
  b.add('cream', box(8.5, 0.45, 5.5, 0.12, 1), { p: [0,0.25,0] });
  b.add('red', box(6.8, 4.8, 4, 0.32, 2), { p: [0,2.8,0] });
  b.add('glass', box(7.05, 1.6, 4.12, 0.2, 1), { p: [0,3.45,0] });
  for (const x of [-2.4, 0, 2.4]) b.add('cream', bx(0.14,1.6,0.12), { p: [x,3.45,2.07] });
  b.add('red', box(12.35, 4.25, 0.7, 0.18, 2), { p: [0,6.85,2.14] });
  b.add('cream', box(12.65, 0.28, 5.8, 0.1, 1), { p: [0,4.75,0.15] });
  return b.build({ pier: farmMats().trim, cream: farmMats().sand, red: plastic(0xc0362c,0.45,0.25), glass: plastic(0x20546a,0.22,0.4) });
}

/** A stock-exchange bell on a cantilever above the crest's jump lane. Its pivot rocks on takeoff. */
export function openingBell() {
  const frame = new ModelBuilder(), m = farmMats();
  frame.add('base', bx(3.5, 4.8, 3.3), { p: [0,-1.8,0] });
  for (const z of [-1.1, 1.1]) {
    frame.add('iron', bx(0.52, 13, 0.5), { p: [0,6.9,z] });
    frame.add('iron', bx(9.5, 0.5, 0.52), { p: [4.3,13.3,z] });
    frame.add('gold', tube([[0,8.7,z],[5.9,13.2,z]], 0.18, 1, 6));
  }
  frame.add('iron', bx(1.2, 0.75, 3.2), { p: [7.8,13.2,0] });
  const stand = frame.build({ base: m.trim, iron: m.iron, gold: m.gold });
  const bell = new ModelBuilder();
  bell.add('gold', lathe([[0.05,-3.3],[1.85,-3.22],[2.2,-3.02],[2.18,-2.84],
    [1.65,-2.45],[1.38,-1.25],[1.13,-0.78],[0.46,-0.59],[0.31,-0.1],[0.05,0]], 32));
  bell.add('bronze', sphere(0.36,12,8), { p: [0,-3.38,0] });
  return { stand, bell: bell.build({ gold: m.gold, bronze: m.bronze }) };
}

/** A Hoover Tower: tapered sandstone shaft, glass observation band, terracotta pyramid cap. y = 0 at the base. */
export function hooverTower({ H = 27 } = {}) {
  const b = new ModelBuilder(), SD = 'sand', TC = 'terra', GL = 'glass', CC = 'conc';
  b.add(CC, bx(13, 1.2, 13), { p: [0, 0.6, 0] });
  b.add(SD, cyl(2.7, 3.4, H, 4), { p: [0, H / 2 + 1.2, 0], r: [0, Math.PI / 4, 0] });
  b.add(SD, bx(8.2, 1.0, 8.2), { p: [0, H + 1.7, 0] });
  b.add(SD, bx(9.0, 2.6, 9.0), { p: [0, H + 3.5, 0] });
  b.add(GL, bx(9.25, 1.3, 9.25), { p: [0, H + 3.5, 0] });
  b.add(TC, cone(6.3, 6.5, 4), { p: [0, H + 8.05, 0], r: [0, Math.PI / 4, 0] });
  b.add(TC, cyl(0.1, 0.28, 3.6, 6), { p: [0, H + 12.9, 0] });
  return b.build({ sand: plastic(0xe2cfa3, 0.8, 0), terra: plastic(0xa04a34, 0.7, 0), glass: plastic(0x1a1d29, 0.5, 0.2), conc: plastic(0x8b93a6, 0.8, 0) });
}

/** The founding garage, front at +Z. Only the fixed walls and furnishings go into the scenery bake. */
export function garage() {
  const b = new ModelBuilder(), m = farmMats();
  b.add('sand', bx(9.5, 4.4, 0.32), { p: [0, 2.2, -3.34] });
  for (const side of [-1, 1]) {
    b.add('sand', bx(0.32, 4.4, 7), { p: [side * 4.59, 2.2, 0] });
    b.add('sand', bx(1.25, 4.4, 0.4), { p: [side * 4.125, 2.2, 3.3] });
    b.add('terra2', bx(0.17, 3.5, 0.22), { p: [side * 3.55, 1.97, 3.52] });
  }
  b.add('sand', bx(7, 0.94, 0.4), { p: [0, 3.93, 3.3] });
  b.add('terra', cone(5.9, 2.6, 4).rotateY(Math.PI / 4), { p: [0, 5.7, 0], s: [1.22, 1, 0.9] });
  b.add('terra2', bx(10.15, 0.18, 7.52), { p: [0, 4.38, 0] });
  b.add('floor', bx(9.48, 0.35, 7), { p: [0, 0.175, 0] });
  b.add('floor', bx(7.2, 0.12, 8.5), { p: [0, 0.06, 7.6] });
  // A deep, dark workshop backing keeps the light-colored equipment legible from the road.
  b.add('shade', bx(8.75, 3.75, 0.15), { p: [0, 2.2, -3.05] });
  // Keep the working surface just inside the jamb, with the legs crossing under it.
  b.add('wood', box(5.65, 0.18, 1.25, 0.075, 1), { p: [0, 1.24, 2.55] });
  for (const z of [2.08, 3.02]) for (const side of [-1, 1]) {
    b.add('iron', tube([[side * 1.1, 0.34, z], [side * 2.42, 1.17, z]], 0.075, 1, 6));
    b.add('iron', tube([[side * 2.42, 0.34, z], [side * 1.1, 1.17, z]], 0.075, 1, 6));
  }
  // A rounded cream CRT, hooded green phosphor screen, knob, and separate keyboard.
  b.add('white', box(2.24, 1.47, 1.04, 0.17, 2), { p: [-1.15, 2.09, 2.42] });
  b.add('dark', box(1.74, 1.15, 0.12, 0.12, 2), { p: [-1.29, 2.1, 2.96] });
  b.add('phosphor', box(1.49, 0.93, 0.13, 0.12, 2), { p: [-1.29, 2.1, 3.03] });
  b.add('white', bx(0.19, 0.08, 0.025), { p: [-1.78, 1.86, 3.11] });
  b.add('iron', cyl(0.11, 0.11, 0.12, 10), { p: [-0.25, 1.85, 2.95], r: [Math.PI / 2, 0, 0] });
  b.add('trim', bx(1.85, 0.15, 0.43), { p: [-1.1, 1.42, 3.06] });
  // Bare board on a tilted easel: socketed ICs, solder traces, and a loop of jumper wire.
  b.add('board', box(1.72, 1.02, 0.11, 0.05, 1), { p: [1.38, 1.88, 2.55], r: [-0.15, 0, -0.05] });
  for (const x of [0.94, 1.36, 1.8]) {
    b.add('dark', bx(0.27, 0.36, 0.12), { p: [x, 1.87, 2.67] });
    for (const dy of [-0.12, 0, 0.12]) b.add('trim', bx(0.37, 0.035, 0.05), { p: [x, 1.87 + dy, 2.64] });
  }
  b.add('jumper', tube([[0.81, 2.18, 2.59], [1.03, 2.54, 2.66], [1.59, 2.13, 2.61]], 0.045, 10, 6));
  // The auction paddle is planted alongside the eaves; its broad head can turn on a pin.
  b.add('bronze', bx(0.8, 4.2, 0.55), { p: [8.55, 2.1, 3.45] });
  b.add('trim', bx(1.32, 0.38, 1.2), { p: [8.55, 0.3, 3.45] });
  const outline = new THREE.Shape();
  outline.moveTo(-3.7, -1.55); outline.lineTo(-2.85, -2.6); outline.lineTo(2.85, -2.6);
  outline.lineTo(3.7, -1.55); outline.lineTo(3.7, 1.55); outline.lineTo(2.85, 2.6);
  outline.lineTo(-2.85, 2.6); outline.lineTo(-3.7, 1.55); outline.closePath();
  const paddle = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, { depth: 0.28, bevelEnabled: false }), m.trim);
  paddle.geometry.translate(0, 0, -0.14);
  paddle.position.set(8.55, 6.8, 3.45);
  const slat = new ModelBuilder();
  slat.add('white', bx(7, 0.49, 0.085), { p: [0, 0.01, 0] });
  slat.add('trim', bx(7, 0.05, 0.11), { p: [0, -0.235, 0] });
  const strip = joinedRow(slat.build(m));
  // The shallow moulded profile and the lip share the same moving transform.
  const door = new THREE.Group(), count = 6;
  const strips = strip.children.map(part => new THREE.InstancedMesh(part.geometry, part.material, count));
  door.add(...strips);
  const segment = new THREE.Object3D();
  const liftDoor = lift => {
    const radius = 0.35, bend = Math.PI * radius / 2;
    for (let i = 0; i < count; i++) {
      const travel = 0.35 + (i + 0.5) * 0.52 + lift - 3.46;
      const angle = Math.min(bend, Math.max(0, travel)) / radius;
      segment.position.set(0, 3.46 + Math.min(0, travel) + radius * Math.sin(angle),
        3.36 - radius * (1 - Math.cos(angle)) - Math.max(0, travel - bend));
      segment.rotation.x = -angle;
      segment.updateMatrix();
      for (const mesh of strips) mesh.setMatrixAt(i, segment.matrix);
    }
    for (const mesh of strips) { mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); }
  };
  liftDoor(0);
  const shell = b.build({ ...m, floor: plastic(0x8b93a6, 0.8, 0), wood: plastic(0xe2aa68, 0.8, 0),
    phosphor: glow(0x3ae6a0, 0.75), board: plastic(0x168059, 0.75, 0), jumper: plastic(0xed6042, 0.8, 0) });
  return { shell, door, liftDoor, paddle };
}

/* ---------- The Farm: the campus kit (sandstone, red tile, gold) ---------- */
/* Shared materials, so the baker merges every campus building into a handful of draw calls.
   Extruded faces get world-scale UVs (1 unit = 1 m), so the ashlar texture keeps its block size on every wall. */
let _farm = null;
export function farmMats() {
  if (_farm) return _farm;
  // generated sandstone ashlar (assets/tracks/silicon-valley/prompts.md): 512 px covers 2 m x 2 m of wall
  const ashlar = loadTexture('assets/tracks/silicon-valley/ashlar.webp');
  ashlar.wrapS = ashlar.wrapT = THREE.RepeatWrapping; ashlar.colorSpace = THREE.SRGBColorSpace; ashlar.anisotropy = 8;
  ashlar.repeat.set(0.5, 0.5);
  _farm = {
    stone: new THREE.MeshStandardMaterial({ map: ashlar, roughness: 0.85, metalness: 0 }),
    sand: plastic(0xe2cfa3, 0.8, 0), trim: plastic(0xcdb483, 0.85, 0), shade: plastic(0x6b5640, 0.95, 0),
    terra: plastic(0xa04a34, 0.7, 0), terra2: plastic(0x8a3b29, 0.75, 0),
    gold: paint(0xe0a92a, { rough: 0.3, metal: 0.75, clear: 0.6 }), bronze: paint(0x6f5233, { rough: 0.38, metal: 0.8, clear: 0.4 }),
    lawn: plastic(0x5cb547, 0.95, 0), hedge: plastic(0x2f7f35, 0.9, 0),
    water: new THREE.MeshStandardMaterial({ color: 0x55c6f0, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.82, envMapIntensity: 1.4 }),
    dark: plastic(0x2a2622, 0.9, 0), iron: plastic(0x2b2f36, 0.5, 0.6), glass: plastic(0x1d2633, 0.15, 0.4), white: plastic(0xf6f2e8, 0.6, 0),
  };
  return _farm;
}

/** A wall w wide and h tall with one round-topped opening ow wide whose arch springs at sy, d deep, centred on x = 0, z = 0. */
export function archWall(w, h, ow, sy, d) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(-ow / 2, 0); s.lineTo(-ow / 2, sy);
  s.absarc(0, sy, ow / 2, Math.PI, 0, true);
  s.lineTo(ow / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 14 });
  g.translate(0, 0, -d / 2);
  return g;
}

/** Barrel tiles over a sloping roof plane falling toward +Z: half-pipes running down the slope, a red-tile roof that reads at a glance. */
function tileRoof(b, w, run, rise, y0, z0) {
  const L = Math.hypot(run, rise), a = Math.atan2(rise, run);
  b.add('terra2', bx(w, 0.18, L), { p: [0, y0 + rise / 2, z0 - run / 2], r: [a, 0, 0] });
  const n = Math.max(2, Math.round(w / 0.55));
  for (let i = 0; i < n; i++) b.add(i % 3 ? 'terra' : 'terra2', cyl(0.19, 0.19, L, 6, true), { p: [-w / 2 + (i + 0.5) * w / n, y0 + rise / 2 + 0.12, z0 - run / 2], r: [Math.PI / 2 + a, 0, 0] });
}

/** One 4 m bay of the Quad's arcade, facing +Z: arched front wall, shaded gallery, back wall, red tile roof. ~8 m tall, ~5 m deep. */
export function arcadeBay() {
  const b = new ModelBuilder(), W = 4;
  b.add('stone', archWall(W, 6.2, 2.7, 2.9, 0.7), {});
  b.add('trim', bx(W + 0.02, 0.32, 0.95), { p: [0, 6.36, 0.05] });                       // cornice
  b.add('trim', bx(W + 0.02, 0.22, 0.86), { p: [0, 4.75, 0.04] });                       // string course
  b.add('trim', bx(0.5, 0.5, 0.9), { p: [-W / 2 + 0.25, 0.25, 0.05] });                  // pier plinths
  b.add('trim', bx(0.5, 0.5, 0.9), { p: [W / 2 - 0.25, 0.25, 0.05] });
  b.add('shade', bx(W, 1.65, 4.0), { p: [0, -0.625, -2.2] });                                // gallery floor
  b.add('shade', bx(W, 6.0, 0.4), { p: [0, 3.0, -4.2] });                                // back wall, in shadow
  b.add('dark', bx(1.5, 2.6, 0.1), { p: [0, 1.3, -3.95] });                              // a door at the back of the gallery
  b.add('shade', bx(W, 0.3, 4.4), { p: [0, 6.05, -2.1] });                               // gallery ceiling
  tileRoof(b, W + 0.02, 4.9, 1.7, 6.55, 0.55);
  const m = farmMats();
  return b.build({ stone: m.stone, trim: m.trim, shade: m.shade, dark: m.dark, terra: m.terra, terra2: m.terra2 });
}

/** A great arch over the road: span metres clear, ~17 m tall, 3 m deep, centred on x = 0; the road runs along Z through it.
    userData.signY: the height of the inscription panel's centre on either face. */
export function quadArch(span = 14) {
  const b = new ModelBuilder(), W = span + 7, sy = 6.2, H = Math.max(18.2, sy + span / 2 + 3.5);
  b.add('stone', archWall(W, H, span, sy, 3.0), {});
  for (const s of [-1, 1]) {
    b.add('trim', bx(1.0, H - 0.6, 3.5), { p: [s * (span / 2 + 0.6), (H - 0.6) / 2, 0] });     // pilasters either side of the opening
    b.add('trim', bx(1.24, 1.0, 3.7), { p: [s * (span / 2 + 0.6), 0.5, 0] });                  // 2 cm proud of the opening: flush with it, the two flickered
    b.add('trim', bx(1.0, H - 0.6, 3.4), { p: [s * (W / 2 - 0.48), (H - 0.6) / 2, 0] });        // corner pilasters
  }
  b.add('trim', bx(W + 0.8, 0.7, 3.8), { p: [0, H + 0.3, 0] });                               // cornice
  b.add('trim', bx(W - 2, 1.4, 3.2), { p: [0, H + 1.35, 0] });                                // attic
  b.add('gold', bx(1.6, 1.1, 3.25), { p: [0, sy + span / 2 + 0.25, 0] });                      // keystone
  const m = farmMats();
  const g = b.build({ stone: m.stone, trim: m.trim, gold: m.gold });
  g.userData.signY = sy + span / 2 + 2.5; g.userData.depth = 3.0; g.userData.width = W;
  return g;
}

/** The chapel at the end of Palm Drive, facing +Z: gabled sandstone front ~34 m wide, three arched portals, a gold
    mosaic band over them (userData.mosaic = { y, w, h } for an atlas panel), a nave and red roof behind. */
export function chapel() {
  const b = new ModelBuilder(), W = 34, H = 15, G = 27;
  const s = new THREE.Shape();
  s.moveTo(-W / 2, 0); s.lineTo(W / 2, 0); s.lineTo(W / 2, H); s.lineTo(W * 0.32, H); s.lineTo(0, G); s.lineTo(-W * 0.32, H); s.lineTo(-W / 2, H); s.closePath();
  const front = new THREE.ExtrudeGeometry(s, { depth: 2.2, bevelEnabled: false }); front.translate(0, 0, -2.2);
  b.add('stone', front, {});
  b.add('stone', bx(W * 0.64, 12, 40), { p: [0, 6, -22] });                                      // the nave
  for (const sx of [-1, 1]) {
    b.add('terra', bx(W * 0.4, 0.5, 41), { p: [sx * W * 0.15, 15.6, -22], r: [0, 0, sx * -0.62] });   // nave roof, two slopes
    b.add('trim', bx(1.4, G - 4, 2.6), { p: [sx * W * 0.32, (G - 4) / 2, -0.9] });              // buttresses framing the gable
    b.add('trim', bx(2.2, H + 2, 2.8), { p: [sx * (W / 2 - 1.1), (H + 2) / 2, -0.9] });
  }
  for (const sx of [-1, 1]) b.add('trim', bx(6.6, 0.6, 2.8), { p: [sx * (W / 2 - 3.0), H + 0.1, -0.9] });   // cornice, either side of the mosaic
  b.add('gold', bx(16.0, 0.5, 0.5), { p: [0, 8.35, 0.2] }); b.add('gold', bx(16.0, 0.5, 0.5), { p: [0, 18.85, 0.2] });   // the mosaic's gold frame
  b.add('gold', bx(0.5, 11.0, 0.5), { p: [-7.75, 13.6, 0.2] }); b.add('gold', bx(0.5, 11.0, 0.5), { p: [7.75, 13.6, 0.2] });
  for (const [x, w, hh] of [[-11.4, 3.6, 7.0], [0, 5.6, 7.9], [11.4, 3.6, 7.0]]) {               // three portals: dark recess, gold frame
    const ps = new THREE.Shape(); ps.moveTo(-w / 2, 0); ps.lineTo(w / 2, 0); ps.lineTo(w / 2, hh - w / 2); ps.absarc(0, hh - w / 2, w / 2, 0, Math.PI, false); ps.closePath();
    b.add('dark', new THREE.ExtrudeGeometry(ps, { depth: 0.3, bevelEnabled: false }), { p: [x, 0, 0.0] });
    b.add('gold', torus(w / 2 + 0.25, 0.22, 6, 18, Math.PI), { p: [x, hh - w / 2, 0.35] });
    for (const sx of [-1, 1]) b.add('trim', cyl(0.4, 0.45, hh - w / 2, 10), { p: [x + sx * (w / 2 + 0.55), (hh - w / 2) / 2, 0.4] });
  }
  b.add('gold', torus(1.3, 0.25, 6, 20), { p: [0, 22.3, 0.15] });                                // a small rose window in the peak
  b.add('glass', cyl(1.25, 1.25, 0.2, 20), { p: [0, 22.3, 0.05], r: [Math.PI / 2, 0, 0] });
  b.add('gold', cone(0.5, 2.4, 8), { p: [0, G + 1.2, -1.1] });                                    // finial
  const m = farmMats();
  const g = b.build({ stone: m.stone, trim: m.trim, terra: m.terra, dark: m.dark, gold: m.gold, glass: plastic(0x2d6fd6, 0.2, 0.3) });
  g.userData.mosaic = { y: 13.6, w: 15, h: 10 };      // the gable mosaic, in its gold frame
  return g;
}

/** The Founder: a hero-scale bronze in a hoodie, one finger raised ("we're number one"), a laptop under the other arm. ~6.4 m, facing +Z. */
export function founder() {
  const b = new ModelBuilder();
  for (const s of [-1, 1]) {
    b.add('br', capsule(0.42, 1.8, 6, 12), { p: [s * 0.5, 1.25, 0] });                          // legs
    b.add('br', box(0.7, 0.4, 1.1, 0.15, 2), { p: [s * 0.52, 0.2, 0.18] });                     // sneakers
  }
  b.add('br', capsule(1.05, 1.5, 8, 16), { p: [0, 3.55, 0], s: [1, 1, 0.75] });                 // hoodie
  b.add('br', box(1.3, 0.55, 0.3, 0.12, 2), { p: [0, 3.2, 0.72] });                             // the front pocket
  b.add('br', sphere(0.62, 16, 12), { p: [0, 5.15, 0.08] });                                    // head
  b.add('br', sphere(0.8, 16, 12), { p: [0, 5.2, -0.22], s: [1, 1.05, 1] });                     // hood
  b.add('br', capsule(0.3, 1.5, 6, 10), { p: [1.15, 4.75, 0.15], r: [0, 0, -0.25] });           // raised arm
  b.add('br', capsule(0.13, 0.55, 4, 8), { p: [1.35, 5.95, 0.15] });                            // the finger
  b.add('br', capsule(0.3, 1.3, 6, 10), { p: [-1.1, 3.4, 0.25], r: [0.5, 0, 0.18] });           // laptop arm
  b.add('br', box(1.4, 0.12, 1.0, 0.04, 1), { p: [-1.05, 2.95, 0.7], r: [0, 0, 0.12] });         // the laptop
  return b.build({ br: farmMats().bronze });
}

/** The Founder's Fountain island, L long and W wide, along +Z (centred): a sandstone kerb, lawn, hedges, a tiered
    fountain, and the statue's plinth at the middle. userData: { statueY, basins: [[z, y, r]] } for water and jets. */
export function fountainIsland(L = 40, W = 4.8) {
  const b = new ModelBuilder(), r = W / 2;
  const s = new THREE.Shape();
  s.absarc(0, L / 2 - r, r, 0, Math.PI, false); s.absarc(0, -L / 2 + r, r, Math.PI, Math.PI * 2, false); s.closePath();
  const kerb = new THREE.ExtrudeGeometry(s, { depth: 0.55, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.12, bevelSegments: 2, curveSegments: 10 });
  kerb.rotateX(-Math.PI / 2);
  b.add('trim', kerb, {});
  const top = new THREE.ShapeGeometry(s, 10); top.rotateX(-Math.PI / 2);
  b.add('lawn', top, { p: [0, 0.68, 0], s: [0.86, 1, 0.97] });
  for (const z0 of [-L / 2 + 3, L / 2 - 3]) for (let k = 0; k < 4; k++) {            // hedges along both sides, broken by the fountain
    const z = z0 + Math.sign(-z0) * k * 2.4;
    for (const sx of [-1, 1]) b.add('hedge', box(0.9, 0.9, 2.0, 0.35, 2), { p: [sx * (r - 0.75), 1.1, z] });
  }
  b.add('trim', lathe([[0, 0], [2.35, 0], [2.4, 0.9], [2.1, 0.95], [2.05, 0.4], [0, 0.4]], 28), { p: [0, 0.55, 0] });   // the tiered fountain
  b.add('trim', lathe([[0, 0], [0.7, 0], [0.55, 1.6], [1.6, 2.0], [1.65, 2.35], [0.6, 2.4], [0, 2.4]], 24), { p: [0, 0.95, 0] });
  b.add('trim', box(1.5, 2.4, 1.5, 0.15, 2), { p: [0, 4.4, 0] });                                // the plinth
  b.add('gold', box(1.65, 0.3, 1.65, 0.08, 1), { p: [0, 5.7, 0] });
  for (const z of [-L / 2 + 7.5, L / 2 - 7.5]) {                                                  // two smaller basins along the island
    b.add('trim', lathe([[0, 0], [1.8, 0], [1.85, 0.75], [1.55, 0.8], [1.5, 0.35], [0, 0.35]], 24), { p: [0, 0.55, z] });
    b.add('trim', cyl(0.28, 0.4, 1.6, 10), { p: [0, 1.3, z] });
    b.add('trim', lathe([[0, 0], [0.9, 0.05], [1.0, 0.35], [0.2, 0.3], [0, 0.3]], 18), { p: [0, 2.05, z] });
  }
  const m = farmMats();
  const g = b.build({ trim: m.trim, lawn: m.lawn, hedge: m.hedge, gold: m.gold });
  const wb = new ModelBuilder();
  wb.add('w', cyl(2.1, 2.1, 0.08, 28), { p: [0, 1.3, 0] });
  wb.add('w', cyl(1.5, 1.5, 0.06, 24), { p: [0, 3.25, 0] });
  for (const z of [-L / 2 + 7.5, L / 2 - 7.5]) wb.add('w', cyl(1.5, 1.5, 0.06, 20), { p: [0, 1.25, z] });
  g.add(wb.build({ w: m.water }, { cast: false }));
  g.userData.statueY = 5.85; g.userData.basins = [[0, 3.3, 1.5], [-L / 2 + 7.5, 2.4, 0.9], [L / 2 - 7.5, 2.4, 0.9]];
  return g;
}

/** A topiary "$" for the Oval lawn: clipped hedge balls, ~10 m tall, facing +Z, on a sandstone base. */
export function topiaryDollar() {
  const b = new ModelBuilder();
  // One uninterrupted clipped hedge. The open counters and two projecting gold rods
  // keep the currency silhouette clear against the palms from both legs of the hairpin.
  const stroke = [[2.1,7.3,0],[1.2,8.2,0],[-1.15,8.35,0],[-2.22,7.45,0],[-2.18,6.25,0],
    [-1.15,5.45,0],[1.2,4.85,0],[2.18,3.95,0],[2.05,2.75,0],[0.8,1.9,0],[-1.25,1.95,0],[-2.2,2.75,0]];
  b.add('hedge', tube(stroke, 0.68, 44, 9));
  for (const end of [stroke[0], stroke.at(-1)]) b.add('hedge', sphere(0.68, 9, 7), { p: end });
  for (const x of [-0.48, 0.48]) b.add('gold', cyl(0.16, 0.16, 9.1, 10), { p: [x, 5.15, -0.34] });
  b.add('trim', cyl(2.8, 3.2, 1.5, 16), { p: [0, 0.5, 0], s: [1,1,0.65] });
  b.add('gold', cyl(2.85, 2.85, 0.13, 16), { p: [0, 1.22, 0], s: [1,1,0.65] });
  const m = farmMats();
  return b.build({ hedge: m.hedge, gold: m.gold, trim: m.trim });
}

/** A Palm Drive lamp post with a banner arm; the banner is an atlas panel (userData.banner = { x, y, w, h } in the post's frame). */
export function lampBanner() {
  const b = new ModelBuilder();
  b.add('iron', cyl(0.13, 0.2, 7.4, 8), { p: [0, 3.7, 0] });
  b.add('iron', cyl(0.3, 0.36, 0.6, 8), { p: [0, 0.3, 0] });
  b.add('iron', bx(1.7, 0.1, 0.1), { p: [0.85, 6.6, 0] });
  b.add('iron', bx(1.7, 0.1, 0.1), { p: [0.85, 3.0, 0] });
  b.add('glow', sphere(0.32, 10, 8), { p: [0, 7.6, 0] });
  const g = b.build({ iron: farmMats().iron, glow: glow(0xfff0c8, 0.9) });
  g.userData.banner = { x: 0.9, y: 4.8, w: 1.5, h: 3.4 };
  return g;
}

/** Bunting: a sagging line from a to b ([x,y,z]) with n triangular flags in alternating colors. */
export function bunting(a, b2, n = 14, colors = [0xc8102e, 0xffffff, 0xffc928]) {
  const mb = new ModelBuilder(), sag = t => Math.sin(Math.PI * t) * 1.5;
  const at = t => [a[0] + (b2[0] - a[0]) * t, a[1] + (b2[1] - a[1]) * t - sag(t), a[2] + (b2[2] - a[2]) * t];
  mb.add('line', tube(Array.from({ length: 13 }, (_, k) => at(k / 12)), 0.035, 16, 4), {});
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.45, 0, 0, 0.45, 0, 0, 0, -1.0, 0], 3)); tri.computeVertexNormals();
  const yaw = Math.atan2(b2[0] - a[0], b2[2] - a[2]) - Math.PI / 2;
  for (let k = 1; k < n; k++) mb.add('c' + (k % colors.length), tri, { p: at(k / n), r: [0, yaw, 0] });
  const mats = { line: plastic(0x2b2f36, 0.6, 0) };
  colors.forEach((c, k) => { const key = 'flag' + c; mats['c' + k] = _flag[key] || (_flag[key] = Object.assign(plastic(c, 0.7, 0).clone(), { side: THREE.DoubleSide })); });
  return mb.build(mats, { cast: false });
}
const _flag = {};

/** A low monument sign for a venture firm's drive: a granite slab with a gold cap; the name is an atlas panel (userData.panel). */
export function monument(w = 7) {
  const b = new ModelBuilder();
  b.add('slab', box(w, 2.2, 1.0, 0.15, 2), { p: [0, 1.1, 0] });
  b.add('gold', box(w + 0.3, 0.25, 1.2, 0.08, 1), { p: [0, 2.3, 0] });
  const g = b.build({ slab: plastic(0x4a4f5a, 0.5, 0.2), gold: farmMats().gold });
  g.userData.panel = { y: 1.15, w: w - 0.5, h: 1.6, z: 0.52 };
  return g;
}

/** The summit's glass conference pod, facing +Z: a rounded glass box on legs with a long table; ~11 m wide. userData.board: the whiteboard. */
export function confPod() {
  const b = new ModelBuilder();
  b.add('frame', box(11.4, 0.5, 6.4, 0.2, 2), { p: [0, 1.25, 0] });
  b.add('frame', box(11.4, 0.4, 6.4, 0.2, 2), { p: [0, 5.2, 0] });
  for (const [x, z] of [[-5, -2.6], [5, -2.6], [-5, 2.6], [5, 2.6]]) { b.add('frame', cyl(0.18, 0.2, 1.2, 8), { p: [x, 0.5, z] }); b.add('frame', bx(0.16, 3.6, 0.16), { p: [x * 1.1, 3.2, z * 1.12] }); }
  b.add('wood', box(7, 0.2, 1.8, 0.08, 1), { p: [0, 2.35, 0] });
  b.add('frame', bx(0.2, 0.9, 0.2), { p: [-2.5, 1.9, 0] }); b.add('frame', bx(0.2, 0.9, 0.2), { p: [2.5, 1.9, 0] });
  b.add('white', bx(5.2, 2.6, 0.12), { p: [0, 3.25, -2.8] });
  const g = b.build({ frame: plastic(0xdfe3ea, 0.35, 0.6), wood: plastic(0x9a6a3e, 0.6, 0), white: plastic(0xffffff, 0.5, 0) });
  const glassM = new THREE.MeshStandardMaterial({ color: 0x9fdcff, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.3, depthWrite: false });
  const gl = new ModelBuilder(); gl.add('g', box(11, 3.6, 6, 0.4, 3), { p: [0, 3.2, 0] });
  g.add(gl.build({ g: glassM }, { cast: false }));
  g.userData.board = { y: 3.25, z: -2.72, w: 5, h: 2.4 };
  return g;
}

/** A Palm Drive gate pillar: sandstone, ~9.5 m, gold ball on top. userData.panel: a sign face on +Z. */
export function gatePillar() {
  const b = new ModelBuilder();
  b.add('trim', box(2.9, 1.0, 2.9, 0.12, 2), { p: [0, 0.5, 0] });
  b.add('stone', bx(2.3, 7.0, 2.3), { p: [0, 4.5, 0] });
  b.add('trim', box(2.8, 0.6, 2.8, 0.12, 2), { p: [0, 8.3, 0] });
  b.add('gold', sphere(0.75, 14, 10), { p: [0, 9.35, 0] });
  const m = farmMats();
  const g = b.build({ trim: m.trim, stone: m.stone, gold: m.gold });
  g.userData.panel = { y: 5.6, w: 2.05, h: 3.6, z: 1.17 };
  return g;
}

/** Sand Hill Road's landscaped median, L long and W wide along +Z: a granite kerb and lawn. The office and both monument signs occupy the centerline. */
export function medianIsland(L = 42, W = 4.8) {
  const b = new ModelBuilder(), r = W / 2;
  const s = new THREE.Shape();
  s.absarc(0, L / 2 - r, r, 0, Math.PI, false); s.absarc(0, -L / 2 + r, r, Math.PI, Math.PI * 2, false); s.closePath();
  const kerb = new THREE.ExtrudeGeometry(s, { depth: 0.45, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.1, bevelSegments: 2, curveSegments: 10 });
  kerb.rotateX(-Math.PI / 2);
  b.add('kerb', kerb, {});
  const top = new THREE.ShapeGeometry(s, 10); top.rotateX(-Math.PI / 2);
  b.add('lawn', top, { p: [0, 0.56, 0], s: [0.86, 1, 0.97] });
  const m = farmMats();
  return b.build({ kerb: plastic(0xb9bcc4, 0.7, 0.05), lawn: m.lawn });
}

