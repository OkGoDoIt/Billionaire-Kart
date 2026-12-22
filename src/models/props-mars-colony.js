/* Props for Mars Colony: habitat domes, transit tubes, greenhouses, solar
   panels, rock spires and mesas, antenna masts, a cargo lander, habitat
   modules, flags, the hiring sign, the planet Earth, rovers, and rust dust
   devils. Each builder returns a THREE.Group on y = 0, facing +Z, made of a few
   merged meshes. Nothing here touches the DOM at import time. */
import { t as translate } from '../i18n/index.js';
import { paintLabel } from '../render/sign-text.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { partsOf } from '../render/scenery.js';
import { ModelBuilder, box, sphere, cyl, cone, torus, tube, lathe, loft, plastic, glow, paint, MAT } from './build.js';
import { canvasTex, fitText } from '../render/textures.js';
import { makeRng } from '../core/util.js';
import { joinSolids, matteOf } from '../render/solids.js';

const tintable = (color, rough = 0.9) => { const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, envMapIntensity: 0.5 }); m.userData.tintable = true; return m; };
const WHITE = plastic(0xf2efe6, 0.45), PANEL = plastic(0xd9dce2, 0.5, 0.2), RUST = paint(0xc1440e, { rough: 0.5, clear: 0.3 });
const GLASS = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, envMapIntensity: 1.6 });
const SOLAR = plastic(0x1d2f63, 0.18, 0.75);
const LEAF = plastic(0x5cbf4a, 0.8), LEAF2 = plastic(0x8fd65a, 0.8), SOIL = plastic(0x5a3424, 0.95);

/** A box stretched between two points. */
function strut(b, mat, a, c, w = 0.3, d = w) {
  const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2], len = Math.hypot(dx, dy, dz);
  const g = new THREE.BoxGeometry(w, len, d);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len)));
  g.translate((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2);
  b.add(mat, g);
}
/** An open transit case displays a sealed tube and nine spares in individual sockets. */
export function sampleDepot() {
  const b = new ModelBuilder();
  b.add('base', box(16.0, 3.7, 5.1, 0.18), { p: [0, -0.2, 0] });
  b.add('case', box(16.1, 0.38, 5.2, 0.08), { p: [0, 1.76, 0] });

  // The gold handling sleeve tapers to a narrow metallic sample tube.
  const sample = (x, y, z, scale, tilt = 0) => {
    const part = (mat, geometry, height) => b.add(mat, geometry, {
      p: [x - Math.sin(tilt) * height * scale, y + Math.cos(tilt) * height * scale, z],
      r: [0, 0, tilt], s: scale,
    });
    part('gold', lathe([[0, 0], [0.33, 0.1], [0.52, 0.5], [0.52, 3.1],
      [0.71, 3.35], [0.71, 3.72], [0.40, 3.85], [0.40, 4.0]], 16), 0);
    part('silver', cyl(0.29, 0.38, 1.9, 16), 4.89);
    part('case', cyl(0.57, 0.57, 0.22, 16), 2.8);
    part('silver', cyl(0.54, 0.54, 0.19, 16), 0.72);
  };
  // Two visible rows on stepped trays keep all nine spare tubes distinct in perspective.
  for (let row = 0; row < 2; row++) {
    const count = 5 - row, y = 2.35 + row * 1.35, z = 1.57 - row * 2.55;
    b.add('case', box(5.6, y - 1.96, 1.45), { p: [-4.95, (y + 1.96) / 2, z] });
    for (let i = 0; i < count; i++) {
      const x = -4.95 + (i - (count - 1) / 2) * 1.09;
      b.add('silver', cyl(0.43, 0.45, 0.2, 12), { p: [x, y, z] });
      sample(x, y + 0.07, z, 0.48);
    }
  }
  // A tilted instrument cradle raises the large sample above both rows.
  b.add('rust', box(1.05, 3.4, 1.1, 0.1), { p: [-6.85, 3.53, -1.02] });
  strut(b, 'rust', [-3.0, 2.0, -1.1], [-5.25, 7.7, -1.1], 0.46, 0.8);
  sample(-6.85, 5.12, -0.75, 1.04, -0.58);
  b.add('silver', box(1.55, 0.25, 1.45), { p: [-6.82, 5.11, -0.78], r: [0, 0, -0.58] });

  b.add('base', box(10.0, 7.05, 0.42, 0.12), { p: [2.97, 5.43, 0] });
  return b.build({ gold: paint(0xffc557, { metal: 0.52, rough: 0.32 }), silver: PANEL,
    case: plastic(0x173c54, 0.55, 0.18), base: WHITE, rust: RUST });
}

/** A lumpy icosphere for rocks (same idea as props.js rock). */
function blob(r, seed = 1, lump = 0.4, detail = 2) {
  const g = new THREE.IcosahedronGeometry(r, detail), p = g.attributes.position, rng = makeRng(seed);
  const ph = [rng() * 6, rng() * 6, rng() * 6, rng() * 6];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 2.3 / r + ph[0]) * Math.cos(y * 2.1 / r + ph[1]) + Math.sin(z * 2.7 / r + ph[2]) * 0.6 + Math.sin((x + z) * 5.1 / r + ph[3]) * 0.25;
    const k = 1 + n * lump * 0.5;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/* ---------- habitats ---------- */
/** Glass habitat dome of radius r: white ribs, a lit interior, an airlock porch facing +Z. */
export function habitatDome(r = 9, { lit = 0xffd9a0, seed = 1 } = {}) {
  const b = new ModelBuilder(), rng = makeRng(seed);
  b.add('glass', new THREE.SphereGeometry(r, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2));
  // ribs: meridians and two rings
  const ribs = Math.max(6, Math.round(r * 0.9));
  for (let k = 0; k < ribs; k++) b.add('frame', torus(r, 0.16 + r * 0.01, 5, 20, Math.PI / 2), { r: [0, (k / ribs) * Math.PI * 2, Math.PI / 2] });
  for (const f of [0.38, 0.72]) b.add('frame', torus(r * Math.cos(Math.asin(f)), 0.16 + r * 0.01, 5, 36), { p: [0, r * f, 0], r: [Math.PI / 2, 0, 0] });
  b.add('frame', sphere(r * 0.12, 12, 8), { p: [0, r, 0], s: [1, 0.5, 1] });
  // base ring and floor
  b.add('base', cyl(r * 1.04, r * 1.08, 0.9, 32), { p: [0, 0.45, 0] });
  b.add('floor', cyl(r * 0.98, r * 0.98, 0.1, 28), { p: [0, 0.92, 0] });
  // lit interior: a tower of floors and some garden
  b.add('lit', cyl(r * 0.28, r * 0.32, r * 0.75, 12), { p: [0, 0.9 + r * 0.375, 0] });
  b.add('frame', cyl(r * 0.34, r * 0.34, 0.18, 12), { p: [0, 0.9 + r * 0.42, 0] });
  for (let k = 0; k < 6; k++) { const a = rng() * Math.PI * 2, d = r * (0.45 + rng() * 0.35); b.add(k % 2 ? 'leaf' : 'leaf2', sphere(0.6 + rng() * r * 0.06, 8, 6), { p: [Math.cos(a) * d, 1.4, Math.sin(a) * d], s: [1, 0.8, 1] }); }
  for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.4, d = r * 0.6; b.add('lamp', sphere(0.35, 8, 6), { p: [Math.cos(a) * d, 2.2, Math.sin(a) * d] }); }
  // airlock porch
  b.add('white', cyl(1.8, 1.8, 3.6, 16), { p: [0, 2.0, r + 0.6], r: [Math.PI / 2, 0, 0] });
  b.add('rust', torus(1.85, 0.2, 6, 18), { p: [0, 2.0, r + 2.4] });
  b.add('door', box(1.6, 2.2, 0.2, 0.1, 1), { p: [0, 1.9, r + 2.5] });
  return b.build({ glass: GLASS, frame: WHITE, base: PANEL, floor: plastic(0xcfc6b8, 0.8), lit: glow(lit, 1.3), leaf: LEAF, leaf2: LEAF2, lamp: glow(0xfff2d0, 2.6), white: WHITE, rust: RUST, door: glow(0x9fe0ff, 1.6) });
}

/** A glass transit tube of length len along +Z (from z=0 to z=len), on short legs. */
export function transitTube(len = 20, { r = 1.9, h = 2.6 } = {}) {
  const b = new ModelBuilder();
  b.add('glass', cyl(r, r, len, 18, true), { p: [0, h, len / 2], r: [Math.PI / 2, 0, 0] });
  const n = Math.max(2, Math.round(len / 4));
  for (let k = 0; k <= n; k++) {
    const z = (k / n) * len;
    b.add('frame', torus(r + 0.05, 0.14, 5, 20), { p: [0, h, z] });
    if (k % 2 === 0) b.add('frame', box(0.5, h - 0.2, 0.5, 0.1, 1), { p: [0, (h - 0.2) / 2, z] });
  }
  b.add('lit', box(0.5, 0.12, len, 0.05, 1), { p: [0, h - r + 0.25, len / 2] });
  return b.build({ glass: GLASS, frame: WHITE, lit: glow(0xbfe6ff, 1.8) }, { cast: false });
}

/** Greenhouse: a half-cylinder of glass over rows of green crops, along +Z. */
export function greenhouse({ len = 22, r = 4.2 } = {}) {
  const b = new ModelBuilder();
  b.add('glass', new THREE.CylinderGeometry(r, r, len, 20, 1, true, -Math.PI / 2, Math.PI), { p: [0, 0.5, 0], r: [Math.PI / 2, 0, 0] });
  for (let k = 0; k <= Math.round(len / 3); k++) b.add('frame', torus(r + 0.04, 0.12, 5, 14, Math.PI), { p: [0, 0.5, -len / 2 + k * (len / Math.round(len / 3))] });
  b.add('base', box(r * 2 + 0.6, 0.6, len + 0.6, 0.15, 2), { p: [0, 0.3, 0] });
  for (const x of [-2.2, 0, 2.2]) {
    b.add('soil', box(1.2, 0.35, len - 1.6, 0.1, 1), { p: [x, 0.75, 0] });
    for (let z = -len / 2 + 1.4; z < len / 2 - 1; z += 1.3) b.add(x === 0 ? 'leaf2' : 'leaf', sphere(0.45, 7, 5), { p: [x, 1.15, z], s: [1, 0.8, 1] });
  }
  for (const s of [-1, 1]) b.add('frame', new THREE.CircleGeometry(r, 16, 0, Math.PI), { p: [0, 0.5, s * len / 2] });
  b.add('lamp', box(0.3, 0.12, len - 1, 0.04, 1), { p: [0, 0.5 + r - 0.35, 0] });
  return b.build({ glass: GLASS, frame: WHITE, base: PANEL, soil: SOIL, leaf: LEAF, leaf2: LEAF2, lamp: glow(0xff9adf, 2.2) });
}

/** Habitat module: a white pressure cylinder lying on four legs, with a rust band and windows. */
export function habModule({ len = 9, r = 2.2 } = {}) {
  const b = new ModelBuilder(), y = r + 1.4;
  b.add('white', cyl(r, r, len, 20), { p: [0, y, 0], r: [Math.PI / 2, 0, 0] });
  for (const s of [-1, 1]) b.add('white', sphere(r, 20, 10, 0), { p: [0, y, s * len / 2], s: [1, 1, 0.45] });
  b.add('rust', cyl(r * 1.02, r * 1.02, 0.9, 20, true), { p: [0, y, len * 0.18], r: [Math.PI / 2, 0, 0] });
  for (let k = 0; k < 4; k++) b.add('win', box(0.1, 0.7, 1.1, 0.05, 1), { p: [r * 0.98, y + 0.4, -len * 0.3 + k * 1.6] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { strut(b, 'leg', [sx * r * 0.6, y - r * 0.6, sz * len * 0.32], [sx * (r + 0.6), 0, sz * len * 0.38], 0.28); b.add('leg', cyl(0.5, 0.6, 0.2, 10), { p: [sx * (r + 0.6), 0.1, sz * len * 0.38] }); }
  b.add('solar', box(r * 3.2, 0.12, len * 0.6, 0.04, 1), { p: [0, y + r + 0.5, 0] });
  b.add('leg', box(0.3, 0.6, 0.3, 0.05, 1), { p: [0, y + r + 0.15, 0] });
  return b.build({ white: WHITE, rust: RUST, win: glow(0xffd9a0, 1.6), leg: MAT.steel, solar: SOLAR });
}

/** Landed cargo lander: a squat capsule on four splayed legs. */
export function lander({ h = 9 } = {}) {
  const b = new ModelBuilder(), s = h / 9;
  b.add('white', lathe([[0, 0], [3.2 * s, 0], [3.4 * s, 0.6 * s], [2.6 * s, 4.8 * s], [1.4 * s, 6.2 * s], [0.5 * s, 6.6 * s], [0, 6.7 * s]], 18), { p: [0, 2.4 * s, 0] });
  b.add('rust', cyl(3.25 * s, 3.25 * s, 0.6 * s, 18, true), { p: [0, 2.9 * s, 0] });
  b.add('dark', lathe([[1.2 * s, 0], [1.8 * s, -1.2 * s], [0.9 * s, -1.2 * s]], 14), { p: [0, 2.4 * s, 0] });
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4, ca = Math.cos(a), sa = Math.sin(a);
    strut(b, 'steel', [ca * 2.6 * s, 3.2 * s, sa * 2.6 * s], [ca * 5 * s, 0.3, sa * 5 * s], 0.32 * s);
    strut(b, 'steel', [ca * 3 * s, 2.4 * s, sa * 3 * s], [ca * 4.4 * s, 0.9 * s, sa * 4.4 * s], 0.24 * s);
    b.add('dark', cyl(0.9 * s, 1.0 * s, 0.3, 12), { p: [ca * 5 * s, 0.15, sa * 5 * s] });
  }
  b.add('win', box(1.4 * s, 0.9 * s, 0.3, 0.1, 1), { p: [0, 6.3 * s, 2.2 * s], r: [-0.45, 0, 0] });
  b.add('lamp', sphere(0.3 * s, 8, 6), { p: [0, 9.2 * s, 0] });
  // cargo crates stacked by the lander
  for (const [x, z, y] of [[6.5, 1, 0], [7.8, -1.2, 0], [7, 0, 1.6]]) b.add('crate', box(1.6 * s, 1.6 * s, 1.6 * s, 0.12, 2), { p: [x * s, y * s + 0.8 * s, z * s] });
  return b.build({ white: WHITE, rust: RUST, dark: MAT.dark, steel: MAT.steel, win: glow(0x9fe0ff, 1.4), lamp: glow(0xff3030, 3), crate: plastic(0xd9a066, 0.8) });
}

/** Antenna mast with a dish and a red light. userData.light is the light's own material (blink it). */
export function antennaMast({ h = 18 } = {}) {
  const b = new ModelBuilder();
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) strut(b, 'mast', [x * 1.4, 0, z * 1.4], [x * 0.35, h, z * 0.35], 0.18);
  for (let k = 1; k < 6; k++) { const y = (k / 6) * h, w = 2.8 - (k / 6) * 2.1; b.add('mast', box(w, 0.14, w, 0.03, 1), { p: [0, y, 0] }); }
  b.add('dish', lathe([[0, 0], [1.2, 0.15], [2.4, 0.55], [3.2, 1.1], [3.3, 1.2], [0, 0.3]], 20), { p: [0, h * 0.72, 1.4], r: [-1.1, 0, 0] });
  b.add('mast', cyl(0.08, 0.08, 2.4, 6), { p: [0, h * 0.72 + 0.5, 2.6], r: [-1.1, 0, 0] });
  b.add('mast', cyl(0.12, 0.2, 4, 6), { p: [0, h + 2, 0] });
  b.add('base', box(4, 0.6, 4, 0.15, 2), { p: [0, 0.3, 0] });
  const light = new THREE.MeshStandardMaterial({ color: 0x220808, emissive: 0xff2a1a, emissiveIntensity: 3, roughness: 0.4 }); light.userData.live = true;
  b.add('light', sphere(0.42, 10, 8), { p: [0, h + 4.2, 0] });
  const g = b.build({ mast: plastic(0xe8e4dc, 0.5, 0.3), dish: WHITE, base: PANEL, light });
  g.userData.light = light;
  return g;
}

/** Solar panel array on legs, tilted toward the sun (faces +Z, tilted back). */
export function solarPanel({ w = 6, d = 3.2, tilt = 0.5 } = {}) {
  const b = new ModelBuilder(), y = 1.9, B = (x, yy, z) => new THREE.BoxGeometry(x, yy, z);
  b.add('cell', B(w, 0.12, d), { p: [0, y, 0], r: [tilt, 0, 0] });
  for (let k = 1; k < 4; k++) b.add('frame', B(0.06, 0.15, d + 0.05), { p: [-w / 2 + (k / 4) * w, y + 0.02, 0], r: [tilt, 0, 0] });
  b.add('frame', B(w + 0.1, 0.16, 0.12), { p: [0, y + Math.sin(tilt) * d / 2, -Math.cos(tilt) * d / 2], r: [tilt, 0, 0] });
  for (const sx of [-1, 1]) { b.add('leg', cyl(0.09, 0.1, y + 0.6, 5), { p: [sx * w * 0.36, (y + 0.6) / 2 - 0.3, -0.6] }); b.add('leg', cyl(0.09, 0.1, y - 0.5, 5), { p: [sx * w * 0.36, (y - 0.5) / 2, 0.7] }); }
  return b.build({ cell: SOLAR, frame: plastic(0xe8e4dc, 0.4, 0.4), leg: MAT.steel }, { cast: false });
}

/** Colony flag on a pole: a plain two-colour banner. */
export function colonyFlag({ h = 8, a = 0xc1440e, c = 0xf2efe6 } = {}) {
  const b = new ModelBuilder();
  b.add('pole', cyl(0.1, 0.14, h, 8), { p: [0, h / 2, 0] });
  b.add('pole', sphere(0.2, 8, 6), { p: [0, h + 0.1, 0] });
  b.add('pole', cyl(0.4, 0.5, 0.3, 10), { p: [0, 0.15, 0] });
  // gently waved banner from two strips
  const wave = (y0, y1) => { const pos = [], idx = []; const n = 10; for (let i = 0; i <= n; i++) { const t = i / n, x = 0.15 + t * 3.4, z = Math.sin(t * 5) * 0.22 * t; pos.push(x, y0, z, x, y1, z); if (i) { const q = (i - 1) * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  b.add('a', wave(h - 1.1, h - 0.15)); b.add('c', wave(h - 2.05, h - 1.1));
  const side = m => { const k = m.clone(); k.side = THREE.DoubleSide; return k; };
  return b.build({ pole: MAT.steel, a: side(paint(a, { rough: 0.6, clear: 0 })), c: side(paint(c, { rough: 0.6, clear: 0 })) }, { cast: false });
}

/** The big sign on a frame: text drawn into a canvas texture (made when called). */
export function hiringSign(text = 'MARS: NOW HIRING', { w = 30, h = 7, legs = 8, lines = 1 } = {}) {
  const grp = new THREE.Group(), b = new ModelBuilder();
  for (const sx of [-1, -0.33, 0.33, 1]) strut(b, 'frame', [sx * w * 0.45, 0, -0.4], [sx * w * 0.45, legs + h, -0.4], 0.5);
  for (const sx of [-1, 1]) for (const k of [0, 1, 2]) strut(b, 'frame', [sx * w * 0.45, k * legs / 3, -0.4], [sx * w * 0.15, (k + 1) * legs / 3, -0.4], 0.22);
  b.add('frame', box(w + 1, h + 1, 0.5, 0.15, 2), { p: [0, legs + h / 2, -0.3] });
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * w * 0.17;
    b.add('frame', new THREE.BoxGeometry(0.14, 0.14, 1), { p: [x, legs + h + 0.54, 0.23] });
    b.add('lamp', box(0.7, 0.2, 0.6, 0.05, 1), { p: [x, legs + h + 0.6, 0.8] });
  }
  grp.add(b.build({ frame: plastic(0x2a2026, 0.55, 0.3), lamp: glow(0xfff0c8, 1.8) }));
  const tex = canvasTex(1024, Math.round(1024 * h / w), (g, cw, ch) => {
    g.fillStyle = '#f2efe6'; g.fillRect(0, 0, cw, ch);
    g.fillStyle = '#c1440e'; g.fillRect(0, 0, cw, 22); g.fillRect(0, ch - 22, cw, 22);
    fitText(g, text, cw / 2, ch / 2 + 8, cw - 60, ch - 60, 150 * lines, '"Luckiest Guy", "Arial Black", sans-serif', { fill: '#1f1418', lines });
  }, { repeat: false, aniso: 8 });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.2, roughness: 0.55 }));
  panel.position.set(0, legs + h / 2, 0.0); grp.add(panel);
  return grp;
}

/** Street lamp: a white post with a glowing head, for Main Street and the colony. */
export function lampPost({ h = 7 } = {}) {
  const b = new ModelBuilder();
  b.add('post', cyl(0.12, 0.18, h, 8), { p: [0, h / 2, 0] });
  b.add('post', cyl(0.45, 0.55, 0.4, 10), { p: [0, 0.2, 0] });
  b.add('post', box(0.3, 0.2, 1.8, 0.08, 1), { p: [0, h, 0.7] });
  b.add('lamp', box(0.6, 0.22, 0.9, 0.1, 2), { p: [0, h - 0.15, 1.4] });
  b.add('rust', cyl(0.2, 0.2, 0.5, 8), { p: [0, h * 0.4, 0] });
  return b.build({ post: WHITE, lamp: glow(0xfff0d8, 3), rust: RUST });
}

/* ---------- rocks ---------- */
/** A tall rock spire: a tapered, layered column with a cap rock (tintable). */
export function rockSpire(seed = 1, { h = 26, r = 5 } = {}) {
  const b = new ModelBuilder(), rng = makeRng(seed);
  const g = new THREE.CylinderGeometry(r * 0.38, r, h, 11, 10), p = g.attributes.position;
  const ph = [rng() * 6, rng() * 6, rng() * 6];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), t = (y + h / 2) / h;
    const k = 1 + Math.sin(a * 3 + ph[0] + t * 4) * 0.12 + Math.sin(t * 19 + ph[1]) * 0.07 + Math.sin(a * 5 + ph[2]) * 0.06;
    p.setXYZ(i, x * k + Math.sin(t * 3 + ph[2]) * r * 0.15, y, z * k);
  }
  g.computeVertexNormals();
  b.add('rock', g, { p: [0, h / 2, 0] });
  b.add('cap', blob(r * 0.55, seed * 3, 0.4, 1), { p: [Math.sin(3 + ph[2]) * r * 0.15, h + r * 0.15, 0], s: [1.3, 0.55, 1.2] });
  b.add('rock', blob(r * 1.3, seed * 5, 0.5, 1), { p: [0, r * 0.15, 0], s: [1, 0.4, 1.1] });
  return b.build({ rock: tintable(0xa64a26, 0.95), cap: tintable(0x7a3b22, 0.95) });
}

/** A flat-topped mesa or butte with layered sides (tintable). */
export function mesa(seed = 1, { r = 20, h = 22 } = {}) {
  const b = new ModelBuilder(), rng = makeRng(seed);
  const layers = 4;
  for (let k = 0; k < layers; k++) {
    const t = k / layers, rad = r * (1 - t * 0.22) * (0.95 + rng() * 0.1), th = h / layers;
    const g = blob(1, seed * 7 + k, 0.35, 2); g.scale(rad, th * 0.62, rad * (0.85 + rng() * 0.3));
    b.add(k % 2 ? 'b' : 'a', g, { p: [(rng() - 0.5) * r * 0.08, th * (k + 0.5), (rng() - 0.5) * r * 0.08], r: [0, rng() * 6, 0] });
  }
  b.add('top', cyl(r * 0.7, r * 0.76, 0.6, 16), { p: [0, h * 0.96, 0] });
  return b.build({ a: tintable(0xa64a26, 0.95), b: tintable(0x8e3d20, 0.95), top: tintable(0xd2713a, 0.95) });
}

/** A rust boulder (tintable). */
export function boulder(seed = 1, { r = 1.5 } = {}) {
  const b = new ModelBuilder();
  const g = blob(r, seed, 0.55, 1); g.scale(1, 0.7, 1.15);
  b.add('rock', g, { p: [0, r * 0.35, 0] });
  return b.build({ rock: tintable(0x9a4424, 0.95) });
}

/* ---------- sky ---------- */
/** The planet Earth, small and blue, drawn without fog (place it far away). */
export function earth(r = 22) {
  const tex = canvasTex(512, 256, (g, w, h) => {
    const rng = makeRng(7);
    g.fillStyle = '#2f7fe0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4fae5a';
    for (let k = 0; k < 9; k++) { const x = rng() * w, y = h * (0.2 + rng() * 0.6); g.beginPath(); g.ellipse(x, y, 20 + rng() * 50, 14 + rng() * 30, rng() * 3, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let k = 0; k < 18; k++) { const x = rng() * w, y = rng() * h; g.beginPath(); g.ellipse(x, y, 30 + rng() * 60, 4 + rng() * 6, rng() * 0.6 - 0.3, 0, Math.PI * 2); g.fill(); }
    g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14);
  }, { aniso: 4 });
  const grp = new THREE.Group();
  const ball = new THREE.Mesh(sphere(r, 32, 20), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
  const halo = new THREE.Mesh(sphere(r * 1.12, 24, 16), new THREE.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.22, fog: false, depthWrite: false, side: THREE.BackSide }));
  grp.add(ball, halo);
  return grp;
}

/* ---------- obstacle models ---------- */
/** Six-wheeled rover with a camera mast, a solar deck, and a post for a roof sign. About 4.4 m long, facing +Z. */
export function rover() {
  const b = new ModelBuilder();
  b.add('body', box(2.4, 1.1, 3.6, 0.35, 3), { p: [0, 1.45, 0] });
  b.add('solar', box(3.0, 0.14, 3.8, 0.05, 1), { p: [0, 2.15, -0.15] });
  b.add('white', box(3.1, 0.12, 3.9, 0.05, 1), { p: [0, 2.06, -0.15] });
  for (const sx of [-1, 1]) for (const z of [-1.5, 0, 1.5]) {
    b.add('tyre', cyl(0.62, 0.62, 0.55, 16), { p: [sx * 1.55, 0.62, z], r: [0, 0, Math.PI / 2] });
    b.add('hub', cyl(0.28, 0.28, 0.6, 10), { p: [sx * 1.6, 0.62, z], r: [0, 0, Math.PI / 2] });
    strut(b, 'steel', [sx * 1.0, 1.2, z * 0.7], [sx * 1.5, 0.75, z], 0.18);
  }
  strut(b, 'steel', [0.6, 2.1, 1.2], [0.6, 3.8, 1.3], 0.18);
  b.add('white', box(0.9, 0.6, 0.7, 0.15, 2), { p: [0.6, 4.05, 1.35] });
  for (const sx of [-1, 1]) b.add('eye', sphere(0.15, 8, 6), { p: [0.6 + sx * 0.22, 4.08, 1.72] });
  b.add('rust', box(2.45, 0.22, 3.65, 0.06, 1), { p: [0, 1.0, 0] });
  b.add('steel', cyl(0.05, 0.05, 1.6, 5), { p: [-0.8, 3.0, -1.4] });
  b.add('lamp', sphere(0.14, 8, 6), { p: [-0.8, 3.85, -1.4] });
  b.add('steel', cyl(0.06, 0.06, 1.0, 5), { p: [0, 2.7, -0.2] });   // the roof sign's post
  const g = b.build({ body: WHITE, white: WHITE, solar: SOLAR, tyre: MAT.rubber, hub: plastic(0xc8ccd4, 0.4, 0.6), steel: MAT.steel, eye: glow(0x46d6ff, 3), rust: matteOf(RUST), lamp: glow(0xffb020, 4) });
  joinSolids(g); return g;
}

const DEVIL_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
const DEVIL_VEIL = [...new THREE.Color(0xd9824a).toArray(), 0.3], DEVIL_BAND = [...new THREE.Color(0xb5532a).toArray(), 0.48];   // color and opacity
/** Rust dust devil: a tall tapered translucent swirl that spins itself. One mesh: each part's color and opacity are in the geometry. */
export function dustdevil() {
  const grp = new THREE.Group(), b = new ModelBuilder(), H = 16;
  b.add('veil', lathe([[0.7, 0], [1.0, 1.5], [1.3, 4], [1.9, 8], [3.0, 12], [4.8, H]], 18));
  b.add('veil', lathe([[0.4, 0], [0.7, 2], [1.0, 6], [1.6, 10], [2.6, 14]], 14), { r: [0, 0.6, 0] });
  const spiral = (r0, r1, turns, ph) => { const pts = []; for (let i = 0; i <= 40; i++) { const t = i / 40, a = t * turns * Math.PI * 2 + ph, r = r0 + (r1 - r0) * t * t; pts.push([Math.cos(a) * r, t * H * 0.95, Math.sin(a) * r]); } return pts; };
  b.add('band', tube(spiral(0.9, 4.4, 3.4, 0), 0.24, 120, 5));
  b.add('band', tube(spiral(0.7, 3.6, 2.8, 2.4), 0.2, 100, 5));
  b.add('band', cyl(2.4, 3.0, 0.6, 14, true), { p: [0, 0.3, 0] });
  const swirl = new THREE.Mesh(mergeGeometries(b.build({}).children.map(({ name, geometry }) => {
    const n = geometry.attributes.position.count, look = name === 'veil' ? DEVIL_VEIL : DEVIL_BAND, colors = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) colors.set(look, i * 4);
    return geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  })), DEVIL_MAT);
  swirl.renderOrder = 5; grp.add(swirl);
  swirl.onBeforeRender = () => { swirl.rotation.y = performance.now() * -0.006; };
  return grp;
}

/* ---------- the gags ---------- */
const STEEL = plastic(0xc9ced6, 0.22, 0.95), STEEL_DARK = plastic(0x8d96a6, 0.3, 0.9), BRONZE = plastic(0x8a6a44, 0.45, 0.7);

/** A roof placard, lettered both sides (canvas made when called). */
function placard(source, bg, fg, w, h, y) {
  const tex = canvasTex(512, 176, (g, cw, ch) => {
    g.fillStyle = bg; g.fillRect(0, 0, cw, ch); g.strokeStyle = fg; g.lineWidth = 10; g.strokeRect(8, 8, cw - 16, ch - 16);
    const text = translate(source);
    let s = 110; g.font = `${s}px "Luckiest Guy", "Arial Black", sans-serif`; while (g.measureText(text).width > cw - 50 && s > 4) { s -= 4; g.font = `${s}px "Luckiest Guy", "Arial Black", sans-serif`; }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fg; g.fillText(text, cw / 2, ch / 2 + 6);
  }, { repeat: false, aniso: 4 });
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.6 });
  return new THREE.Mesh(mergeGeometries([1, -1].map(s => new THREE.PlaneGeometry(w, h).rotateY(s * Math.PI / 2).translate(s * 0.07, y, 0))), mat);
}

/** The rover, now a robotaxi: same body, a lit roof sign. */
export function robotaxi() {
  const g = rover();
  g.add(placard('ROBOTAXI', '#1a1d29', '#46d6ff', 3.0, 1.0, 3.6));
  return g;
}

/** Cargo crate (same size as the stock crate), stencilled as premium oxygen. */
export function oxyCrate() {
  const b = new ModelBuilder();
  b.add('w', box(1.9, 1.9, 1.9, 0.12, 2), { p: [0, 0.95, 0] });
  for (const s of [1, -1]) b.add('t', box(2.0, 0.22, 2.0, 0.05, 1), { p: [0, 0.95 + s * 0.78, 0] });
  const g = b.build({ w: plastic(0xf2efe6, 0.6), t: matteOf(RUST) }); joinSolids(g);
  const tex = canvasTex(256, 160, (c, w, h) => { c.fillStyle = '#f2efe6'; c.fillRect(0, 0, w, h); c.fillStyle = '#1f6bff'; c.font = '86px "Arial Black", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('O2', w / 2, h * 0.38); c.fillStyle = '#c1440e'; c.font = '32px "Arial Black", sans-serif'; paintLabel(c, 'PREMIUM', w / 2, h * 0.8, w - 12); }, { repeat: false, aniso: 4 });
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
  g.add(new THREE.Mesh(mergeGeometries([0, 1, 2, 3].map(k => new THREE.PlaneGeometry(1.5, 0.94).translate(0, 0.95, 0.96).rotateY(k * Math.PI / 2))), mat));
  return g;
}

/** A stainless steel megarocket, about h metres tall (booster and ship), on y = 0.
    userData.chunks: debris pieces as [geometry, material] for the explosion. */
export function megaRocket({ h = 72 } = {}) {
  const b = new ModelBuilder(), s = h / 72, R = 4.5 * s;
  // booster
  b.add('steel', cyl(R, R, 38 * s, 28), { p: [0, 19 * s, 0] });
  for (let k = 1; k < 8; k++) b.add('seam', cyl(R * 1.004, R * 1.004, 0.18 * s, 28, true), { p: [0, k * 4.8 * s, 0] });
  b.add('dark', cyl(R * 0.92, R * 0.8, 1.6 * s, 20), { p: [0, -0.8 * s, 0] });
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; b.add('dark', box(2.2 * s, 2.6 * s, 0.3 * s, 0.05, 1), { p: [Math.cos(a) * (R + 0.4 * s), 36 * s, Math.sin(a) * (R + 0.4 * s)], r: [0, -a + Math.PI / 2, 0] }); }
  // interstage and ship
  b.add('dark', cyl(R, R, 1.2 * s, 28), { p: [0, 38.6 * s, 0] });
  b.add('steel', lathe([[R, 0], [R, 22 * s], [R * 0.96, 25 * s], [R * 0.78, 28.5 * s], [R * 0.46, 31.5 * s], [R * 0.12, 33.2 * s], [0, 33.5 * s]], 28), { p: [0, 39.2 * s, 0] });
  for (const sx of [-1, 1]) { b.add('flap', box(0.3 * s, 5.5 * s, 3.2 * s, 0.1, 1), { p: [sx * (R + 0.2 * s), 42.5 * s, 0] }); b.add('flap', box(0.3 * s, 3.6 * s, 2.0 * s, 0.1, 1), { p: [sx * (R * 0.7 + 0.2 * s), 66 * s, 0], r: [0, 0, sx * 0.35] }); }
  b.add('tiles', lathe2([[R * 1.006, 0], [R * 1.006, 22 * s], [R * 0.97, 25 * s], [R * 0.8, 28.5 * s], [R * 0.48, 31.5 * s], [R * 0.14, 33.1 * s]], 28, 0, Math.PI), { p: [0, 39.2 * s, 0], r: [0, Math.PI / 2, 0] });
  const g = b.build({ steel: STEEL, seam: STEEL_DARK, dark: MAT.dark, flap: STEEL_DARK, tiles: plastic(0x1b1c20, 0.7) });
  const chunks = [
    [new THREE.CylinderGeometry(R, R, 6 * s, 14, 1, true, 0, 2.2), STEEL], [new THREE.CylinderGeometry(R, R, 4 * s, 14, 1, true, 0, 1.6), STEEL],
    [new THREE.BoxGeometry(0.3 * s, 5 * s, 3 * s), STEEL_DARK], [new THREE.ConeGeometry(R * 0.6, 5 * s, 14), STEEL], [new THREE.CylinderGeometry(R, R, 3 * s, 14, 1, true, 0, 2.8), STEEL],
  ];
  g.userData.chunks = chunks; g.userData.h = 72.7 * s; g.userData.R = R;
  return g;
}
/** The lathe helper in build.js turns a full circle; the heat-tile half-shell needs phi limits. */
function lathe2(profile, seg, phiStart, phiLen) { return new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(p[0], p[1])), seg, phiStart, phiLen); }

/** The launch tower: a square lattice with two arms ("chopsticks") reaching toward +Z. About h tall. */
export function launchTower({ h = 92 } = {}) {
  const b = new ModelBuilder(), w = 9;
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) b.add('steel', box(0.9, h, 0.9, 0.05, 1), { p: [x * w / 2, h / 2, z * w / 2] });
  for (let y = 4; y < h; y += 7) {
    const rise = Math.min(7, h - y);
    for (const [x0, z0, x1, z1] of [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]]) {
      b.add('steel', box(Math.abs(x1 - x0) * w / 2 + 0.5 || 0.5, 0.4, Math.abs(z1 - z0) * w / 2 + 0.5 || 0.5, 0.05, 1), { p: [(x0 + x1) * w / 4, y, (z0 + z1) * w / 4] });
    }
    const d = new THREE.BoxGeometry(0.3, Math.hypot(w, rise), 0.3);
    d.rotateZ(Math.atan2(w, rise));
    for (const side of [-1, 1]) b.add('steel', d, { p: [0, y + rise / 2, side * w / 2] });
  }
  for (const sx of [-1, 1]) b.add('arm', box(1.4, 2.6, 16, 0.2, 1), { p: [sx * 5.5, h * 0.72, 10], r: [0, sx * -0.18, 0] });
  b.add('arm', box(w + 2, 3, 3, 0.2, 1), { p: [0, h * 0.72, w / 2 + 1] });
  b.add('steel', box(w + 1, 0.5, w + 1), { p: [0, h, 0] });
  b.add('steel', cyl(0.25, 0.4, 0.8, 8), { p: [0, h + 0.5, 0] });
  b.add('lamp', sphere(0.6, 10, 8), { p: [0, h + 1.2, 0] });
  b.add('base', box(w + 4, 2, w + 4, 0.2, 1), { p: [0, 1, 0] });
  return b.build({ steel: plastic(0x4a4f5a, 0.5, 0.6), arm: plastic(0x2a2d36, 0.5, 0.5), lamp: glow(0xff2a1a, 3.5), base: PANEL });
}

/** The founder in bronze on a plinth, crowned and caped, his right arm raised along +Z and up by `pitch`.
    About h tall including the plinth. userData.plinth = { y, z, w, h } for the lettering on its front. */
export function founderStatue({ h = 44, pitch = 0.75 } = {}) {
  const b = new ModelBuilder(), P = h * 0.16, s = (h - P) / 8.2, Y = v => P + v * s;
  b.add('stone', box(2.8 * s, P - 1.2, 2.8 * s, 0.2, 2), { p: [0, (P - 1.2) / 2, 0] });
  b.add('trim', box(3.1 * s, 1.2, 3.1 * s, 0.2, 2), { p: [0, P - 0.6, 0] });
  b.add('stone', box(3.5 * s, 1.0, 3.5 * s, 0.2, 2), { p: [0, 0.5, 0] });
  // legs, coat, torso
  for (const sx of [-1, 1]) { b.add('bronze', cyl(0.42 * s, 0.36 * s, 3.4 * s, 10), { p: [sx * 0.55 * s, Y(1.8), 0] }); b.add('bronze', box(0.8 * s, 0.4 * s, 1.4 * s, 0.15, 2), { p: [sx * 0.55 * s, Y(0.2), 0.25 * s] }); }
  b.add('bronze', loft([{ z: 0, w: 1.15 * s, h: 0.72 * s, y: 0, n: 2.6 }, { z: 2.0 * s, w: 1.25 * s, h: 0.8 * s, y: 0, n: 2.6 }, { z: 3.6 * s, w: 1.45 * s, h: 0.85 * s, y: 0, n: 2.8 }], 18, 3), { p: [0, Y(3.3), 0], r: [-Math.PI / 2, 0, 0] });
  b.add('bronze', sphere(0.62 * s, 16, 12), { p: [0, Y(7.55), 0.05 * s] });
  b.add('bronze', cyl(0.3 * s, 0.36 * s, 0.6 * s, 10), { p: [0, Y(7.0), 0] });
  // the crown
  b.add('gold', cyl(0.62 * s, 0.58 * s, 0.45 * s, 16, true), { p: [0, Y(8.2), 0] });
  for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; b.add('gold', cone(0.14 * s, 0.5 * s, 6), { p: [Math.sin(a) * 0.6 * s, Y(8.6), Math.cos(a) * 0.6 * s] }); }
  // the cape: a curved sheet behind the shoulders
  b.add('cape', new THREE.CylinderGeometry(1.05 * s, 1.5 * s, 3.8 * s, 14, 1, true, Math.PI * 0.75, Math.PI * 0.5), { p: [0, Y(5.0), 0.1 * s] });
  // the left arm on the hip, the right arm pointing at the sky (at Earth)
  b.add('bronze', tube([[-1.35 * s, Y(6.6), 0], [-1.9 * s, Y(5.4), 0.2 * s], [-1.2 * s, Y(4.5), 0.5 * s]], 0.3 * s, 10, 8));
  const sh = [1.35 * s, Y(6.6), 0], L = 3.4 * s, ex = sh[0] + 0.15 * s, ey = sh[1] + Math.sin(pitch) * L, ez = Math.cos(pitch) * L;
  b.add('bronze', tube([sh, [sh[0] + 0.1 * s, sh[1] + Math.sin(pitch) * L * 0.5, Math.cos(pitch) * L * 0.5], [ex, ey, ez]], 0.32 * s, 10, 8));
  b.add('bronze', sphere(0.36 * s, 10, 8), { p: [ex, ey, ez] });
  const fl = 1.0 * s; b.add('bronze', cyl(0.11 * s, 0.13 * s, fl, 6), { p: [ex, ey + Math.sin(pitch) * fl * 0.5, ez + Math.cos(pitch) * fl * 0.5], r: [Math.PI / 2 - pitch, 0, 0] });
  const g = b.build({ stone: plastic(0xe8e2d6, 0.7), trim: RUST, bronze: BRONZE, gold: paint(0xe8b923, { rough: 0.25, metal: 0.9 }), cape: new THREE.MeshStandardMaterial({ color: 0xb01828, roughness: 0.7, side: THREE.DoubleSide }) });
  // The crater floor rises through the lower corners. Fit the plaques on the exposed stone below the trim.
  g.userData.plinth = { y: P - 3.2, z: 1.4 * s + 0.06, w: 1.8 * s, h: 3.6 };
  return g;
}

/** An angular stainless pickup, about 5.9 m long, nose to +Z (window panel at userData.window, local). */
export function wedgeTruck() {
  const b = new ModelBuilder();
  // the body as a few flat-sided slabs: a wedge in profile
  const prof = [[-2.95, 0.55], [-2.95, 1.35], [-0.1, 1.95], [2.95, 1.2], [2.95, 0.55]];
  const shape = new THREE.Shape(); prof.forEach(([z, y], k) => k ? shape.lineTo(z, y) : shape.moveTo(z, y));
  const g0 = new THREE.ExtrudeGeometry(shape, { depth: 2.1, bevelEnabled: false }); g0.translate(0, 0, -1.05); g0.rotateY(Math.PI / 2);
  b.add('steel', g0);
  for (const sx of [-1, 1]) for (const z of [-1.9, 1.9]) { b.add('tyre', cyl(0.48, 0.48, 0.4, 14), { p: [sx * 0.95, 0.48, z], r: [0, 0, Math.PI / 2] }); b.add('dark', box(0.12, 0.3, 1.5, 0.04, 1), { p: [sx * 1.06, 1.0, z] }); }
  b.add('lamp', box(1.9, 0.08, 0.06, 0.02, 1), { p: [0, 1.22, 2.98] });
  b.add('red', box(1.9, 0.08, 0.06, 0.02, 1), { p: [0, 1.3, -2.98] });
  const g = b.build({ steel: plastic(0xb8bec8, 0.3, 0.9), tyre: MAT.rubber, dark: MAT.dark, lamp: glow(0xffffff, 3), red: glow(0xff2a2a, 2) });
  // the windscreen: from (z 2.95, y 1.2) up to (z -0.1, y 1.95), lettered by the track
  const a = [0, 1.2, 2.95], c = [0, 1.95, -0.1];
  g.userData.window = { c: [0, (a[1] + c[1]) / 2 + 0.03, (a[2] + c[2]) / 2 + 0.01], w: 1.7, h: Math.hypot(a[1] - c[1], a[2] - c[2]) * 0.62, tilt: Math.atan2(a[2] - c[2], a[1] - c[1]) };
  return g;
}

/** A company store: a pressurised shed with a tall false front facing +Z (lettered by the track). */
export function companyStore({ w = 16, d = 10 } = {}) {
  const b = new ModelBuilder();
  b.add('white', cyl(d / 2, d / 2, w, 20, false, 0, Math.PI), { p: [0, 0.4, -d / 2 - 0.4], r: [0, 0, Math.PI / 2] });
  b.add('front', box(w + 1, 9, 0.6, 0.1, 1), { p: [0, 4.5, 0] });
  b.add('rust', box(w + 1.6, 0.8, 1.0, 0.1, 1), { p: [0, 9.1, 0.1] });
  b.add('door', box(3.2, 3.6, 0.3, 0.1, 1), { p: [0, 1.8, 0.35] });
  for (const sx of [-1, 1]) b.add('win', box(3.6, 2.2, 0.2, 0.1, 1), { p: [sx * 5, 2.4, 0.35] });
  b.add('rust', box(w + 1, 0.4, 2.6, 0.08, 1), { p: [0, 4.0, 1.4] });
  return b.build({ white: WHITE, front: plastic(0xe9e4d8, 0.7), rust: RUST, door: glow(0x9fe0ff, 1.2), win: glow(0xffd9a0, 1.4) });
}

/** A tall flag pole with a rigid banner panel (the track letters it). Banner centre at userData.flag (local). */
export function bigFlagPole({ h = 20, fw = 13, fh = 6.5 } = {}) {
  const b = new ModelBuilder();
  b.add('pole', cyl(0.22, 0.32, h, 10), { p: [0, h / 2, 0] });
  b.add('pole', sphere(0.45, 10, 8), { p: [0, h + 0.2, 0] });
  b.add('pole', cyl(1.2, 1.4, 0.6, 12), { p: [0, 0.3, 0] });
  const g = b.build({ pole: MAT.steel });
  g.userData.flag = { x: fw / 2 + 0.3, y: h - fh / 2 - 0.4, w: fw, h: fh };
  return g;
}

/** The terraforming biodome: a geodesic glass dome of radius r and height h centred on y = 0, with white struts.
    keep(x, y, z) gets each glass triangle's centre (local) and returns false to leave that pane out, which is how the
    track cuts the two portals the road drives through. Struts follow the kept panes only. */
export function geoDome(r = 40, { h = 24, rings = 9, segs = 40, keep = () => true, tint = 0xcff7e4 } = {}) {
  const b = new ModelBuilder();
  const P = (k, j) => { const phi = (k / rings) * Math.PI / 2, a = ((j + (k % 2) * 0.5) / segs) * Math.PI * 2, c = Math.cos(phi); return [Math.cos(a) * r * c, Math.sin(phi) * h, Math.sin(a) * r * c]; };
  const pos = [], edges = new Map();
  const edge = (u, v) => { const key = u < v ? u + '|' + v : v + '|' + u; if (!edges.has(key)) edges.set(key, [u, v]); };
  const vid = (k, j) => k >= rings ? 'top' : k + ':' + ((j % segs) + segs) % segs;
  const at = id => { if (id === 'top') return [0, h, 0]; const [k, j] = id.split(':').map(Number); return P(k, j); };
  const tri = (A, B, C) => {
    const a = at(A), bb = at(B), c = at(C), cx = (a[0] + bb[0] + c[0]) / 3, cy = (a[1] + bb[1] + c[1]) / 3, cz = (a[2] + bb[2] + c[2]) / 3;
    if (!keep(cx, cy, cz)) return;
    pos.push(...a, ...bb, ...c); edge(A, B); edge(B, C); edge(C, A);
  };
  for (let k = 0; k < rings; k++) for (let j = 0; j < segs; j++) {
    if (k === rings - 1) { tri(vid(k, j), vid(k, j + 1), 'top'); continue; }
    if (k % 2 === 0) { tri(vid(k, j), vid(k, j + 1), vid(k + 1, j)); tri(vid(k, j + 1), vid(k + 1, j + 1), vid(k + 1, j)); }
    else { tri(vid(k, j), vid(k, j + 1), vid(k + 1, j + 1)); tri(vid(k, j), vid(k + 1, j + 1), vid(k + 1, j)); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  b.add('glass', g);
  for (const [u, v] of edges.values()) strut(b, 'frame', at(u), at(v), 0.34);
  for (const id of new Set([...edges.values()].flat())) b.add('frame', sphere(0.42, 6, 4), { p: at(id) });
  const glass = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.06, metalness: 0.25, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, envMapIntensity: 1.8 });
  return b.build({ glass, frame: WHITE });
}

/** Irrigated strawberry tower with three concentric beds and a capped nutrient riser. */
export function nutrientTower() {
  const b = new ModelBuilder();
  b.add('tank', cyl(1.9, 2.05, 0.8, 16), { p: [0, 0.4, 0] });
  b.add('pipe', cyl(0.24, 0.24, 5.6, 8), { p: [0, 3.1, 0] });
  for (let tier = 0; tier < 3; tier++) {
    const r = 2.05 - tier * 0.27, y = 1.25 + tier * 1.65;
    b.add('tank', cyl(r, r - 0.47, 0.6, 16), { p: [0, y, 0] });
    for (let k = 0; k < 7; k++) {
      const a = (k + tier * 0.4) * Math.PI * 2 / 7, x = Math.sin(a) * r, z = Math.cos(a) * r;
      b.add('leaf', sphere(0.64, 7, 5), { p: [x * 0.82, y + 0.56, z * 0.82], s: [1, 0.54, 1] });
      b.add('fruit', sphere(0.35, 7, 5), { p: [x, y + 0.12, z], s: [0.85, 1.12, 0.85] });
    }
  }
  b.add('pipe', cyl(0.7, 0.45, 0.34, 8), { p: [0, 5.95, 0] });
  return b.build({ tank: WHITE, pipe: PANEL, leaf: plastic(0x278a4b, 0.68), fruit: plastic(0xe43840, 0.45) });
}

/* ---------- the X and Grok gags ---------- */
const X_BLUE = plastic(0x1d9bf0, 0.35), INK = plastic(0x1f1418, 0.55, 0.2), CARD = plastic(0xf7f9f9, 0.5);

/** A slab cut from a 2D outline (pairs of [x, y]), `depth` thick and centred on z = 0, with softened edges. */
function slab(outline, depth, bevel = 0.18) {
  const s = new THREE.Shape(); outline.forEach(([x, y], k) => k ? s.lineTo(x, y) : s.moveTo(x, y));
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  return g;
}
/** A rounded rectangle outline, w by h, centred on the origin. */
function roundRect(w, h, r, seg = 4) {
  const pts = [];
  for (const [cx, cy, a0] of [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI], [w / 2 - r, -h / 2 + r, Math.PI * 1.5]])
    for (let k = 0; k <= seg; k++) { const a = a0 + (k / seg) * Math.PI / 2; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return pts;
}

/** The paid checkmark: a scalloped blue badge, r across the lobes, with a white tick standing proud of both faces.
    Faces +Z, centred on its middle. */
export function verifiedBadge({ r = 4.2, depth = 1.1 } = {}) {
  const b = new ModelBuilder(), pts = [];
  for (let k = 0; k < 128; k++) { const a = (k / 128) * Math.PI * 2; const rr = r * (0.94 + 0.06 * Math.cos(a * 8)); pts.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
  b.add('blue', slab(pts, depth, 0.22));
  // the tick: a short arm and a long arm meeting low and left of centre, through the badge so it shows on both faces
  const t = r * 0.19, arm = (x0, y0, x1, y1) => {
    const len = Math.hypot(x1 - x0, y1 - y0) * r + t;
    b.add('white', box(len, t, depth + 0.36, t * 0.45, 2), { p: [(x0 + x1) / 2 * r, (y0 + y1) / 2 * r, 0], r: [0, 0, Math.atan2(y1 - y0, x1 - x0)] });
  };
  const B = [-0.1, -0.3];
  arm(-0.42, 0.02, B[0], B[1]);
  arm(B[0], B[1], 0.44, 0.36);
  return b.build({ blue: X_BLUE, white: plastic(0xffffff, 0.4) });
}

/** A swing price tag, w by h, its pointed end (with a brass grommet) to +x. The track letters the card. */
export function priceTag({ w = 12, h = 5 } = {}) {
  const b = new ModelBuilder(), p = h * 0.5;
  b.add('card', slab([[-w / 2, -h / 2], [w / 2 - p, -h / 2], [w / 2, 0], [w / 2 - p, h / 2], [-w / 2, h / 2]], 0.3, 0.08));
  b.add('brass', torus(h * 0.1, h * 0.035, 6, 14), { p: [w / 2 - p * 0.5, 0, 0] });
  return b.build({ card: CARD, brass: plastic(0xd6a640, 0.35, 0.6) });
}

/** The colony headquarters: a chunky white block, w wide, h tall, d deep, facing +Z, with rust trim, lit window rows, a
    porch, and a steel frame on the roof to carry the letter (the track adds it). It stands on a concrete podium reaching
    `plinth` metres down, for sloping ground, with a forecourt in front. userData.x is where the letter's centre goes and
    how big it is. */
export function colonyHQ({ w = 30, h = 16, d = 16, plinth = 0 } = {}) {
  const b = new ModelBuilder();
  b.add('wall', box(w, h, d, 0.6, 2), { p: [0, h / 2, 0] });
  b.add('base', box(w + 1.2, 1.4, d + 1.2, 0.3, 1), { p: [0, 0.7, 0] });
  if (plinth > 0) {
    b.add('podium', box(w + 6, plinth + 1, d + 12, 0.4, 1), { p: [0, -(plinth + 1) / 2 + 0.2, 2.5] });
    b.add('rust', box(w + 6.3, 0.45, d + 12.3, 0.15, 1), { p: [0, 0.05, 2.5] });
  }
  b.add('rust', box(w + 0.8, 1.3, d + 0.8, 0.3, 1), { p: [0, h - 0.4, 0] });
  b.add('rust', box(w + 0.4, 0.5, d + 0.4, 0.15, 1), { p: [0, h * 0.36, 0] });
  for (const sx of [-1, 1]) b.add('rust', box(1.2, h - 1, 1.2, 0.2, 1), { p: [sx * (w / 2 - 0.1), h / 2, d / 2 - 0.1] });
  // window bands on the front and both ends
  for (const [y, hh] of [[h * 0.56, 1.9], [h * 0.78, 1.9]]) {
    for (let k = 0; k < 7; k++) b.add('win', box(2.6, hh, 0.3, 0.12, 1), { p: [(k - 3) * (w - 4) / 7, y, d / 2 + 0.05] });
    for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) b.add('win', box(0.3, hh, 2.6, 0.12, 1), { p: [sx * (w / 2 + 0.05), y, (k - 1) * (d - 5) / 3] });
  }
  // the porch: glass doors under a rust canopy on two posts
  b.add('door', box(6, 3.8, 0.3, 0.12, 1), { p: [0, 1.9 + 0.8, d / 2 + 0.05] });
  b.add('rust', box(9, 0.5, 3.6, 0.15, 1), { p: [0, 5.2, d / 2 + 1.7] });
  for (const sx of [-1, 1]) b.add('wall', cyl(0.22, 0.22, 4.4, 8), { p: [sx * 4, 3, d / 2 + 3.2] });
  // roof clutter: two service boxes
  for (const [x, z] of [[-w * 0.36, -d * 0.2], [w * 0.38, -d * 0.25]]) b.add('base', box(3.4, 1.6, 2.6, 0.2, 1), { p: [x, h + 0.8, z] });
  // the frame that carries the letter: two trussed legs and a walkway
  const X = { y: h + 9.8, s: 15 };
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) strut(b, 'steel', [sx * 4.2, h, sz * 1.1 - 1.2], [sx * 3.1, X.y - 1.5, sz * 0.6 - 1.2], 0.36);
    for (let k = 0; k < 3; k++) strut(b, 'steel', [sx * (4.2 - k * 0.36), h + k * 2.7, -2.3], [sx * (3.8 - k * 0.36), h + (k + 1) * 2.7, -0.1], 0.18);
  }
  b.add('steel', box(14, 0.4, 2.2, 0.1, 1), { p: [0, h + 2.2, -1.2] });
  const g = b.build({ wall: plastic(0xe9e4d8, 0.7), base: plastic(0xb9b2a6, 0.8), podium: plastic(0xcfc6b8, 0.9), rust: RUST, win: glow(0xffd9a0, 1.4), door: glow(0x9fe0ff, 1.2), steel: plastic(0x6b6f78, 0.6) });
  g.userData.x = X;
  return g;
}

/** The rooftop letter: a chunky X, s across, one thick stroke and one thin like the mark, in a dark rim. Faces +Z,
    centred on its middle. Returns { face, rim } groups: the face is what the track lights. */
export function rooftopX({ s = 15 } = {}) {
  const face = new ModelBuilder(), rim = new ModelBuilder(), len = s * 1.36;
  face.add('face', box(len, s * 0.2, 1.0, 0.3, 2), { r: [0, 0, -Math.PI / 4] });
  face.add('face', box(len * 0.98, s * 0.09, 1.1, 0.2, 2), { r: [0, 0, Math.PI / 4] });
  rim.add('rim', box(len + 0.8, s * 0.2 + 0.8, 0.8, 0.3, 1), { p: [0, 0, -0.45], r: [0, 0, -Math.PI / 4] });
  rim.add('rim', box(len * 0.98 + 0.8, s * 0.09 + 0.8, 0.8, 0.2, 1), { p: [0, 0, -0.45], r: [0, 0, Math.PI / 4] });
  return { face: face.build({ face: new THREE.MeshStandardMaterial({ color: 0xf4f6fa, emissive: 0xe8f1ff, emissiveIntensity: 1, roughness: 0.4 }) }), rim: rim.build({ rim: INK }) };
}

/** A padlock, about h tall, facing +Z: a chunky gold body and a steel shackle. */
export function padlock({ h = 4 } = {}) {
  const b = new ModelBuilder(), bw = h * 0.72, bh = h * 0.56;
  b.add('gold', box(bw, bh, h * 0.32, h * 0.08, 2), { p: [0, bh / 2, 0] });
  b.add('steel', torus(bw * 0.3, h * 0.07, 8, 18, Math.PI), { p: [0, bh, 0] });
  for (const sx of [-1, 1]) b.add('steel', cyl(h * 0.07, h * 0.07, h * 0.12, 8), { p: [sx * bw * 0.3, bh + h * 0.02, 0] });
  b.add('ink', cyl(h * 0.07, h * 0.07, h * 0.36, 8), { p: [0, bh * 0.55, 0], r: [Math.PI / 2, 0, 0] });
  b.add('ink', box(h * 0.06, h * 0.16, h * 0.36), { p: [0, bh * 0.4, 0] });
  return b.build({ gold: plastic(0xf2b632, 0.3, 0.5), steel: MAT.steel, ink: INK });
}

/** A chat bubble, w by h, with its tail at the bottom on the left (dir = -1) or right (dir = 1). Faces +Z. */
export function chatBubble({ w = 14, h = 4.5, dir = -1, color = 0xffffff } = {}) {
  const b = new ModelBuilder(), r = Math.min(h * 0.45, 2), pts = roundRect(w, h, r);
  // splice a tail into the bottom edge
  const tx = dir * (w / 2 - r - 1.2), tail = [[tx + dir * 0.6, -h / 2], [tx - dir * 0.2, -h / 2 - Math.min(h * 0.42, 1.9)], [tx - dir * 1.6, -h / 2]];
  const k = pts.findIndex(([, y], i) => i > 0 && y <= -h / 2 + 1e-6);
  // the bottom edge runs left to right, so the tail goes in in order of x
  const outline = [...pts.slice(0, k + 1), ...(dir < 0 ? tail : tail.reverse()), ...pts.slice(k + 1)];
  b.add('bubble', slab(outline, 0.6, 0.14));
  return b.build({ bubble: plastic(color, 0.45) });
}

/** Both faces of a thin sheet as ordinary front faces, so it can be drawn with everything else. */
function twoFaced(geometry) {
  const front = geometry.index ? geometry.toNonIndexed() : geometry, back = front.clone();
  for (const { array, itemSize: n } of Object.values(back.attributes)) {
    for (let i = 0; i < array.length; i += 3 * n) for (let k = 0; k < n; k++) { const t = array[i + n + k]; array[i + n + k] = array[i + 2 * n + k]; array[i + 2 * n + k] = t; }
  }
  const normal = back.attributes.normal.array; for (let i = 0; i < normal.length; i++) normal[i] *= -1;
  return mergeGeometries([front, back]);
}

// Static Mars paint uses the native PBR channels: G = roughness, B = metalness. What glows is in a second texture.
// Everything opaque and unlettered is one material this way; clear coats are left off, so paint can join the rest.
// A glow that changes during the race says so with material.userData.live, and is left alone.
// Geometry and material caches are scoped to this scene because each race owns its buffers.
export function colonyFinishes() {
  const materials = new Map(), slots = new Map(), geometryCache = new WeakMap(), glowing = new THREE.Color();
  const pixels = new Uint8Array(256 * 4), glows = new Float32Array(256 * 4);
  const texture = new THREE.DataTexture(pixels, 256, 1), glowTexture = new THREE.DataTexture(glows, 256, 1, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = glowTexture.needsUpdate = true;
  const finishUp = (object, copies) => object.traverse(mesh => {
    if (!mesh.isMesh) return;
    const mat = mesh.material;
    if (!mat.isMeshStandardMaterial || mat.transparent || mat.map || mat.emissiveMap || mat.roughnessMap || mat.metalnessMap || mat.userData.live) return;
    const tintable = !!mat.userData.tintable;   // sc.instances() tints the copies of these
    const key = copies + '/' + tintable;   // one shared by single meshes and instanced ones has its shader chosen again at every change between them
    let finish = materials.get(key);
    if (!finish) {
      finish = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, roughnessMap: texture, metalnessMap: texture, emissive: 0xffffff, emissiveMap: glowTexture });
      finish.userData.tintable = tintable;
      materials.set(key, finish);
    }
    glowing.copy(mat.emissive).multiplyScalar(mat.emissiveIntensity);
    const surface = [mat.roughness, mat.metalness, ...glowing.toArray()].join('/');
    let slot = slots.get(surface);
    if (slot === undefined) {
      if (slots.size >= texture.image.width) return;
      slot = slots.size; slots.set(surface, slot);
      pixels.set([255, Math.round(mat.roughness * 255), Math.round(mat.metalness * 255), 255], 4 * slot);
      glowing.toArray(glows, 4 * slot);
      texture.needsUpdate = glowTexture.needsUpdate = true;
    }
    let variants = geometryCache.get(mesh.geometry);
    if (!variants) geometryCache.set(mesh.geometry, variants = new Map());
    let geometry = variants.get(mat);
    if (!geometry) {
      geometry = mat.side === THREE.DoubleSide ? twoFaced(mesh.geometry) : mesh.geometry.clone();
      const count = geometry.attributes.position.count, colors = new Float32Array(count * 3), uvs = new Float32Array(count * 2), was = mat.vertexColors && geometry.attributes.color;
      for (let i = 0; i < count; i++) {
        mat.color.toArray(colors, i * 3);
        if (was) { colors[i * 3] *= was.getX(i); colors[i * 3 + 1] *= was.getY(i); colors[i * 3 + 2] *= was.getZ(i); }
        uvs[i * 2] = (slot + 0.5) / texture.image.width;
        uvs[i * 2 + 1] = 0.5;
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      variants.set(mat, geometry);
    }
    mesh.geometry = geometry; mesh.material = finish;
  });
  return {
    apply(object) { finishUp(object, false); },
    dispose() {
      texture.dispose(); glowTexture.dispose();
      for (const material of materials.values()) material.dispose();
    },
    /** An object's parts for sc.instances(). */
    parts(object) {
      finishUp(object, true);
      const groups = new Map();
      for (const { geometry, material } of partsOf(object)) {
        if (!groups.has(material)) groups.set(material, []);
        groups.get(material).push(geometry);
      }
      return [...groups].map(([material, geometries]) => {
        if (geometries.length === 1) return { geometry: geometries[0], material };
        const geometry = mergeGeometries(geometries);
        geometries.forEach(g => g.dispose());
        return { geometry, material };
      });
    },
  };
}
