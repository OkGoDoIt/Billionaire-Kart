/* Props for Capitol Hill Climb: the domed capitol the road runs through, the
   obelisk, columned memorial halls, cherry trees, flagpoles with waving
   striped flags, street lamps, a fountain, stone balustrades, hedges, flower
   beds, protest signs, and two obstacles: the motorcade SUV and a roll of red
   tape. Each builder returns a THREE.Group on y = 0, facing +Z. Textures and
   canvases are only created inside the functions, so this module imports
   cleanly in Node. */
import { t as translate } from '../i18n/index.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ModelBuilder, box, sphere, cyl, cone, torus, lathe, tube, plastic, paint, glow, isShared, MAT } from './build.js';
import { canvasTex, fitText as textFit } from '../render/textures.js';
import { joinSolids } from '../render/solids.js';
import { makeRng } from '../core/util.js';
// the sign toolkit (world-space quads, a text atlas, LED panels) is shared with Crypto Cove
export { Quads, makeAtlas, fitText, signDraw, ledPanel, SIGN_FONT, SANS } from './props-crypto-cove.js';

const MARBLE = 0xf2efe6, MARBLE_D = 0xe0d9c8, STONE = 0xe8e1d0, GOLD = 0xd4af37;
const marble = () => plastic(MARBLE, 0.55);
const marbleD = () => plastic(MARBLE_D, 0.62);
const gold = () => paint(GOLD, { rough: 0.3, metal: 0.65, clear: 0.4 });
const flatMat = {};
const flat = color => flatMat[color] || (flatMat[color] = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, flatShading: true, envMapIntensity: 0.6 }));

/* ---------- fewer draws ----------
   Every material of a prop is one more draw call each frame, and an instanced prop pays it for each of its materials too.
   Both of these make a still prop about one mesh. fewDraws() keeps each part's finish (solids.js), so it suits buildings,
   metal, and lamps. onePaint() gives every part one finish, and split screen can still simplify it (splitgeometry.js),
   so it suits plants and anything with a picture on it. */
const isPlain = m => m.isMeshStandardMaterial && m.side === THREE.FrontSide && !m.map && !m.transparent && !m.vertexColors && !m.userData.tintable
  && (isShared(m) || !m.emissive.getHex());
/** Join a still prop's plain-colored parts into one mesh, and its other parts by material. Lacquer loses its clear coat
 *  and is made a little shinier for it. Anything that moves must be added afterwards, or be a prop of its own. */
export function fewDraws(prop) {
  prop.updateMatrixWorld(true);
  const toProp = prop.matrixWorld.clone().invert(), body = new THREE.Group(), others = new Map();
  const still = o => { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); return g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toProp, o.matrixWorld)); };
  const meshes = []; prop.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const m = o.material;
    if (!isPlain(m)) { if (!others.has(m)) others.set(m, []); others.get(m).push(o); continue; }
    const mesh = new THREE.Mesh(still(o), isShared(m) ? m : plastic(m.color.getHex(), +(m.roughness * (1 - 0.3 * (m.clearcoat || 0))).toFixed(2), m.metalness));
    if (m.flatShading) mesh.geometry.computeVertexNormals();
    mesh.castShadow = o.castShadow; mesh.receiveShadow = o.receiveShadow; mesh.userData.part = true;
    o.removeFromParent(); body.add(mesh);
  }
  for (const [m, list] of others) if (list.length > 1) {
    const mesh = new THREE.Mesh(mergeGeometries(list.map(still)), m);
    mesh.castShadow = list[0].castShadow; mesh.receiveShadow = list[0].receiveShadow; mesh.renderOrder = list[0].renderOrder;
    for (const o of list) o.removeFromParent();
    prop.add(mesh);
  }
  joinSolids(body); prop.add(body);
  return prop;
}
/** The instancing parts of a prop (scenery.js partsOf) as one part, its colors in the vertices. A prop with one picture
 *  on it keeps the picture: white is the [u, v] of a white spot there, which the plain parts take their color through. */
export function onePaint(parts, { rough = 0.9, white = null } = {}) {
  const art = parts.find(p => p.material.map)?.material, list = parts.map(({ geometry, material }) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry, n = g.attributes.position.count, was = material.vertexColors && g.attributes.color, colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { material.color.toArray(colors, i * 3); if (was) for (let k = 0; k < 3; k++) colors[i * 3 + k] *= was.getComponent(i, k); }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (!art) g.deleteAttribute('uv');
    else if (material !== art) for (let i = 0; i < n; i++) g.attributes.uv.setXY(i, white[0], white[1]);
    return g;
  });
  const material = art ? art.clone() : new THREE.MeshStandardMaterial({ roughness: rough }); material.vertexColors = true;
  return [{ geometry: mergeGeometries(list), material }];
}

/** A wheeled floor microphone with a padded rest. Its axle stays on the plinth as it folds. */
export function floorMicrophone(ashlar) {
  const b = new ModelBuilder(), shaft = new ModelBuilder(), stack = new ModelBuilder();
  const mats = { stone: ashlar, brass: gold(), ink: flat(0x202639), silver: plastic(0xdce5e9,.3,.3),
    leather: flat(0x8c2639), paper: flat(0xf1e4c5), blue: flat(0x233d72) };
  const rect = (builder, mat, pos, size, bevel = .06) => builder.add(mat, box(...size, bevel, 1), {p:pos});
  rect(b,'stone',[0,-.75,0],[10.4,3.5,3.6],.16);
  rect(b,'brass',[0,1,0],[10.5,.16,3.7]);
  // A little trolley and the padded fork that receives the microphone on the final lap.
  rect(b,'leather',[.67,1.7,0],[7.7,.36,2.4]);
  for (const x of [-2.7,4.07]) for (const z of [-.85,.85]) {
    b.add('ink', cyl(.35,.35,.3,12),{p:[x,1.4,z],r:[Math.PI/2,0,0]});
    b.add('brass', cyl(.15,.15,.34,12),{p:[x,1.4,z],r:[Math.PI/2,0,0]});
  }
  rect(b,'brass',[3.2,2,0],[1.4,.34,1.55]);
  for (const z of [-.62,.62]) rect(b,'leather',[3.2,2.35,z],[1.25,.52,.28],.12);
  shaft.add('brass', cyl(.16,.29,3.12,12),{p:[0,1.56,0]});
  shaft.add('ink', cyl(.25,.25,.2,12),{p:[0,1.8,0]});
  // The broad silver head and six dark grille slots read as a microphone from the road.
  rect(shaft,'silver',[0,3.93,0],[1.44,1.88,1.08],.45);
  for (let j=0;j<6;j++) {
    const y = 3.39 + j*.215, width = j===0 || j===5 ? .9 : 1.16;
    rect(shaft,'ink',[0,y,.545],[width,.105,.055],.03);
  }
  for (const x of [-.87,.87]) rect(shaft,'brass',[x,3.46,0],[.18,1.12,.24]);
  rect(shaft,'brass',[0,2.96,0],[1.9,.22,.25]);
  const binder = (builder,n) => {
    const x=-3.76 + .12*Math.sin(n*2.4),y=1.25+n*.49, z=-.1+.11*Math.cos(n);
    const cover = n%2===0 ? 'blue' : 'leather';
    rect(builder,'paper',[x,y+.11,z],[1.98,.35,1.25]);
    for (const dy of [-.09,.31]) rect(builder,cover,[x,y+dy,z],[2.12,.10,1.41]);
    rect(builder,cover,[x,y+.11,z+.7],[2.12,.42,.08]);
    rect(builder,'paper',[x+.28,y+.12,z+.75],[.6,.16,.04],.005);
  };
  binder(b,0);
  for (let n=1;n<10;n++) binder(stack,n);
  const prop=fewDraws(b.build(mats,{cast:false})), boom=fewDraws(shaft.build(mats,{cast:false})), extra=fewDraws(stack.build(mats,{cast:false}));
  boom.position.set(-.75,2.21,0); extra.visible=false;
  prop.add(boom,extra);
  return { prop, boom, extra };
}

/** A triangular prism (pediments), apex up, base on y = 0, length along Z. */
function prism(width, height, len) {
  const r = width / Math.sqrt(3);
  const g = new THREE.CylinderGeometry(r, r, len, 3, 1).toNonIndexed();
  g.rotateX(-Math.PI / 2);
  const base = -r / 2, k = height / (1.5 * r);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, (p.getY(i) - base) * k);
  g.computeVertexNormals();
  return g;
}

/** One classical column: base block, slightly tapered shaft, capital block. */
function column(b, x, y0, h, z, r = 0.6, mat = 'col', capMat = 'colD') {
  b.add(capMat, box(r * 2.5, r * 0.5, r * 2.5, 0.08, 1), { p: [x, y0 + r * 0.25, z] });
  b.add(mat, cyl(r * 0.86, r, h - r * 1.1, 12), { p: [x, y0 + r * 0.5 + (h - r * 1.1) / 2, z] });
  b.add(capMat, box(r * 2.4, r * 0.6, r * 2.4, 0.08, 1), { p: [x, y0 + h - r * 0.3, z] });
}

/**
 * The capitol. The road runs along Z straight through its central hall: the
 * passage (|x| < 12.4, y < 10.8) is left empty for the tunnel shell, and the
 * building ends at z = ±len/2, where the tunnel portals are. Long facades face ±X.
 * The dome's lantern tops out about 45 m above the road.
 */
export function capitol({ len = 80, half = 20 } = {}) {
  const grp = new THREE.Group(), b = new ModelBuilder();
  const L = len / 2, W = half, PX = 12.4, PY = 10.8, top = 15, mid = 18.5;
  // plinth and the two halves either side of the passage
  for (const s of [1, -1]) {
    b.add('base', box(W + 2.5 - PX, 5.2, len + 1.2, 0.3, 2), { p: [s * (PX + (W + 2.5 - PX) / 2), -0.6 - 0.8, 0] });
    b.add('wall', box(W - PX, top - 2, len, 0.2, 2), { p: [s * (PX + (W - PX) / 2), 2 + (top - 2) / 2, 0] });
    // steps up to the long facades
    for (let k = 0; k < 3; k++) b.add(k % 2 ? 'base' : 'baseD', box(1.4, 0.6, len * 0.62 - k * 3, 0.1, 1), { p: [s * (W + 3.2 + k * 1.3), 1.5 - k * 0.6, 0] });
  }
  b.add('wall', box(PX * 2 + 0.2, top - PY, len, 0.2, 2), { p: [0, PY + (top - PY) / 2, 0] });       // over the passage
  // roofs: low wings, a taller centre block under the dome
  b.add('roof', box(W * 2 + 1.6, 0.8, len + 1.6, 0.2, 2), { p: [0, top + 0.4, 0] });
  b.add('wall', box(W * 2 - 2, mid - top - 0.8, 36, 0.2, 2), { p: [0, top + 0.8 + (mid - top - 0.8) / 2, 0] });
  b.add('roof', box(W * 2 - 0.6, 0.7, 37.4, 0.2, 2), { p: [0, mid + 0.35, 0] });
  b.add('gold', box(W * 2 + 1.7, 0.22, len + 1.7, 0.05, 1), { p: [0, top - 0.5, 0] });
  // long facades: a colonnade along each wing, a deep portico with a pediment in the middle
  for (const s of [1, -1]) {
    for (let z = -L + 3; z <= L - 3 + 0.01; z += 4.2) {
      if (Math.abs(z) < 16) continue;
      column(b, s * (W + 1.3), 2, top - 2.6, z, 0.55);
      b.add('win', box(0.2, 4.2, 2.0, 0.05, 1), { p: [s * (W + 0.05), 6.4, z + 2.1] });
    }
    b.add('ent', box(2.6, 1.6, len - 2, 0.15, 1), { p: [s * (W + 1.0), top - 1.4, 0] });
    for (let k = 0; k < 8; k++) column(b, s * (W + 6.2), 2, mid - 2.4, -12.6 + k * 3.6, 0.72);
    b.add('ent', box(8.4, 1.8, 30, 0.2, 2), { p: [s * (W + 3.6), mid - 0.5, 0] });
    b.add('gold', box(8.5, 0.25, 30.1, 0.05, 1), { p: [s * (W + 3.6), mid - 1.25, 0] });
    b.add('roof', prism(31, 5.2, 8.6), { p: [s * (W + 3.6), mid + 0.4, 0], r: [0, Math.PI / 2, 0] });
    b.add('wall', prism(26, 4.0, 8.8), { p: [s * (W + 3.7), mid + 0.75, 0], r: [0, Math.PI / 2, 0] });
    b.add('baseD', box(8.6, 0.9, 32, 0.15, 1), { p: [s * (W + 3.7), 1.5, 0] });
    for (let k = 0; k < 4; k++) b.add('base', box(1.5, 0.5, 28 - k * 2, 0.1, 1), { p: [s * (W + 8.6 + k * 1.4), 0.95 - k * 0.45, 0] });
    for (let k = 0; k < 6; k++) b.add('win', box(0.2, 5.0, 2.2, 0.05, 1), { p: [s * (W + 0.05), 7.5, -10 + k * 4] });
  }
  // end facades round the tunnel portals: engaged columns, entablature, pediment
  for (const e of [1, -1]) {
    for (const x of [-18.2, -14.6, 14.6, 18.2]) column(b, x, 2, top - 2.6, e * (L + 0.5), 0.6);
    b.add('ent', box(W * 2 + 1.4, 1.7, 1.6, 0.15, 1), { p: [0, top - 1.5, e * (L + 0.3)] });
    b.add('ent', box(PX * 2 + 0.6, 1.4, 1.4, 0.15, 1), { p: [0, PY + 0.8, e * (L + 0.25)] });
    b.add('roof', prism(W * 2 + 2, 5.0, 1.8), { p: [0, top + 0.6, e * (L + 0.1)] });
    b.add('gold', box(5, 1.2, 0.3, 0.1, 1), { p: [0, top + 2.1, e * (L + 1.05)] });
  }
  // the dome: a drum ringed with columns, an attic, the dome itself, a lantern and a gold finial
  const dy = mid + 0.7;
  b.add('base', cyl(16.2, 16.6, 1.4, 40), { p: [0, dy + 0.7, 0] });
  b.add('wall', cyl(13.4, 13.4, 9.4, 40), { p: [0, dy + 1.4 + 4.7, 0] });
  for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; column(b, Math.cos(a) * 15.2, dy + 1.4, 8.4, Math.sin(a) * 15.2, 0.48); }
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2 + 0.13; b.add('win', box(1.6, 4.6, 0.3, 0.05, 1), { p: [Math.cos(a) * 13.45, dy + 6, Math.sin(a) * 13.45], r: [0, -a + Math.PI / 2, 0] }); }
  b.add('ent', cyl(16.3, 16.3, 1.5, 40), { p: [0, dy + 10.55, 0] });
  b.add('gold', cyl(16.35, 16.35, 0.25, 40, true), { p: [0, dy + 10.0, 0] });
  b.add('wall', cyl(12.6, 13.2, 2.6, 40), { p: [0, dy + 12.6, 0] });
  const D = dy + 13.9, R = 12.4, prof = [];
  for (let k = 0; k <= 14; k++) { const t = k / 14, a = t * Math.PI / 2; prof.push([R * Math.cos(a) * (1 - 0.06 * t), D + Math.sin(a) * 11.2]); }
  prof[prof.length - 1][0] = 2.0;
  b.add('dome', lathe(prof, 40));
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; const pts = []; for (let j = 0; j <= 10; j++) { const t = j / 10 * 0.93, an = t * Math.PI / 2; pts.push([Math.cos(a) * (R + 0.12) * Math.cos(an) * (1 - 0.06 * t), D + Math.sin(an) * 11.32, Math.sin(a) * (R + 0.12) * Math.cos(an) * (1 - 0.06 * t)]); } b.add('domeD', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), 12, 0.22, 5)); }
  const LY = D + 11.0;
  b.add('wall', cyl(2.7, 2.9, 0.6, 18), { p: [0, LY + 0.3, 0] });
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; b.add('col', cyl(0.18, 0.2, 2.6, 8), { p: [Math.cos(a) * 2.3, LY + 1.9, Math.sin(a) * 2.3] }); }
  b.add('dark', cyl(1.8, 1.8, 2.6, 14), { p: [0, LY + 1.9, 0] });
  b.add('ent', cyl(2.8, 2.8, 0.5, 18), { p: [0, LY + 3.45, 0] });
  b.add('dome', sphere(2.4, 18, 10), { p: [0, LY + 3.7, 0], s: [1, 0.8, 1] });
  b.add('gold', cyl(0.12, 0.3, 2.2, 8), { p: [0, LY + 6.5, 0] });
  b.add('gold', sphere(0.5, 12, 8), { p: [0, LY + 7.8, 0] });
  const mD = marbleD(), mW = marble();
  grp.add(b.build({ base: mD, baseD: plastic(0xd2cab6, 0.7), wall: mW, roof: plastic(0xe8e2d4, 0.6), col: plastic(0xfaf8f2, 0.45), colD: mD, ent: mW, win: plastic(0x3a3f4a, 0.4, 0.2), gold: gold(), dome: plastic(0xf7f5ee, 0.4), domeD: mD, dark: MAT.dark }));
  grp.userData.height = LY + 8.3;
  return grp;
}

/** The obelisk: pale stone, tapered about 0.62 like the real one, with a pyramid top on a stepped plinth.
 *  h is the shaft height; w the base side. userData.half(y): the half-side of the shaft at height y above the origin. */
export function obelisk({ h = 26, w = 5.0 } = {}) {
  const b = new ModelBuilder(), r0 = w / Math.SQRT2, r1 = r0 * 0.62, P = w * 0.12;
  b.add('stone', box(w * 2.4, P * 0.8, w * 2.4, 0.15, 1), { p: [0, P * 0.4, 0] });
  b.add('stoneD', box(w * 1.9, P, w * 1.9, 0.15, 1), { p: [0, P * 1.3, 0] });
  b.add('stone', box(w * 1.5, P * 0.75, w * 1.5, 0.12, 1), { p: [0, P * 2.17, 0] });
  const y0 = P * 2.55;
  b.add('shaft', cyl(r1, r0, h, 4), { p: [0, y0 + h / 2, 0], r: [0, Math.PI / 4, 0] });
  b.add('shaft', cone(r1, h * 0.105, 4), { p: [0, y0 + h + h * 0.0525, 0], r: [0, Math.PI / 4, 0] });
  // the two little windows near the top, both faces the road sees
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2, d = r1 * Math.SQRT1_2 * 1.06; b.add('dark', box(w * 0.07, h * 0.012, 0.08, 0.02, 1), { p: [Math.sin(a) * d - Math.cos(a) * w * 0.06, y0 + h * 0.965, Math.cos(a) * d + Math.sin(a) * w * 0.06], r: [0, a, 0] }); b.add('dark', box(w * 0.07, h * 0.012, 0.08, 0.02, 1), { p: [Math.sin(a) * d + Math.cos(a) * w * 0.06, y0 + h * 0.965, Math.cos(a) * d - Math.sin(a) * w * 0.06], r: [0, a, 0] }); }
  const g = b.build({ stone: plastic(STONE, 0.7), stoneD: plastic(0xd6cdb9, 0.75), shaft: flat(0xece6d6), dark: plastic(0x2a2a30, 0.6) });
  g.userData.half = y => { const t = Math.min(1, Math.max(0, (y - y0) / h)); return (w + (w * 0.62 - w) * t) / 2; };
  g.userData.top = y0 + h * 1.105;
  return g;
}

/** An American elm: a tall clean trunk that forks into a high vase-shaped crown, the tree that lines the Mall. */
export function elm(seed = 1, { h = 15, leafA = 0x4d8f3c, leafB = 0x5fa246 } = {}) {
  const rng = makeRng(seed), b = new ModelBuilder();
  b.add('bark', cyl(0.36, 0.55, h * 0.42, 8), { p: [0, h * 0.21, 0] });
  for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.28 + rng() * 0.6; b.add('bark', cyl(0.14, 0.3, h * 0.36, 6), { p: [Math.cos(a) * h * 0.06, h * 0.55, Math.sin(a) * h * 0.06], r: [Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42] }); }
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng() * 0.5, d = i === 0 ? 0 : h * (0.2 + rng() * 0.06), r = h * (0.2 + rng() * 0.05) * (i === 0 ? 1.15 : 1);
    b.add(i % 2 ? 'leafB' : 'leafA', blob(r, seed * 13 + i, 0.3, 1), { p: [Math.cos(a) * d, h * (0.74 + rng() * 0.1) + (i === 0 ? h * 0.08 : 0), Math.sin(a) * d], s: [1, 0.78, 1] });
  }
  return b.build({ bark: plastic(0x4a3a30, 0.9), leafA: leaf(leafA), leafB: leaf(leafB) });
}

/** A stretch of pool coping: a pale granite kerb, `len` metres along X, 1.3 m wide, its top 0.32 m up and its face
 *  running 1 m down below the origin, so it walls the water in. */
export function coping(len = 8) {
  const b = new ModelBuilder();
  b.add('c', box(len, 1.32, 1.3, 0.08, 1), { p: [0, -0.34, 0] });
  b.add('d', box(len, 0.06, 0.14, 0.02, 1), { p: [0, 0.3, -0.6] });
  b.add('d', box(len, 0.06, 0.14, 0.02, 1), { p: [0, 0.3, 0.6] });
  return b.build({ c: plastic(0xe9e3d6, 0.6), d: plastic(0xcfc7b6, 0.7) });
}

/**
 * The memorial at the head of the pool: a colonnaded temple on a tall stepped plinth, the front (+Z) open
 * between its middle columns onto a giant seated marble figure: a lobbyist, briefcase on his knee.
 * userData.attic: the centre of the front attic band (for the name), in local space; userData.wide: its width.
 */
export function lincolnMemorial({ w = 44, d = 28, h = 12.5 } = {}) {
  const b = new ModelBuilder(), grp = new THREE.Group();
  // the plinth: a terrace with a broad flight of steps down the front
  b.add('base', box(w + 8, 2.2, d + 8, 0.2, 2), { p: [0, 1.1, 0] });
  for (let k = 0; k < 9; k++) b.add(k % 2 ? 'base' : 'baseD', box(w * 0.42, 0.36, 1.1, 0.05, 1), { p: [0, 0.18 + k * 0.245, d / 2 + 4 + 9 * 1.0 - k * 1.0] });
  for (const s of [1, -1]) b.add('baseD', box(2.2, 2.6, 10, 0.15, 1), { p: [s * (w * 0.21 + 1.1), 1.3, d / 2 + 8.6] });
  const y0 = 2.2;
  b.add('baseD', box(w + 2, 0.6, d + 2, 0.1, 1), { p: [0, y0 + 0.3, 0] });
  // the cella: back and side walls, the front open between the middle columns
  const cw = w - 8, cd = d - 8, H = h + 0.4;
  b.add('wall', box(cw, H, 1.2, 0.1, 1), { p: [0, y0 + H / 2, -cd / 2] });
  for (const s of [1, -1]) {
    b.add('wall', box(1.2, H, cd, 0.1, 1), { p: [s * cw / 2, y0 + H / 2, 0] });
    b.add('wall', box(cw * 0.3, H, 1.2, 0.1, 1), { p: [s * (cw / 2 - cw * 0.15), y0 + H / 2, cd / 2] });
  }
  b.add('dark', box(cw * 0.4 - 0.2, H - 0.3, 0.2, 0.02, 1), { p: [0, y0 + H / 2, -cd / 2 + 0.7] });            // the shadowed back wall
  b.add('darkF', box(cw - 2, 0.2, cd - 2, 0.02, 1), { p: [0, y0 + 0.62, 0] });
  // the colonnade all round
  const nx = 12, nz = 7;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    if (i > 0 && i < nx && j > 0 && j < nz) continue;
    column(b, -w / 2 + 1 + (i / nx) * (w - 2), y0 + 0.6, h, -d / 2 + 1 + (j / nz) * (d - 2), 0.78);
  }
  // entablature, frieze, and the tall attic
  b.add('ent', box(w + 0.6, 1.6, d + 0.6, 0.15, 1), { p: [0, y0 + 0.6 + h + 0.8, 0] });
  b.add('gold', box(w + 0.7, 0.22, d + 0.7, 0.04, 1), { p: [0, y0 + 0.6 + h + 0.2, 0] });
  b.add('wall', box(w - 3, 3.6, d - 3, 0.2, 2), { p: [0, y0 + 0.6 + h + 1.6 + 1.8, 0] });
  b.add('ent', box(w - 2.4, 0.5, d - 2.4, 0.1, 1), { p: [0, y0 + 0.6 + h + 1.6 + 3.85, 0] });
  // the seated figure, about 9 m tall in his chair, facing out of the open front
  const fz = -cd / 2 + 4.2, fy = y0 + 0.6;
  b.add('statD', box(7.2, 2.4, 5.6, 0.2, 2), { p: [0, fy + 1.2, fz] });                                     // pedestal
  b.add('stat', box(6.4, 4.4, 3.6, 0.5, 3), { p: [0, fy + 2.4 + 2.2, fz - 0.6] });                           // the chair
  b.add('stat', box(6.8, 0.6, 0.9, 0.2, 2), { p: [0, fy + 2.4 + 4.6, fz - 2.1] });
  for (const s of [1, -1]) {
    b.add('stat', box(0.8, 1.6, 3.8, 0.3, 2), { p: [s * 3.0, fy + 2.4 + 3.2, fz - 0.4] });                  // arms of the chair
    b.add('suit', box(1.3, 1.2, 3.2, 0.5, 3), { p: [s * 0.95, fy + 2.4 + 2.9, fz + 1.3] });                 // thighs
    b.add('suit', box(1.2, 3.0, 1.2, 0.45, 3), { p: [s * 0.95, fy + 2.4 + 1.3, fz + 2.6] });                // shins
    b.add('stat', box(1.3, 0.6, 1.8, 0.3, 2), { p: [s * 0.95, fy + 2.7, fz + 3.0] });                       // shoes
    b.add('suit', box(0.95, 2.6, 1.0, 0.4, 3), { p: [s * 2.25, fy + 2.4 + 4.6, fz + 0.4], r: [0.25, 0, 0] }); // arms
    b.add('stat', sphere(0.48, 10, 8), { p: [s * 2.25, fy + 2.4 + 3.25, fz + 1.2] });                       // hands on the chair
  }
  b.add('suit', box(3.6, 4.0, 2.2, 0.8, 3), { p: [0, fy + 2.4 + 5.2, fz + 0.2] });                           // torso
  b.add('stat', box(0.9, 2.4, 0.2, 0.05, 1), { p: [0, fy + 2.4 + 5.6, fz + 1.32] });                         // the tie
  b.add('stat', sphere(1.25, 14, 10), { p: [0, fy + 2.4 + 8.2, fz + 0.4], s: [0.92, 1.05, 0.95] });           // head
  b.add('stat', box(2.2, 0.5, 2.0, 0.2, 2), { p: [0, fy + 2.4 + 9.2, fz + 0.2] });                            // the side parting
  // the briefcase on his knee, bursting with cash
  b.add('case', box(2.6, 1.7, 0.7, 0.15, 2), { p: [-0.95, fy + 2.4 + 4.3, fz + 2.6] });
  b.add('cash', box(2.3, 0.5, 0.6, 0.1, 1), { p: [-0.95, fy + 2.4 + 5.3, fz + 2.6], r: [0, 0, 0.2] });
  const m = { base: marbleD(), baseD: plastic(0xd2cab6, 0.7), wall: marble(), col: plastic(0xfaf8f2, 0.45), colD: marbleD(), ent: marble(), gold: gold(),
    dark: plastic(0x8a8070, 0.8), darkF: plastic(0xb5ab98, 0.8), stat: plastic(0xf4f1ea, 0.5), statD: plastic(0xe2dccd, 0.6), suit: plastic(0xece8de, 0.5), case: plastic(0x6b4a2e, 0.6), cash: plastic(0x8fd18a, 0.7) };
  grp.add(b.build(m));
  grp.userData.attic = [0, y0 + 0.6 + h + 1.6 + 1.8, d / 2 - 1.45]; grp.userData.wide = w - 6;
  return grp;
}

/** A columned memorial hall: a rectangular colonnade round a cella, flat attic roof. Front on +Z. */
export function memorialHall({ w = 34, d = 22, h = 9 } = {}) {
  const b = new ModelBuilder();
  for (let k = 0; k < 4; k++) b.add(k % 2 ? 'base' : 'baseD', box(w + 6 - k * 1.6, 0.55, d + 6 - k * 1.6, 0.1, 1), { p: [0, 0.27 + k * 0.55, 0] });
  const y0 = 2.2;
  b.add('wall', box(w - 6, h, d - 6, 0.2, 2), { p: [0, y0 + h / 2, 0] });
  const nx = Math.round(w / 3.2), nz = Math.round(d / 3.2);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    if (i > 0 && i < nx && j > 0 && j < nz) continue;
    column(b, -w / 2 + (i / nx) * w, y0, h, -d / 2 + (j / nz) * d, 0.5);
  }
  b.add('ent', box(w + 1.6, 1.4, d + 1.6, 0.15, 1), { p: [0, y0 + h + 0.7, 0] });
  b.add('gold', box(w + 1.7, 0.2, d + 1.7, 0.04, 1), { p: [0, y0 + h + 0.3, 0] });
  b.add('wall', box(w - 1, 2.0, d - 1, 0.2, 2), { p: [0, y0 + h + 2.4, 0] });
  b.add('ent', box(w - 0.4, 0.4, d - 0.4, 0.1, 1), { p: [0, y0 + h + 3.5, 0] });
  b.add('dark', box(4, 5.5, 0.3, 0.05, 1), { p: [0, y0 + 2.75, (d - 6) / 2 + 0.1] });
  const mD = marbleD(), mW = marble();
  return b.build({ base: mD, baseD: plastic(0xd2cab6, 0.7), wall: mW, col: plastic(0xfaf8f2, 0.45), colD: mD, ent: mW, gold: gold(), dark: plastic(0x5a4a3a, 0.6) });
}

/** A small round temple: a ring of columns under a shallow dome, on a stepped drum. */
export function roundTemple({ r = 8, h = 8 } = {}) {
  const b = new ModelBuilder();
  for (let k = 0; k < 3; k++) b.add(k % 2 ? 'base' : 'baseD', cyl(r + 2.6 - k * 0.9, r + 2.6 - k * 0.9, 0.55, 32), { p: [0, 0.27 + k * 0.55, 0] });
  const y0 = 1.65, n = 12;
  for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; column(b, Math.cos(a) * r, y0, h, Math.sin(a) * r, 0.5); }
  b.add('wall', cyl(r * 0.55, r * 0.55, h, 24), { p: [0, y0 + h / 2, 0] });
  b.add('ent', cyl(r + 0.9, r + 0.9, 1.3, 32), { p: [0, y0 + h + 0.65, 0] });
  b.add('gold', cyl(r + 0.95, r + 0.95, 0.2, 32, true), { p: [0, y0 + h + 0.25, 0] });
  const prof = []; for (let k = 0; k <= 10; k++) { const a = (k / 10) * Math.PI / 2; prof.push([(r + 0.5) * Math.cos(a), y0 + h + 1.3 + Math.sin(a) * r * 0.55]); }
  b.add('dome', lathe(prof, 32));
  b.add('gold', sphere(0.45, 10, 8), { p: [0, y0 + h + 1.5 + r * 0.55, 0] });
  const mD = marbleD(), mW = marble();
  return b.build({ base: mD, baseD: plastic(0xd2cab6, 0.7), wall: mW, col: plastic(0xfaf8f2, 0.45), colD: mD, ent: mW, gold: gold(), dome: plastic(0xf7f5ee, 0.4) });
}

/* ---------- plants and garden furniture ---------- */
function blob(r, seed = 1, lump = 0.22, detail = 2) {
  const g = new THREE.IcosahedronGeometry(r, detail), p = g.attributes.position, rng = makeRng(seed);
  const ph = [rng() * 6, rng() * 6, rng() * 6];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 2.3 / r + ph[0]) * Math.cos(y * 2.1 / r + ph[1]) + Math.sin(z * 2.7 / r + ph[2]) * 0.6;
    const k = 1 + n * lump * 0.5; p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}
const leafMat = {};
const leaf = color => leafMat[color] || (leafMat[color] = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, envMapIntensity: 0.45 }));

/** Cherry tree in full blossom: a short dark trunk with spreading branches and a wide, flat pink crown. */
export function cherryTree(seed = 1, { h = 6.5, pinkA = 0xf7b8d0, pinkB = 0xee8fb4 } = {}) {
  const rng = makeRng(seed), b = new ModelBuilder();
  b.add('bark', cyl(0.24, 0.38, h * 0.42, 8), { p: [0, h * 0.21, 0] });
  for (let i = 0; i < 3; i++) { const a = rng() * 6.28; b.add('bark', cyl(0.1, 0.18, h * 0.38, 6), { p: [Math.cos(a) * 0.5, h * 0.5, Math.sin(a) * 0.5], r: [Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7] }); }
  const n = 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng() * 0.6, d = i === 0 ? 0 : h * (0.3 + rng() * 0.08), r = h * (0.24 + rng() * 0.07) * (i === 0 ? 1.2 : 1);
    b.add(i % 2 ? 'pinkB' : 'pinkA', blob(r, seed * 11 + i, 0.3, 2), { p: [Math.cos(a) * d, h * (0.66 + rng() * 0.12), Math.sin(a) * d], s: [1, 0.72, 1] });
  }
  return b.build({ bark: plastic(0x54382d, 0.9), pinkA: leaf(pinkA), pinkB: leaf(pinkB) });
}

/** Clipped hedge block, `len` metres along X. */
export function hedge(len = 6, { h = 1.4, color = 0x3f8a3a } = {}) {
  const b = new ModelBuilder();
  b.add('h', box(len, h, 1.6, 0.45, 3), { p: [0, h / 2, 0] });
  return b.build({ h: leaf(color) });
}

/** Round flower bed in a stone kerb. */
export function flowerBed(seed = 1, { r = 2.6, colors = [0xff5c8a, 0xffffff, 0xd61f45] } = {}) {
  const rng = makeRng(seed), b = new ModelBuilder();
  b.add('kerb', torus(r, 0.22, 6, 28), { p: [0, 0.18, 0], r: [Math.PI / 2, 0, 0] });
  b.add('soil', cyl(r, r, 0.3, 24), { p: [0, 0.15, 0] });
  b.add('leaf', cyl(r * 0.92, r * 0.92, 0.32, 20), { p: [0, 0.36, 0] });
  for (let i = 0; i < 26; i++) { const a = rng() * 6.28, d = Math.sqrt(rng()) * r * 0.85; b.add('f' + (i % Math.min(2, colors.length)), sphere(0.2, 5, 4), { p: [Math.cos(a) * d, 0.58 + rng() * 0.1, Math.sin(a) * d] }); }
  const mats = { kerb: plastic(STONE, 0.7), soil: plastic(0x6b4a33, 0.95), leaf: leaf(0x3f8f3a) };
  colors.slice(0, 2).forEach((c, i) => { mats['f' + i] = plastic(c, 0.6); });
  return b.build(mats);
}

/** Stone balustrade segment, `len` metres along X. */
export function balustrade(len = 4) {
  const b = new ModelBuilder();
  b.add('s', box(len, 0.3, 0.7, 0.06, 1), { p: [0, 0.15, 0] });
  b.add('s', box(len + 0.1, 0.22, 0.62, 0.06, 1), { p: [0, 1.06, 0] });
  const n = Math.round(len / 0.55);
  const bal = lathe([[0, 0], [0.13, 0], [0.13, 0.08], [0.08, 0.16], [0.15, 0.36], [0.07, 0.56], [0.1, 0.62], [0.12, 0.66], [0, 0.66]], 6);
  for (let i = 0; i < n; i++) b.add('b', bal, { p: [-len / 2 + (i + 0.5) * (len / n), 0.29, 0] });
  b.add('s', box(0.55, 1.3, 0.75, 0.06, 1), { p: [len / 2 - 0.27, 0.65, 0] });
  return b.build({ s: plastic(STONE, 0.65), b: plastic(0xf0ebdf, 0.6) });
}

/** Classic street lamp with two warm globes. */
export function streetLamp({ h = 5.2 } = {}) {
  const b = new ModelBuilder();
  b.add('iron', cyl(0.36, 0.46, 0.7, 10), { p: [0, 0.35, 0] });
  b.add('iron', cyl(0.09, 0.14, h, 8), { p: [0, h / 2, 0] });
  b.add('iron', box(1.9, 0.12, 0.12, 0.04, 1), { p: [0, h - 0.4, 0] });
  for (const s of [1, -1]) { b.add('iron', cyl(0.12, 0.08, 0.3, 8), { p: [s * 0.9, h - 0.25, 0] }); b.add('globe', sphere(0.34, 9, 6), { p: [s * 0.9, h + 0.15, 0] }); }
  b.add('globe', sphere(0.3, 9, 6), { p: [0, h + 0.35, 0] });
  b.add('gold', sphere(0.12, 6, 4), { p: [0, h + 0.75, 0] });
  return b.build({ iron: plastic(0x23302a, 0.5, 0.4), globe: glow(0xffd28a, 2.2), gold: gold() });
}

/** Shared clock for the waving flags; decorate() advances it. */
export const FLAG_TIME = { value: 0 };
/** The flags, plain bicolors and never a real one: [field, broad center stripe]. A flag's number is its place here. */
const FLAGS = [[0xb3122a, 0xd4af37], [0x1f3f8a, 0xf2efe6], [0xd4af37, 0x1f3f8a], [0xb3122a, 0xf2efe6]];
let cloth = null;
/** One material for every flag: each instance has its number in the `flag` attribute (see flyFlags). */
function flagCloth() {
  if (cloth) return cloth;
  cloth = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide });
  cloth.onBeforeCompile = sh => {
    sh.uniforms.uTime = FLAG_TIME;
    sh.uniforms.uField = { value: FLAGS.map(f => new THREE.Color(f[0])) }; sh.uniforms.uStripe = { value: FLAGS.map(f => new THREE.Color(f[1])) };
    sh.vertexShader = `uniform float uTime; uniform vec3 uField[${FLAGS.length}], uStripe[${FLAGS.length}]; attribute float flag; varying vec3 vField, vStripe; varying float vFly;\n` + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vField = uField[int(flag + 0.5)]; vStripe = uStripe[int(flag + 0.5)]; vFly = uv.x;
      float ph = 0.0;
      #ifdef USE_INSTANCING
        ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
      #endif
      float fk = clamp(position.x / 3.0, 0.0, 1.0);
      transformed.z += sin(position.x * 2.1 - uTime * 3.4 + ph) * 0.26 * fk;
      transformed.y += sin(position.x * 1.3 - uTime * 2.2 + ph) * 0.06 * fk;`);
    sh.fragmentShader = 'varying vec3 vField, vStripe; varying float vFly;\n' + sh.fragmentShader.replace('#include <color_fragment>', `float hem = fwidth(vFly) * 0.7;
      diffuseColor.rgb = mix(vStripe, vField, smoothstep(0.14 - hem, 0.14 + hem, abs(vFly - 0.5)));`);
  };
  cloth.customProgramCacheKey = () => 'capitol-flag';
  return cloth;
}
/** Flagpole with a plain two-color flag. Draw it with flyFlags. */
function flagpole({ h = 9 } = {}) {
  const grp = new THREE.Group(), mb = new ModelBuilder();
  mb.add('base', cyl(0.4, 0.5, 0.5, 10), { p: [0, 0.25, 0] });
  mb.add('pole', cyl(0.07, 0.11, h, 8), { p: [0, h / 2, 0] });
  mb.add('gold', sphere(0.17, 10, 8), { p: [0, h + 0.12, 0] });
  grp.add(mb.build({ base: plastic(STONE, 0.7), pole: plastic(0xe9ebee, 0.3, 0.7), gold: gold() }));
  const g = new THREE.PlaneGeometry(3, 1.8, 12, 2); g.translate(1.6, h - 1.2, 0);
  grp.add(new THREE.Mesh(g, flagCloth()));
  return grp;
}
/** Fly flags that stand near each other: two draws, whatever mix of colors. spots: placements with their flag's number. */
export function flyFlags(sc, partsOf, spots, opts) {
  for (const m of sc.instances(partsOf(fewDraws(flagpole(opts))), spots, { cast: false }))
    if (m.material === cloth) m.geometry.setAttribute('flag', new THREE.InstancedBufferAttribute(Float32Array.from(spots, p => p.flag), 1));
}

/** Fountain: a round basin, two tiers, and a jet. userData.jet is the jet's top in local space. */
export function fountain({ r = 7 } = {}) {
  const grp = new THREE.Group(), b = new ModelBuilder();
  b.add('stone', lathe([[0, 0], [r + 0.6, 0], [r + 0.6, 0.9], [r + 0.1, 1.0], [r, 0.5], [0, 0.5]], 40));
  b.add('stone', cyl(0.9, 1.2, 2.6, 16), { p: [0, 1.6, 0] });
  b.add('stone', lathe([[0, 0], [3.0, 0.5], [3.2, 0.8], [2.8, 0.8], [0, 0.45]], 28), { p: [0, 2.8, 0] });
  b.add('stone', cyl(0.4, 0.55, 1.6, 12), { p: [0, 4.2, 0] });
  b.add('stone', lathe([[0, 0], [1.5, 0.35], [1.6, 0.55], [1.3, 0.55], [0, 0.3]], 20), { p: [0, 4.9, 0] });
  b.add('gold', sphere(0.35, 10, 8), { p: [0, 5.6, 0] });
  grp.add(b.build({ stone: plastic(STONE, 0.6), gold: gold() }));
  const water = new THREE.MeshStandardMaterial({ color: 0x7fcbe6, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.85 });
  const pool = new THREE.Mesh(new THREE.CircleGeometry(r, 36), water); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.75; grp.add(pool);
  const bowl = new THREE.Mesh(new THREE.CircleGeometry(2.85, 24), water); bowl.rotation.x = -Math.PI / 2; bowl.position.y = 3.5; grp.add(bowl);
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.42, 6, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.5, depthWrite: false }));
  jet.position.y = 8.6; grp.add(jet);
  grp.userData.jet = new THREE.Vector3(0, 11.4, 0);
  return fewDraws(grp);
}

/** A light crowd member for the grandstands (instance it with tints). */
export function crowdPerson() {
  const b = new ModelBuilder();
  b.add('body', cyl(0.26, 0.3, 0.62, 7), { p: [0, 0.31, 0] });
  b.add('body', sphere(0.27, 7, 4), { p: [0, 0.62, 0] });
  b.add('head', sphere(0.21, 7, 5), { p: [0, 0.98, 0] });
  const body = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, envMapIntensity: 0.5 }); body.userData.tintable = true;
  return b.build({ body, head: plastic(0xe6b98f, 0.7) });
}

/* ---------- protest signs ---------- */
const SIGNS = ['MORE HEARINGS', 'FEWER HEARINGS', 'I AM A SIGN', 'CITATION NEEDED', 'SEE ATTACHED MEMO', 'NOTED.'];
let signTex = null;
function signAtlas() {
  if (signTex) return signTex;
  const bg = ['#fff6d8', '#ffffff', '#ffd23c', '#e9f4ff', '#ffe0ea', '#f2efe6'], ink = ['#b3122a', '#1f3f8a', '#12142b', '#b3122a', '#1f3f8a', '#12142b'];
  signTex = canvasTex(1024, 768, (g) => {
    for (let k = 0; k < 6; k++) {
      const x = (k % 2) * 512, y = Math.floor(k / 2) * 256;
      g.fillStyle = bg[k]; g.fillRect(x, y, 512, 256);
      g.strokeStyle = ink[k]; g.lineWidth = 10; g.strokeRect(x + 14, y + 14, 484, 228);
      g.fillStyle = ink[k]; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (translate(SIGNS[k]) !== SIGNS[k]) {
        textFit(g, SIGNS[k], x + 256, y + 128, 460, 204, 92, '"Luckiest Guy", "Arial Black", sans-serif', { lines: 2, fill: ink[k] });
        continue;
      }
      const words = SIGNS[k].split(' '), lines = words.length > 2 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : words.length === 2 && SIGNS[k].length > 11 ? words : [SIGNS[k]];
      g.font = `${lines.length > 1 ? 84 : 92}px "Luckiest Guy", "Arial Black", sans-serif`;
      lines.forEach((ln, i) => g.fillText(ln, x + 256, y + 128 + (i - (lines.length - 1) / 2) * 92 + 6, 460));
    }
  }, { repeat: false, aniso: 4 });
  return signTex;
}
/** A cluster of hand-painted protest signs on sticks, about 4 m across. */
export function signCluster(seed = 1) {
  const rng = makeRng(seed), grp = new THREE.Group(), b = new ModelBuilder();
  const tex = signAtlas(), mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, side: THREE.DoubleSide });
  const n = 4 + Math.floor(rng() * 2), geo = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng() * 0.8, d = 0.6 + rng() * 1.2, x = Math.cos(a) * d, z = Math.sin(a) * d;
    const hgt = 2.0 + rng() * 0.9, yaw = rng() * 0.9 - 0.45 + (rng() < 0.5 ? 0 : Math.PI), tilt = (rng() - 0.5) * 0.25;
    b.add('stick', box(0.1, hgt, 0.1, 0.02, 1), { p: [x, hgt / 2, z], r: [0, yaw, tilt] });
    b.add('board', box(1.9, 0.98, 0.06, 0.03, 1), { p: [x, hgt + 0.2, z - 0.02], r: [0, yaw, tilt] });
    const k = Math.floor(rng() * SIGNS.length), u0 = (k % 2) * 0.5, v0 = 1 - (Math.floor(k / 2) + 1) / 3;
    for (const side of [1, -1]) {
      const pg = new THREE.PlaneGeometry(1.8, 0.9), uv = pg.attributes.uv;
      for (let j = 0; j < uv.count; j++) uv.setXY(j, u0 + uv.getX(j) * 0.5, v0 + uv.getY(j) / 3);
      if (side < 0) pg.rotateY(Math.PI);
      pg.translate(0, 0, side * 0.035);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, hgt + 0.2, z - 0.02), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, tilt)), new THREE.Vector3(1, 1, 1));
      pg.applyMatrix4(m); geo.push(pg);
    }
  }
  grp.add(b.build({ stick: plastic(0x9a6a3a, 0.9), board: plastic(0xf4f1ea, 0.8) }));
  const merged = new THREE.BufferGeometry();
  { // merge the faces by hand (all share one material)
    let count = 0; for (const g of geo) count += g.index.count;
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uvs = new Float32Array(count * 2); let o = 0;
    for (const g of geo) { const idx = g.index.array, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv; for (let j = 0; j < idx.length; j++, o++) { const v = idx[j]; pos.set([P.getX(v), P.getY(v), P.getZ(v)], o * 3); nor.set([N.getX(v), N.getY(v), N.getZ(v)], o * 3); uvs.set([U.getX(v), U.getY(v)], o * 2); } }
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3)); merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  grp.add(new THREE.Mesh(merged, mat));
  return grp;
}

/* ---------- obstacles ---------- */
/** Motorcade SUV: chunky, black, long, with tiny fender flags and a flashing light bar. Front on +Z. */
export function motorcade() {
  const grp = new THREE.Group(), b = new ModelBuilder();
  const L = 6.0, W = 2.3;
  b.add('body', box(W, 1.15, L, 0.4, 3), { p: [0, 0.95, 0] });
  b.add('body', box(W - 0.12, 0.95, L * 0.62, 0.35, 3), { p: [0, 1.9, -0.35] });
  b.add('glass', box(W - 0.06, 0.62, L * 0.6, 0.25, 2), { p: [0, 1.95, -0.35] });
  b.add('body', box(W - 0.1, 0.22, L * 0.6, 0.1, 1), { p: [0, 2.32, -0.35] });
  b.add('chrome', box(W * 0.7, 0.42, 0.12, 0.06, 1), { p: [0, 0.95, L / 2 + 0.01] });
  b.add('chrome', box(W + 0.04, 0.12, L * 0.9, 0.05, 1), { p: [0, 0.55, 0] });
  for (const s of [1, -1]) {
    b.add('head', box(0.45, 0.18, 0.08, 0.04, 1), { p: [s * 0.78, 1.18, L / 2 + 0.01] });
    b.add('tail', box(0.4, 0.2, 0.08, 0.04, 1), { p: [s * 0.82, 1.18, -L / 2 - 0.01] });
    for (const z of [L * 0.32, -L * 0.32]) { b.add('tyre', cyl(0.46, 0.46, 0.38, 16), { p: [s * (W / 2 - 0.08), 0.46, z], r: [0, 0, Math.PI / 2] }); b.add('chrome', cyl(0.24, 0.24, 0.4, 12), { p: [s * (W / 2 - 0.06), 0.46, z], r: [0, 0, Math.PI / 2] }); }
    b.add('chrome', cyl(0.025, 0.025, 0.7, 5), { p: [s * 0.95, 1.85, L / 2 - 0.35] });
  }
  // tiny fender flags (plain stripes)
  for (const s of [1, -1]) b.add(s > 0 ? 'flagR' : 'flagB', new THREE.BoxGeometry(0.5, 0.32, 0.01), { p: [s * 0.95 + s * 0.26, 2.05, L / 2 - 0.35], r: [0, Math.PI / 2, 0] });
  b.add('dark', box(1.7, 0.16, 0.34, 0.06, 1), { p: [0, 2.48, 0.4] });
  grp.add(b.build({ body: paint(0x0d0e12, { rough: 0.22, clear: 1 }), glass: plastic(0x1b2533, 0.1, 0.5), chrome: MAT.chrome, head: glow(0xfff4d0, 2), tail: glow(0xff2a2a, 1.6), tyre: MAT.rubber,
    flagR: plastic(0xb3122a, 0.7), flagB: plastic(0x1f3f8a, 0.7), dark: MAT.dark }));
  fewDraws(grp);
  // light bar: red and blue halves that alternate. One mesh: each half looks up its glow in a 2 x 2 picture (red and
  // blue across, the two halves of the beat up), and the beat slides the picture.
  const beat = new THREE.DataTexture(new Uint8Array([255, 32, 48, 255, 7, 25, 86, 255, 86, 4, 9, 255, 42, 92, 255, 255]), 2, 2); beat.colorSpace = THREE.SRGBColorSpace; beat.needsUpdate = true;
  const halves = [-1, 1].map(s => { const g = box(0.72, 0.2, 0.3, 0.07, 1).translate(s * 0.42, 2.62, 0.4), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, s < 0 ? 0.25 : 0.75, 0.25); return g; });
  const bar = new THREE.Mesh(mergeGeometries(halves), new THREE.MeshStandardMaterial({ color: 0x1a041a, emissive: 0xffffff, emissiveMap: beat, emissiveIntensity: 3.2, roughness: 0.3 }));
  bar.onBeforeRender = () => { beat.offset.y = Math.floor(performance.now() / 260) % 2 * 0.5; };
  grp.add(bar);
  return grp;
}

/** Red tape: a giant desk tape dispenser loaded with red tape, a length of it trailing over the road. */
export function redTape() {
  const b = new ModelBuilder();
  b.add('body', box(1.3, 0.55, 3.0, 0.24, 3), { p: [0, 0.3, 0] });
  b.add('body', sphere(1, 20, 14), { p: [0, 0.75, -0.55], s: [0.62, 0.75, 1.05] });
  b.add('body', box(1.1, 0.5, 0.6, 0.18, 2), { p: [0, 0.75, 1.15] });
  b.add('teeth', box(1.2, 0.12, 0.18, 0.03, 1), { p: [0, 1.05, 1.45] });
  b.add('core', cyl(0.52, 0.52, 0.86, 20), { p: [0, 1.45, 0.05], r: [0, 0, Math.PI / 2] });
  b.add('tape', cyl(0.92, 0.92, 0.8, 26), { p: [0, 1.45, 0.05], r: [0, 0, Math.PI / 2] });
  b.add('core', cyl(0.18, 0.18, 1.0, 10), { p: [0, 1.45, 0.05], r: [0, 0, Math.PI / 2] });
  // the strip from the roll over the cutter and down onto the ground, then a loose loop
  const pts = [[0, 2.3, 0.3], [0, 1.95, 1.2], [0, 1.1, 1.62], [0, 0.35, 1.95], [0, 0.04, 2.6], [0.6, 0.04, 3.3], [1.4, 0.04, 3.2], [1.6, 0.04, 2.4], [1.1, 0.04, 1.9]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], c = pts[i + 1], dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2], len = Math.hypot(dx, dy, dz);
    b.add('tape', box(0.78, 0.05, len + 0.08, 0.02, 1), { p: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2], r: [-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0] });
  }
  const grp = b.build({ body: paint(0x2a2d36, { rough: 0.35, clear: 0.6 }), teeth: MAT.steel, core: plastic(0xf2efe6, 0.6), tape: paint(0xd0142f, { rough: 0.35, clear: 0.5 }) });
  const s = new ModelBuilder(); s.add('p', cyl(0.05, 0.05, 0.8, 5), { p: [-0.5, 1.8, -0.9] }); grp.add(s.build({ p: MAT.dark }));
  grp.add(labelBoard('RED TAPE', 1.6, 0.5, [-0.5, 2.45, -0.9], { bg: '#ffffff', fg: '#d0142f' }));
  return fewDraws(grp);
}

/** A double-sided label (two panels back to back so neither reads mirrored), facing ±Z. Materials cached by text. */
const labelCache = new Map();
function labelBoard(source, w, h, p, { bg = '#ffd23c', fg = '#12142b' } = {}) {
  const text = translate(source), key = text + bg + fg;
  if (!labelCache.has(key)) labelCache.set(key, new THREE.MeshStandardMaterial({ roughness: 0.6, map: canvasTex(512, Math.round(512 * h / w), (g, W, H) => {
    g.fillStyle = bg; g.fillRect(0, 0, W, H); let s = 96; g.font = `${s}px "Luckiest Guy", "Arial Black", sans-serif`;
    while (g.measureText(text).width > W - 30 && s > 4) { s -= 4; g.font = `${s}px "Luckiest Guy", "Arial Black", sans-serif`; }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fg; g.fillText(text, W / 2, H / 2 + 4);
  }, { repeat: false }) }));
  const m = labelCache.get(key), grp = new THREE.Group();
  for (const s of [1, -1]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.position.z = s * 0.03; q.rotation.y = s > 0 ? 0 : Math.PI; grp.add(q); }
  grp.position.set(p[0], p[1], p[2]);
  return grp;
}

/** Lobbyist drone: the stock drone's size, with a briefcase of cash slung underneath and a name tag. */
export function lobbyistDrone() {
  const b = new ModelBuilder();
  b.add('body', sphere(0.6, 14, 10), { p: [0, 1.5, 0], s: [1, 0.5, 1.2] });
  b.add('eye', sphere(0.2, 10, 8), { p: [0, 1.45, 0.62] });
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { b.add('arm', cyl(0.06, 0.06, 1.2, 6), { p: [x * 0.55, 1.55, z * 0.55], r: [Math.PI / 2, 0, x * z > 0 ? -Math.PI / 4 : Math.PI / 4] }); b.add('rotor', cyl(0.5, 0.5, 0.04, 14), { p: [x * 0.95, 1.7, z * 0.95] }); }
  b.add('arm', cyl(0.03, 0.03, 0.5, 4), { p: [0, 1.05, 0] });
  b.add('case', box(0.9, 0.6, 0.25, 0.06, 2), { p: [0, 0.55, 0] });
  b.add('cash', box(0.6, 0.12, 0.27, 0.02, 1), { p: [0, 0.62, 0] });
  const grp = b.build({ body: paint(0x12142b, { rough: 0.35 }), eye: glow(0x38ff74, 3), arm: MAT.dark, rotor: new THREE.MeshStandardMaterial({ color: 0x9aa4b8, transparent: true, opacity: 0.45, roughness: 0.4 }), case: paint(0x6b4a2a, { rough: 0.5 }), cash: plastic(0x58b368, 0.7) });
  grp.add(labelBoard('LOBBYIST', 1.5, 0.45, [0, 2.15, 0], { bg: '#12142b', fg: '#38ff74' }));
  return fewDraws(grp);
}

/* ---------- the joke pass: big set pieces ---------- */
/** A man in a suit, about 1.9 m tall before scaling, facing +Z. */
export function suit(tint = SUIT_TINTS[0]) {
  const b = new ModelBuilder();
  for (const s of [1, -1]) { b.add('suit', cyl(0.13, 0.12, 0.9, 7), { p: [s * 0.15, 0.45, 0] }); b.add('suit', box(0.2, 0.12, 0.34, 0.04, 1), { p: [s * 0.15, 0.06, 0.06] }); }
  b.add('suit', box(0.62, 0.72, 0.34, 0.12, 2), { p: [0, 1.25, 0] });
  b.add('shirt', box(0.2, 0.5, 0.05, 0.02, 1), { p: [0, 1.36, 0.17] });
  b.add('tie', box(0.08, 0.42, 0.06, 0.02, 1), { p: [0, 1.32, 0.19] });
  for (const s of [1, -1]) b.add('suit', cyl(0.08, 0.08, 0.7, 6), { p: [s * 0.37, 1.18, 0.02], r: [0, 0, s * 0.12] });
  b.add('tie', box(0.42, 0.3, 0.1, 0.03, 1), { p: [0.44, 0.75, 0.04] });                    // a briefcase (in tie red: fewer materials)
  b.add('head', sphere(0.17, 10, 8), { p: [0, 1.78, 0] });
  b.add('shirt', new THREE.SphereGeometry(0.175, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2.2), { p: [0, 1.8, -0.01] });   // white hair
  return b.build({ suit: plastic(new THREE.Color(0x23262e).multiply(new THREE.Color(tint)).getHex(), 0.7), shirt: plastic(0xf2f2f0, 0.6), tie: plastic(0xb3122a, 0.5), head: plastic(0xe6b98f, 0.7) }, { cast: false });
}
export const SUIT_TINTS = [0x23262e, 0x1f2a44, 0x2e2e2e, 0x3a3f4b, 0x14161c];

/**
 * The revolving door, built over the road: REGULATOR (marble, -X) and INDUSTRY (glass, +X) either side, joined by a
 * glass skybridge at deckY with the revolving door itself standing on it, so the suits go round over the karts' heads.
 * Local Z runs along the road. userData.door: the part that spins (about Y, at the drum's centre); userData.drum: the
 * drum's floor centre; userData.signs: board centres (reg, ind, door) in local space.
 */
export function revolvingDoorBridge({ span = 60, deckY = 10, TW = 15, TH = 36, R = 7.2, DH = 9 } = {}) {
  const grp = new THREE.Group(), b = new ModelBuilder(), D = 7.5, rx = -span / 2, ix = span / 2, low = -16;
  // REGULATOR: marble with pilasters, a cornice and a pediment, on a plinth that reaches down to whatever ground is there
  b.add('marbleD', box(TW + 3, 2.4 - low, TW + 3, 0.2, 2), { p: [rx, (2.4 + low) / 2, 0] });
  b.add('marble', box(TW, TH, TW, 0.2, 2), { p: [rx, 2.4 + TH / 2, 0] });
  for (const s of [1, -1]) for (let k = 0; k < 5; k++) { const u = -TW / 2 + 1.2 + k * (TW - 2.4) / 4; b.add('col', box(0.6, TH - 3, 0.9, 0.1, 1), { p: [rx + s * (TW / 2 + 0.2), 2.4 + (TH - 3) / 2 + 0.5, u] }); }
  for (const s of [1, -1]) for (let f = 0; f < 8; f++) for (let k = 0; k < 4; k++) b.add('win', box(0.2, 2.4, 1.6, 0.05, 1), { p: [rx + s * (TW / 2 + 0.05), 6 + f * 4, -TW / 2 + 2.6 + k * (TW - 5.2) / 3] });
  for (const s of [1, -1]) for (let f = 0; f < 8; f++) for (let k = 0; k < 4; k++) b.add('win', box(1.6, 2.4, 0.2, 0.05, 1), { p: [rx - TW / 2 + 2.6 + k * (TW - 5.2) / 3, 6 + f * 4, s * (TW / 2 + 0.05)] });
  b.add('gold', box(TW + 1.2, 1.2, TW + 1.2, 0.1, 1), { p: [rx, 2.4 + TH + 0.6, 0] });
  b.add('marbleD', box(TW + 0.4, 2.2, TW + 0.4, 0.2, 2), { p: [rx, 2.4 + TH + 2.3, 0] });
  // INDUSTRY: a blue glass tower with a dark crown
  b.add('dark', box(TW + 3, 2.4 - low, TW + 3, 0.2, 2), { p: [ix, (2.4 + low) / 2, 0] });
  b.add('glass', box(TW, TH + 4, TW, 0.2, 2), { p: [ix, 2.4 + (TH + 4) / 2, 0] });
  for (let f = 1; f < 11; f++) b.add('mull', box(TW + 0.15, 0.25, TW + 0.15, 0.05, 1), { p: [ix, 2.4 + f * (TH + 4) / 11, 0] });
  for (const u of [-TW / 4, 0, TW / 4]) for (const s of [1, -1]) { b.add('mull', box(0.25, TH + 4, 0.2, 0.05, 1), { p: [ix + u, 2.4 + (TH + 4) / 2, s * (TW / 2 + 0.05)] }); b.add('mull', box(0.2, TH + 4, 0.25, 0.05, 1), { p: [ix + s * (TW / 2 + 0.05), 2.4 + (TH + 4) / 2, u] }); }
  b.add('dark', box(TW + 0.6, 2.4, TW + 0.6, 0.2, 2), { p: [ix, 2.4 + TH + 4 + 1.2, 0] });
  // the skybridge: a deck from tower to tower, a gold fascia either side, railing posts
  const inner = span - TW;
  b.add('dark', box(inner + 1, 1.6, D, 0.2, 2), { p: [0, deckY - 0.8, 0] });
  for (const s of [1, -1]) { b.add('gold', box(inner + 1, 0.5, 0.3, 0.05, 1), { p: [0, deckY - 1.1, s * (D / 2 + 0.1)] }); b.add('dark', box(inner + 1, 0.25, 0.25, 0.05, 1), { p: [0, deckY + 1.15, s * (D / 2 - 0.15)] }); }
  for (let k = 0; k <= 8; k++) { const x = -inner / 2 + 0.5 + k * (inner - 1) / 8; if (Math.abs(x) < R + 0.5) continue; for (const s of [1, -1]) b.add('dark', box(0.18, 1.2, 0.18, 0.04, 1), { p: [x, deckY + 0.6, s * (D / 2 - 0.15)] }); }
  // the drum on the deck: floor, crown with a gold band, posts, two curved glass walls left open toward the towers
  b.add('dark', cyl(R + 0.5, R + 0.7, 0.6, 40), { p: [0, deckY + 0.3, 0] });
  b.add('dark', cyl(R + 0.5, R + 0.7, 0.9, 40), { p: [0, deckY - 1.3, 0] });
  b.add('dark', cyl(R + 0.7, R + 0.7, 1.8, 40), { p: [0, deckY + 0.6 + DH + 0.9, 0] });
  b.add('gold', cyl(R + 0.75, R + 0.75, 0.4, 40, true), { p: [0, deckY + 0.6 + DH + 0.2, 0] });
  for (const s of [1, -1]) for (let k = 0; k <= 4; k++) { const a = s * Math.PI / 2 + Math.PI / 2 + (k - 2) * 0.42; b.add('dark', cyl(0.2, 0.2, DH, 8), { p: [Math.sin(a) * R, deckY + 0.6 + DH / 2, Math.cos(a) * R] }); }
  grp.add(b.build({ marble: plastic(0xf2efe6, 0.55), marbleD: plastic(0xe0d9c8, 0.62), col: plastic(0xfaf8f2, 0.45), win: plastic(0x3a3f4a, 0.4, 0.2), gold: paint(0xd4af37, { rough: 0.3, metal: 0.65, clear: 0.4 }), dark: plastic(0x23262e, 0.45, 0.4), glass: new THREE.MeshStandardMaterial({ color: 0x5aa2d8, roughness: 0.12, metalness: 0.55, envMapIntensity: 1.4 }), mull: plastic(0x1b2533, 0.4, 0.5) }));
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xbfe2ff, transparent: true, opacity: 0.26, roughness: 0.05, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide });
  { const wb = new ModelBuilder(); for (const s of [1, -1]) wb.add('w', new THREE.CylinderGeometry(R, R, DH, 24, 1, true, s > 0 ? -0.95 : Math.PI - 0.95, 1.9), { p: [0, deckY + 0.6 + DH / 2, 0] }); grp.add(wb.build({ w: wallMat }, { cast: false })); grp.children.at(-1).children[0].renderOrder = 2; }
  // the door: four glass wings on a post
  const door = new THREE.Group(), d = new ModelBuilder();
  d.add('frame', cyl(0.4, 0.4, DH, 12), { p: [0, DH / 2, 0] });
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2;
    d.add('frame', box(R - 0.5, 0.4, 0.35, 0.1, 1), { p: [Math.cos(a) * (R / 2), DH - 0.2, -Math.sin(a) * (R / 2)], r: [0, a, 0] });
    d.add('frame', box(R - 0.5, 0.4, 0.35, 0.1, 1), { p: [Math.cos(a) * (R / 2), 0.4, -Math.sin(a) * (R / 2)], r: [0, a, 0] });
    d.add('frame', box(0.35, DH, 0.35, 0.1, 1), { p: [Math.cos(a) * (R - 0.4), DH / 2, -Math.sin(a) * (R - 0.4)] });
    d.add('pane', box(R - 0.9, DH - 1.1, 0.12, 0.04, 1), { p: [Math.cos(a) * (R / 2), DH / 2, -Math.sin(a) * (R / 2)], r: [0, a, 0] });
  }
  door.add(d.build({ frame: paint(0xd4af37, { rough: 0.3, metal: 0.65 }), pane: new THREE.MeshStandardMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.32, roughness: 0.05, depthWrite: false }) }, { cast: false }));
  door.position.y = deckY + 0.6;
  grp.add(door);
  grp.userData.door = door; grp.userData.drum = [0, deckY + 0.6, 0];
  grp.userData.signs = { reg: [rx, 2.4 + TH + 7.6, 0], ind: [ix, 2.4 + TH + 4 + 7.4, 0], door: [0, deckY + 0.6 + DH + 5.2, 0] };
  return grp;
}

/** A road barricade: a red-and-white striped board on two splayed legs, 1.5 m wide. Faces +Z. */
export function barricade() {
  const b = new ModelBuilder();
  for (const s of [1, -1]) { b.add('leg', new THREE.BoxGeometry(0.1, 1.15, 0.1), { p: [s * 0.6, 0.55, 0.15], r: [0.25, 0, 0] }); b.add('leg', new THREE.BoxGeometry(0.1, 1.15, 0.1), { p: [s * 0.6, 0.55, -0.15], r: [-0.25, 0, 0] }); }
  b.add('board', new THREE.BoxGeometry(1.55, 0.32, 0.06), { p: [0, 0.95, 0] });
  b.add('board', new THREE.BoxGeometry(1.55, 0.32, 0.06), { p: [0, 0.5, 0] });
  const tex = canvasTex(128, 32, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); g.fillStyle = '#d61f2c'; for (let x = -32; x < w; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 32, 0); g.lineTo(x + 16, 0); g.fill(); } }, { repeat: false });
  return b.build({ leg: plastic(0x8a8f99, 0.5, 0.3), board: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }) });
}

/** A bronze statue of a senator on the phone (a flip phone, naturally), about 19 m tall with its plinth. Faces +Z. */
export function phoneStatue() {
  const b = new ModelBuilder(), P = 5.5;
  b.add('stone', box(10, P, 8, 0.25, 2), { p: [0, P / 2, 0] });
  b.add('stoneD', box(11, 0.8, 9, 0.2, 1), { p: [0, P - 0.1, 0] });
  b.add('stoneD', box(11.4, 1, 9.4, 0.2, 1), { p: [0, 0.5, 0] });
  const S = 6.6;                                                    // the figure is a 2 m man scaled up
  const at = (x, y, z) => [x * S, P + y * S, z * S];
  for (const s of [1, -1]) { b.add('bronze', cyl(0.14 * S, 0.13 * S, 0.95 * S, 10), { p: at(s * 0.16, 0.48, 0) }); b.add('bronze', box(0.22 * S, 0.12 * S, 0.36 * S, 0.04 * S, 1), { p: at(s * 0.16, 0.06, 0.06) }); }
  b.add('bronze', box(0.66 * S, 0.78 * S, 0.38 * S, 0.12 * S, 2), { p: at(0, 1.3, 0) });
  b.add('bronze', box(0.7 * S, 0.12 * S, 0.4 * S, 0.05 * S, 1), { p: at(0, 1.66, 0) });
  b.add('bronze', cyl(0.085 * S, 0.085 * S, 0.72 * S, 8), { p: at(-0.4, 1.22, 0.02), r: [0, 0, -0.1] });   // one arm down
  b.add('bronze', cyl(0.085 * S, 0.085 * S, 0.42 * S, 8), { p: at(0.38, 1.45, 0.04), r: [0, 0, 0.5] });     // the other up to the ear
  b.add('bronze', cyl(0.08 * S, 0.08 * S, 0.4 * S, 8), { p: at(0.36, 1.72, 0.06), r: [0, 0, -0.65] });
  b.add('bronze', sphere(0.19 * S, 14, 10), { p: at(0, 1.92, 0) });
  b.add('bronze', sphere(0.08 * S, 8, 6), { p: at(0, 1.84, 0.17) });            // nose
  // the flip phone, open, at his ear, with its little antenna
  b.add('phone', box(0.09 * S, 0.2 * S, 0.035 * S, 0.01 * S, 1), { p: at(0.21, 1.86, 0.06), r: [0.2, 0, -0.2] });
  b.add('phone', box(0.09 * S, 0.18 * S, 0.035 * S, 0.01 * S, 1), { p: at(0.2, 2.03, 0.12), r: [-0.7, 0, -0.2] });
  b.add('phone', cyl(0.008 * S, 0.008 * S, 0.12 * S, 5), { p: at(0.25, 2.12, 0.17), r: [-0.6, 0, -0.2] });
  b.add('gold', box(0.1 * S, 0.06 * S, 0.02 * S, 0.01 * S, 1), { p: at(0.2, 2.0, 0.145), r: [-0.7, 0, -0.2] });
  return b.build({ stone: plastic(0xe8e1d0, 0.7), stoneD: plastic(0xd6cdb9, 0.75), bronze: paint(0x4f8a74, { rough: 0.55, metal: 0.35, clear: 0.2 }), phone: plastic(0x2a2d36, 0.4, 0.4), gold: glow(0x9fe6ff, 1.2) });
}

/** The K Street cash cannon: a gold cannon on a carriage, barrel along +Z raised by `elev`. userData.muzzle: local muzzle point. */
export function cashCannon({ elev = 0.62 } = {}) {
  const grp = new THREE.Group(), b = new ModelBuilder();
  b.add('wood', box(4.2, 1.4, 7, 0.2, 2), { p: [0, 1.6, -0.6] });
  for (const s of [1, -1]) { b.add('wheel', cyl(1.6, 1.6, 0.5, 20), { p: [s * 2.4, 1.6, 0.6], r: [0, 0, Math.PI / 2] }); b.add('gold', cyl(0.4, 0.4, 0.62, 10), { p: [s * 2.4, 1.6, 0.6], r: [0, 0, Math.PI / 2] }); }
  b.add('wood', box(2.6, 0.8, 4, 0.2, 2), { p: [0, 0.4, -4.4] });
  const barrel = new ModelBuilder(), L = 9;
  barrel.add('gold', lathe([[0, -1.4], [1.25, -1.4], [1.35, -0.6], [1.1, 0], [0.95, L * 0.7], [1.1, L * 0.72], [1.0, L], [0.7, L], [0.7, L - 0.3], [0, L - 0.3]], 20));
  barrel.add('dark', cyl(0.68, 0.68, 0.1, 16), { p: [0, L - 0.25, 0] });
  barrel.add('gold', sphere(0.8, 12, 8), { p: [0, -1.8, 0] });
  const bar = barrel.build({ gold: paint(0xd4af37, { rough: 0.28, metal: 0.8, clear: 0.4 }), dark: MAT.black });
  const pivot = new THREE.Group(); pivot.position.set(0, 3.1, 0.4); pivot.rotation.x = Math.PI / 2 - elev; pivot.add(bar); grp.add(pivot);
  grp.add(b.build({ wood: plastic(0x5a3a22, 0.8), wheel: plastic(0x3a2616, 0.8), gold: paint(0xd4af37, { rough: 0.3, metal: 0.7 }) }));
  grp.userData.muzzle = [0, 3.1 + Math.sin(elev) * (L - 0.3), 0.4 + Math.cos(elev) * (L - 0.3)];
  grp.userData.elev = elev;
  return grp;
}

/** A giant lectern with a senator behind it and a huge open book. Faces +Z (the lectern front). userData.face: the front panel (centre, w, h). userData.page: the turning page. */
export function filibusterLectern() {
  const grp = new THREE.Group(), b = new ModelBuilder();
  b.add('stone', box(16, 3.2, 12, 0.2, 2), { p: [0, -0.4, -1] });   // seat the back of the stage in the slope
  b.add('wood', box(9, 9, 4, 0.3, 2), { p: [0, 1.2 + 4.5, 1.5] });
  b.add('wood', box(10, 0.8, 5.4, 0.2, 2), { p: [0, 10.6, 1.4], r: [0.25, 0, 0] });
  b.add('gold', box(9.2, 0.4, 0.3, 0.05, 1), { p: [0, 9.6, 3.55] });
  for (const s of [1, -1]) b.add('dark', cyl(0.12, 0.12, 2.6, 6), { p: [s * 1.2, 12, 2.8], r: [0.5, 0, s * 0.2] });     // microphones
  // The hairpin also shows the senator from the side and behind.
  for (const side of [-1, 1]) {
    b.add('suit', box(2, 7.6, 2.4, 0.25, 2), { p: [side * 1.25, 5.6, -2.2] });
    b.add('dark', box(2.15, 0.8, 2.95, 0.25, 2), { p: [side * 1.25, 1.6, -2.05] });
  }
  b.add('suit', box(6.2, 5, 3, 0.8, 3), { p: [0, 11.5, -2.2] });
  b.add('shirt', box(1.6, 3.2, 0.2, 0.1, 1), { p: [0, 12.2, -0.65] });
  b.add('tie', box(0.6, 2.8, 0.25, 0.1, 1), { p: [0, 12.0, -0.55] });
  b.add('head', sphere(1.9, 16, 12), { p: [0, 15.6, -2.0] });
  b.add('hair', new THREE.SphereGeometry(1.95, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), { p: [0, 15.9, -2.1] });
  for (const s of [1, -1]) b.add('dark', box(0.5, 0.18, 0.1, 0.03, 1), { p: [s * 0.7, 15.9, -0.2] });               // reading glasses
  // the book: two thick halves open on the lectern
  for (const s of [1, -1]) b.add('paper', box(3.6, 0.6, 3.8, 0.1, 1), { p: [s * 1.85, 11.4, 1.3], r: [0.25, 0, -s * 0.06] });
  grp.add(b.build({ stone: plastic(0xe8e1d0, 0.7), wood: plastic(0x6b4325, 0.6), gold: paint(0xd4af37, { rough: 0.3, metal: 0.65 }), dark: MAT.dark, suit: plastic(0x1f2a44, 0.7), shirt: plastic(0xffffff, 0.6), tie: plastic(0x1f3f8a, 0.5), head: plastic(0xe6b98f, 0.7), hair: plastic(0xd9dbe0, 0.8), paper: plastic(0xf7f2e2, 0.7) }));
  const page = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.6).translate(1.7, 0, 0), new THREE.MeshStandardMaterial({ color: 0xfffbef, roughness: 0.7, side: THREE.DoubleSide }));
  const hinge = new THREE.Group(); hinge.position.set(0, 11.75, 1.3); hinge.rotation.x = -Math.PI / 2 + 0.25; hinge.add(page); grp.add(hinge);
  grp.userData.page = hinge;
  grp.userData.face = { c: [0, 5.6, 3.52], w: 8.2, h: 6.4 };
  return grp;
}

/** One dollar bill as a small flat quad (instance it). */
export function billGeometry() {
  const g = new THREE.PlaneGeometry(2.6, 1.12);
  return g;
}
export const billMaterial = () => new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide, map: canvasTex(128, 56, (g, w, h) => {
  g.fillStyle = '#9fd6a0'; g.fillRect(0, 0, w, h); g.strokeStyle = '#2f6b3a'; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6);
  g.fillStyle = '#2f6b3a'; g.beginPath(); g.ellipse(w / 2, h / 2, 13, 17, 0, 0, 7); g.fill(); g.fillStyle = '#9fd6a0'; g.font = 'bold 24px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', w / 2, h / 2 + 1);
}, { repeat: false }) });

/* ---------- the ballroom construction zone (#113) ---------- */
const SITE_FONT = '"Luckiest Guy", "Arial Black", sans-serif';
const SITE_SANS = '"Arial Black", "Helvetica Neue", Arial, sans-serif';

/** The site board's face: drawn once, used on both sides of the panel so the back reads the right way round. */
function ballroomBoardTex() {
  return canvasTex(1024, 364, (g, w, h) => {
    g.fillStyle = '#f2efe6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d4af37'; g.lineWidth = 12; g.strokeRect(10, 10, w - 20, h - 20);
    g.strokeStyle = '#12142b'; g.lineWidth = 3; g.strokeRect(28, 28, w - 56, h - 56);
    textFit(g, 'EAST WING', w / 2, 74, w - 140, 62, 62, SITE_SANS, { fill: '#8a6d1f' });
    textFit(g, 'STATE BALLROOM', w / 2, 186, w - 110, 138, 138, SITE_FONT, { fill: '#12142b' });
    textFit(g, 'BLACK TIE · HARD HAT', w / 2, 298, w - 140, 56, 56, SITE_SANS, { fill: '#b3122a' });
  }, { repeat: false, aniso: 8 });
}

/**
 * The ballroom construction zone: a marble wing half demolished, hoardings round a gravel slab,
 * a tower crane lifting a gold chandelier out of the ruins, and one big site board.
 * The front faces +Z. The geometry is merged by material and the two sign faces share a mesh.
 */
export function ballroomSite() {
  const grp = new THREE.Group(), b = new ModelBuilder();
  const BASE = 0.6;   // top of the slab; everything stands on it
  // the slab the whole site sits on
  b.add('site', box(30, 1.0, 16.5, 0.05, 1), { p: [0, 0.1, 0] });
  // --- the wing: the east half still standing ---
  b.add('marble', box(11.5, 7.6, 0.6, 0.15, 2), { p: [7.75, BASE + 3.8, 3.4] });          // front wall
  b.add('marble', box(11.5, 7.6, 0.6, 0.15, 2), { p: [7.75, BASE + 3.8, -3.4] });         // back wall
  b.add('marble', box(0.6, 7.6, 7.4, 0.15, 2), { p: [13.5, BASE + 3.8, 0] });             // east end wall
  for (const x of [3.6, 7.75, 11.9]) column(b, x, BASE, 7.6, 3.4, 0.55, 'marble', 'marbleD');
  b.add('gold', box(11.7, 0.35, 0.85, 0.05, 1), { p: [7.75, BASE + 7.15, 3.4] });         // cornice line
  b.add('marbleD', box(12.1, 0.9, 1.1, 0.1, 1), { p: [7.75, BASE + 8.05, 3.4] });         // entablature
  b.add('marble', prism(9, 2.4, 1.2), { p: [7.75, BASE + 8.5, 3.4] });                    // pediment
  b.add('marbleD', box(11, 0.3, 6.4, 0.05, 1), { p: [7.75, BASE + 0.15, 0] });            // ballroom floor
  // Without dark recesses and broken glazing, the intact white half reads
  // as a solid box behind the sign. Leave one bay boarded up.
  for (const x of [5.65, 9.85]) {
    b.add('glass', box(2.55, 3.9, 0.16), { p: [x, BASE + 3.55, 3.78] });
    b.add('marbleD', box(2.95, 0.24, 0.58), { p: [x, BASE + 1.57, 3.9] });
    b.add('gold', box(0.11, 3.9, 0.12), { p: [x, BASE + 3.55, 3.89] });
    b.add('gold', box(2.55, 0.1, 0.12), { p: [x, BASE + 4.12, 3.89] });
  }
  b.add('timber', box(3.15, 0.45, 0.16), { p: [5.65, BASE + 3.05, 4.03], r: [0, 0, -0.38] });
  // the break: jagged ends where the demolition stopped
  b.add('marble', prism(3.4, 1.4, 1.1), { p: [3.6, BASE + 8.35, 3.4], r: [0, 0, 0.35] }); // a pediment chunk, slipping
  b.add('marble', box(0.9, 5.2, 0.7, 0.08, 1), { p: [1.8, BASE + 2.6, 3.4], r: [0, 0, 0.16] });
  b.add('marbleD', box(0.8, 2.8, 0.7, 0.08, 1), { p: [1.15, BASE + 1.4, 3.4], r: [0, 0, -0.24] });
  b.add('marble', box(0.9, 6.4, 0.7, 0.08, 1), { p: [1.9, BASE + 3.2, -3.4], r: [0, 0, 0.1] });
  for (const [rx, rz, ry] of [[0.3, 0.4, 2.9], [-0.2, 0.55, 2.2], [0.45, -0.3, 3.4]])     // rebar poking out of the break
    b.add('site', cyl(0.05, 0.05, 1.8, 5), { p: [1.45, BASE + ry, 3.4], r: [rx, 0, rz] });
  // An open steel bay frames the chandelier. The flanges catch the sun;
  // the X-bracing and missing walls let the sky show through the new wing.
  for (const x of [-13, -6.4, 0.2]) {
    for (const z of [-3.8, 3.8]) {
      b.add('steel', box(0.32, 8.9, 0.48), { p: [x, BASE + 4.45, z] });
      for (const d of [-0.28, 0.28]) b.add('steel', box(0.78, 8.9, 0.13), { p: [x, BASE + 4.45, z + d] });
    }
    b.add('steel', box(0.45, 0.62, 8.35), { p: [x, BASE + 8.8, 0] });
  }
  for (const z of [-3.8, 3.8]) {
    for (const y of [4.4, 8.8]) b.add('steel', box(14, 0.55, 0.45), { p: [-6.4, BASE + y, z] });
  }
  for (const x of [-9.7, -3.1]) {
    for (const slope of [-1, 1]) b.add('steel', box(8.0, 0.22, 0.24), {
      p: [x, BASE + 6.6, -3.8], r: [0, 0, slope * 0.59],
    });
  }
  // --- the west half: demolished to stubs and rubble ---
  b.add('marbleD', box(13, 1.7, 0.6, 0.1, 1), { p: [-6, BASE + 0.85, 3.4] });             // front wall stub
  b.add('marbleD', box(13, 2.6, 0.6, 0.1, 1), { p: [-6, BASE + 1.3, -3.4] });             // back wall stub
  b.add('marbleD', box(0.6, 3.4, 7.4, 0.1, 1), { p: [-12.8, BASE + 1.7, 0] });            // west end remnant
  b.add('marble', cyl(0.55, 0.62, 2.3, 12), { p: [-9.5, BASE + 1.15, 3.4] });             // column stumps
  b.add('marble', cyl(0.55, 0.62, 1.3, 12), { p: [-3.5, BASE + 0.65, -3.4] });
  b.add('marble', cyl(0.55, 0.55, 3.2, 12), { p: [-5.5, BASE + 0.55, 0.8], r: [Math.PI / 2, 0, 0.15] });   // a fallen column
  b.add('marbleD', box(4.6, 0.5, 3.2, 0.08, 1), { p: [-0.5, BASE + 0.42, -1.5], r: [0, 0.3, 0.14] });      // a fallen slab
  b.add('site', sphere(2.6, 10, 7), { p: [-9, BASE, -0.5], s: [1, 0.38, 1] });            // rubble piles
  b.add('site', sphere(2.0, 10, 7), { p: [-3, BASE, 1.8], s: [1, 0.4, 1] });
  b.add('site', sphere(1.5, 9, 6), { p: [-11.5, BASE, 2.6], s: [1, 0.42, 1] });
  b.add('gold', box(2.4, 0.4, 0.55, 0.06, 1), { p: [-7.6, BASE + 0.72, 1.1], r: [0, 0.7, 0.1] });          // a gold cornice chunk in the rubble
  // --- hoardings round the slab, with a gold stripe on the front ---
  b.add('site', box(17, 2.6, 0.25, 0.05, 1), { p: [-5.5, BASE + 1.3, 7.6] });
  b.add('site', box(10, 2.6, 0.25, 0.05, 1), { p: [9, BASE + 1.3, 7.6] });
  b.add('site', box(28, 2.6, 0.25, 0.05, 1), { p: [0, BASE + 1.3, -7.6] });
  b.add('site', box(0.25, 2.6, 15, 0.05, 1), { p: [-14, BASE + 1.3, 0] });
  b.add('site', box(0.25, 2.6, 15, 0.05, 1), { p: [14, BASE + 1.3, 0] });
  b.add('gold', box(17, 0.45, 0.28, 0.04, 1), { p: [-5.5, BASE + 2.35, 7.6] });
  b.add('gold', box(10, 0.45, 0.28, 0.04, 1), { p: [9, BASE + 2.35, 7.6] });
  // --- the tower crane, standing in the ruins ---
  b.add('site', box(3.6, 1.1, 3.6, 0.08, 1), { p: [-8, BASE + 0.55, 0.8] });              // crane base
  b.add('crane', box(1.15, 14.5, 1.15, 0.06, 1), { p: [-8, BASE + 1.1 + 7.25, 0.8] });    // mast
  b.add('crane', box(0.95, 14.5, 0.95, 0.06, 1), { p: [-8, BASE + 1.1 + 7.25, 0.8], r: [0, Math.PI / 4, 0] });
  b.add('crane', box(1.9, 1.7, 1.9, 0.1, 1), { p: [-8, BASE + 16.45, 0.8] });             // cab
  b.add('crane', box(0.35, 2.6, 0.35, 0.05, 1), { p: [-8, BASE + 18.6, 0.8] });           // apex post
  // The jib points out across the fence. Its trolley and the load share the
  // same axis; the chandelier hangs in front of the steel, clear of the crane mast.
  const jibYaw = -0.78;
  const along = (d, y) => [-8 + Math.cos(jibYaw) * d, BASE + y, 0.8 - Math.sin(jibYaw) * d];
  b.add('crane', box(24, .9, 1.15), { p: along(4, 17.35), r: [0, jibYaw, 0] });
  b.add('site', box(2.3, 2.8, 2), { p: along(-6.9, 16), r: [0, jibYaw, 0] });
  for (const d of [-6.9, 14.8]) {
    b.add('crane', tube([along(0, 19.6), along(d, 17.8)], .14, 1, 5));
  }
  const [cx, , cz] = along(10.6, 0);
  b.add('site', box(1.25, .85, 1.6), { p: along(10.6, 16.6), r: [0, jibYaw, 0] });
  b.add('site', cyl(.14, .14, 4.25, 6), { p: [cx, BASE + 14.25, cz] });
  b.add('gold', torus(.53, .17, 6, 12), { p: [cx, BASE + 11.75, cz] });
  // Blue construction netting ends halfway across one bay. Against it the
  // gold arms, ivory candles, and cool crystal drops read as three silhouettes.
  b.add('net', box(12.8, 8.5, .14), { p: [-5.9, BASE + 4.5, -3.35] });
  const fixture = (r, y, theta) => [cx + Math.cos(theta) * r, BASE + y, cz + Math.sin(theta) * r];
  b.add('gold', cyl(.36, .49, 5.8, 12), { p: [cx, BASE + 8.55, cz] });
  for (const [radius, base, count, phase] of [[4.55, 6.2, 8, .15], [2.55, 9.1, 5, .55]]) {
    for (let k = 0; k < count; k++) {
      const angle = phase + k * 2 * Math.PI / count;
      b.add('gold', tube([fixture(.30, base + .65, angle), fixture(radius * .52, base - .48, angle),
        fixture(radius * .86, base - .33, angle), fixture(radius, base + .93, angle)], .22, 12, 6));
      b.add('gold', cyl(.65, .26, .41, 10), { p: fixture(radius, base + 1.05, angle) });
      b.add('ivory', cyl(.22, .29, 1.2, 9), { p: fixture(radius, base + 1.76, angle) });
      b.add('ivory', sphere(.27, 8, 7), { p: fixture(radius, base + 2.49, angle), s: [.8, 1.55, .8] });
      b.add('crystal', new THREE.OctahedronGeometry(.55), {
        p: fixture(radius * .77, base - 1.14, angle), s: [.82, 1.62, .82],
      });
    }
  }
  b.add('gold', sphere(.78, 12, 8), { p: [cx, BASE + 5.85, cz] });
  b.add('crystal', new THREE.OctahedronGeometry(.92), { p: [cx, BASE + 4.45, cz], s: [.86, 1.65, .86] });
  // the site board's posts and backing board (in the 'site' bucket, so they cost no extra draw call)
  for (const x of [6.2, 13.8]) b.add('site', box(0.3, 4.6, 0.3, 0.05, 1), { p: [x, BASE + 1.8, 8.6] });
  b.add('site', box(9.9, 3.7, 0.14, 0.05, 1), { p: [10, BASE + 3.8, 8.6] });
  grp.add(b.build({
    marble: marble(), marbleD: marbleD(), site: plastic(0x9b968a, 0.9),
    glass: plastic(0x17304b, .42, .18), timber: plastic(0xb58754), net: plastic(0x142e40),
    ivory: glow(0xfff1c0, .42), crystal: paint(0xbdf0ff, { rough: .26, metal: .15 }),
    steel: paint(0x963f28, { rough: 0.72 }), gold: gold(), crane: paint(0xf5a800, { rough: 0.5, clear: 0.25 }),
  }));
  const tex = ballroomBoardTex();
  const face = new THREE.PlaneGeometry(9.6, 3.4), back = new THREE.PlaneGeometry(9.6, 3.4);
  face.translate(10, BASE + 3.8, 8.68); back.rotateY(Math.PI); back.translate(10, BASE + 3.8, 8.52);
  const merged = new THREE.BufferGeometry();   // both faces in one mesh, so the board costs one draw call
  {
    const pos = [], nor = [], uv = [], idx = []; let o = 0;
    for (const g of [face, back]) {
      const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, I = g.index.array;
      for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); uv.push(U.getX(i), U.getY(i)); }
      for (let i = 0; i < I.length; i++) idx.push(I[i] + o);
      o += P.count;
    }
    merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    merged.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    merged.setIndex(idx);
  }
  grp.add(new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 })));
  return grp;
}

/* ================= round 2 (#140): the destruction becomes the hero, the pool goes green =====
   Roger, playtesting: "The White House track doesn't actually show the destroyed ballroom...
   Same with the reflecting pool that's supposed to be green with algae." From the road, #129's
   demolished wing hid behind the Avenue grandstands and the pool rendered swimming-pool blue.
   These props fix the sightlines: everything tall enough to read over the stands, and the
   pool's surface itself carrying the joke (the MKW water-frame principle). */

/** Two merged faces of one textured panel (the ballroomSite board trick): one draw call. */
function panelPair(w, h, tex, y) {
  const face = new THREE.PlaneGeometry(w, h), back = new THREE.PlaneGeometry(w, h);
  face.translate(0, y, 0.09); back.rotateY(Math.PI); back.translate(0, y, -0.09);
  const pos = [], nor = [], uv = [], idx = []; let o = 0;
  for (const g of [face, back]) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, I = g.index.array;
    for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); uv.push(U.getX(i), U.getY(i)); }
    for (let i = 0; i < I.length; i++) idx.push(I[i] + o);
    o += P.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 }));
}

const _sv = new THREE.Vector3(), _sq = new THREE.Quaternion(), _se = new THREE.Euler();
/** Add a centred geometry to bucket `mat` as part of a rigid assembly: rotate by R, place at R·p + T. */
function rigid(b, mat, geo, p, R, T) {
  _sv.set(p[0], p[1], p[2]).applyEuler(_se.set(R[0], R[1], R[2]));
  b.add(mat, geo, { p: [_sv.x + T[0], _sv.y + T[1], _sv.z + T[2]], r: R });
}

/**
 * The wrecking-ball crane: 27 m of rust-red steel standing west of the site, its ball on a
 * 13.5 m chain over the demolished half. The swing group hangs from the jib tip; the track
 * animates userData.swing. Two draw calls: the crane and the swing.
 */
export function wreckCrane() {
  const grp = new THREE.Group(), b = new ModelBuilder();
  b.add('site', box(4.4, 1.2, 4.4, 0.08, 1), { p: [0, 0.6, 0] });                              // base slab
  b.add('site', box(3.2, 1.5, 3.2, 0.08, 1), { p: [0, 1.95, 0] });                             // ballast stack
  b.add('crane', box(1.3, 26, 1.3, 0.06, 1), { p: [0, 15.2, 0] });                             // mast
  b.add('crane', box(1.3, 26, 1.3, 0.06, 1), { p: [0, 15.2, 0], r: [0, Math.PI / 4, 0] });     // mast, crossed (lattice read)
  b.add('crane', box(2.1, 1.9, 2.1, 0.1, 1), { p: [0.7, 27.9, 0] });                           // cab
  b.add('crane', cyl(0.16, 0.16, 3.6, 6), { p: [0, 29.8, 0] });                                // apex post
  b.add('crane', box(31, 0.9, 0.9, 0.06, 1), { p: [4.5, 28.7, 0] });                           // jib and counter-jib
  b.add('site', box(2.4, 3.2, 2.0, 0.06, 1), { p: [-10.6, 26.6, 0] });                         // counterweight
  b.add('gold', cyl(0.05, 0.05, 20.4, 5), { p: [9.4, 29.6, 0], r: [0, 0, -1.47] });             // tie bars
  b.add('gold', cyl(0.05, 0.05, 11.2, 5), { p: [-5.4, 29.6, 0], r: [0, 0, 1.47] });
  grp.add(b.build({ site: plastic(0x8f8a7c, 0.9), crane: paint(0xc1440e, { rough: 0.55, clear: 0.2 }), gold: gold() }));
  fewDraws(grp);
  const swing = new THREE.Group(); swing.position.set(16.5, 28.3, 0);
  const sb = new ModelBuilder();
  sb.add('chain', cyl(0.07, 0.07, 13.5, 5), { p: [0, -6.75, 0] });
  sb.add('chain', box(0.7, 0.8, 0.7, 0.06, 1), { p: [0, -13.2, 0] });                           // connector block
  sb.add('ball', sphere(1.8, 14, 10), { p: [0, -15.2, 0] });                                   // the ball: 3.6 m of dark steel
  swing.add(sb.build({ chain: plastic(0x3a3e46, 0.5, 0.6), ball: plastic(0x23262c, 0.42, 0.7) }));
  grp.add(fewDraws(swing));
  grp.userData.swing = swing;
  return grp;
}

const LETTER_GRIDS = {
  B: ['##.', '#.#', '##.', '#.#', '##.'], A: ['.#.', '#.#', '###', '#.#', '#.#'],
  L: ['#..', '#..', '#..', '#..', '###'], R: ['##.', '#.#', '##.', '#.#', '#.#'],
  O: ['.#.', '#.#', '#.#', '#.#', '.#.'], M: ['#.#', '###', '#.#', '#.#', '#.#'],
};
/** Stamp one block letter into bucket 'gold', rotated by R and shifted by T about its base centre. */
function stampLetter(b, grid, u, cx, y0, z, T, R) {
  _sq.setFromEuler(_se.set(R[0], R[1], R[2]));
  const c = new THREE.Vector3(cx, y0, z), v = new THREE.Vector3();
  grid.forEach((rowStr, row) => {
    [...rowStr].forEach((ch, col) => {
      if (ch !== '#') return;
      v.set(cx + (col - 1) * u, y0 + (4 - row) * u + u / 2, z).sub(c).applyQuaternion(_sq).add(c);
      b.add('gold', box(u * 0.92, u * 0.92, u * 0.85), { p: [v.x + T[0], v.y + T[1], v.z + T[2]], r: R });
    });
  });
}

/**
 * Gold rooftop letters spelling BALLROOM on a sign rail over the ballroom wing, in ballroomSite
 * local coordinates (the track adds this to the site group): posts rise from the entablature,
 * the rail runs in front of the pediment, and the word is failing — the first O slumps, the
 * second O is down on the rail, and the M has toppled forward off the end. One gold draw call
 * plus the rail bucket.
 */
export function ballroomRoofLetters() {
  const grp = new THREE.Group(), b = new ModelBuilder(), BASE = 0.6;
  const railY = BASE + 9.62, z = 4.35, u = 0.38, y0 = railY + 0.14;
  b.add('gold', box(11.8, 0.2, 1.05, 0.04, 1), { p: [7.65, BASE + 8.6, 3.95] });                // mounting ledge, sitting on the entablature
  for (const x of [2.3, 13.0]) b.add('gold', cyl(0.09, 0.09, 0.95, 6), { p: [x, BASE + 9.15, z] });
  b.add('gold', box(11.5, 0.17, 0.17, 0.04, 1), { p: [7.65, railY, z] });                       // the rail
  const word = 'BALLROOM', pitch = 1.42, cx0 = 2.67;
  if (translate(word) !== word) {
    // A single shaped inscription keeps Arabic joining and combining marks.
    // Let its right end sag over the same rail as the falling English blocks.
    const map = canvasTex(1024, 192, (g, w, h) => {
      textFit(g, word, w / 2, h / 2, w - 14, h - 6, 182, '"Arial Black", Arial, sans-serif', { fill: '#ffe083', stroke: '#b88523', lw: 8 });
    }, { repeat: false, aniso: 4 });
    const geo = new THREE.PlaneGeometry(11.4, 2.14, 24), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const sag = Math.max(0, (p.getX(i) - 1.7) / 4) ** 2;
      p.setY(i, p.getY(i) - 1.05 * sag);
      p.setZ(i, 0.45 * sag);
    }
    geo.computeVertexNormals();
    const sign = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, roughness: 0.3, metalness: 0.45 }));
    sign.position.set(7.65, y0 + 0.92, z + 0.12);
    grp.add(sign);
  } else [...word].forEach((ch, i) => {
    const cx = cx0 + i * pitch;
    if (i <= 4) stampLetter(b, LETTER_GRIDS[ch], u, cx, y0, z, [0, 0, 0], [0, 0, 0]);           // B A L L R: still proud
    else if (i === 5) stampLetter(b, LETTER_GRIDS[ch], u, cx, y0, z, [0.12, -0.3, 0], [0, 0, -0.42]);   // first O: slumped
    else if (i === 6) stampLetter(b, LETTER_GRIDS[ch], u, cx, y0, z, [0.3, 0.3, 0], [0, 0, -1.35]);     // second O: down on the rail
    else stampLetter(b, LETTER_GRIDS[ch], u, cx, y0, z, [0.35, -0.81, -1.32], [1.3, 0, 0.15]);          // M: face-up on the ledge below
  });
  grp.add(b.build({ gold: gold() }));
  return grp;
}

/**
 * The collapsed roof section, in ballroomSite local coordinates: a marble roof slab that has
 * crashed from the standing wing's roofline down across the break, gold trim on its low edge,
 * rebar poking out of the torn end. The track adds it to the site group.
 */
export function collapsedRoof() {
  const grp = new THREE.Group(), b = new ModelBuilder(), BASE = 0.6;
  const R = [0.52, 0, 0.1], T = [4.4, BASE + 7.7, 1.2];
  rigid(b, 'marble', box(10.5, 0.5, 6.8, 0.1, 1), [0.25, -0.25, 0], R, T);                      // the slab
  rigid(b, 'gold', box(10.5, 0.55, 0.35, 0.05, 1), [0.25, -0.28, 3.3], R, T);                   // gold trim on the low edge
  rigid(b, 'marbleD', box(10.5, 0.75, 0.55, 0.08, 1), [0.25, -0.38, -3.2], R, T);               // the torn edge
  rigid(b, 'gold', box(2.3, 0.42, 0.55, 0.06, 1), [-2.6, 0.22, 1.1], R, T);                     // a cornice chunk riding it down
  rigid(b, 'gold', box(1.6, 0.4, 0.5, 0.06, 1), [2.8, 0.2, -1.4], R, T);
  for (const x of [-3.4, -0.6, 2.2]) rigid(b, 'site', cyl(0.05, 0.05, 1.7, 5), [x, 0.15, -3.6], R, T);   // rebar poking out of the torn edge
  grp.add(b.build({ marble: marble(), marbleD: marbleD(), gold: gold(), site: plastic(0x9b968a, 0.9) }));
  return grp;
}

/** A gold chandelier, crashed: rings tilted, stem snapped into two pieces, candles everywhere. */
export function crashedChandelier() {
  const grp = new THREE.Group(), b = new ModelBuilder();
  b.add('gold', torus(1.7, 0.1, 8, 22), { p: [0, 0.25, 0], r: [Math.PI / 2 + 0.5, 0, 0.2] });
  b.add('gold', torus(1.05, 0.08, 8, 18), { p: [0.3, 0.75, 0.2], r: [Math.PI / 2 - 0.35, 0.2, 0] });
  b.add('gold', cyl(0.08, 0.08, 1.1, 6), { p: [-0.9, 0.5, -0.4], r: [0.4, 0, 1.15] });           // the stem, snapped sideways
  b.add('gold', cyl(0.08, 0.08, 0.7, 6), { p: [1.3, 0.2, 0.7], r: [1.2, 0, -0.5] });
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; b.add('gold', sphere(0.19, 8, 6), { p: [Math.cos(a) * 1.7, 0.55 + Math.sin(a) * 0.85, Math.sin(a) * 1.7 * 0.45], r: [0.5, 0, 0] }); }
  for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.5; b.add('gold', sphere(0.16, 8, 6), { p: [0.3 + Math.cos(a) * 1.05, 0.95 + Math.sin(a) * 0.4, 0.2 + Math.sin(a) * 1.05 * 0.45] }); }
  b.add('gold', sphere(0.24, 9, 7), { p: [0.1, 0.12, 0.1] });                                   // finial, in the dirt of it
  grp.add(b.build({ gold: gold() }));
  return grp;
}

function fallenBoardTex() {
  return canvasTex(1024, 364, (g, w, h) => {
    g.fillStyle = '#174775'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#4483a4'; g.lineWidth = 2;
    for (let x = 0; x < w; x += 36) g.strokeRect(x, 0, 36, h);
    for (let y = 0; y < h; y += 36) g.strokeRect(0, y, w, 36);
    g.strokeStyle = '#e9f6fa'; g.lineWidth = 6; g.strokeRect(15, 15, w - 30, h - 30);
    textFit(g, 'CONCEPTS OF A PLAN', w / 2, h * .42, w - 85, 104, 104, SITE_FONT, { fill: '#ffffff' });
    textFit(g, 'FLOOR PLAN   /   SHEET 0 OF 0', w / 2, h * .79, w - 115, 42, 42, SITE_SANS, { fill: '#d2e9f0' });
  }, { repeat: false, aniso: 8 });
}

/**
 * The half-fallen contractor’s blueprint leans against the front hoarding on a snapped post.
 */
export function fallenBoard() {
  const grp = new THREE.Group(), b = new ModelBuilder();
  b.add('site', box(0.3, 3.6, 0.3, 0.05, 1), { p: [-3.6, 1.15, 0], r: [0.52, 0, 0] });           // the leaning post
  b.add('site', box(0.3, 1.15, 0.3, 0.05, 1), { p: [3.6, 0.5, 0.3], r: [0.25, 0, -0.35] });     // the snapped one
  grp.add(b.build({ site: plastic(0x9b968a, 0.9) }));
  const panel = panelPair(9.6, 3.4, fallenBoardTex(), 0);
  panel.position.set(0, 2.1, 0.35); panel.rotation.x = -0.46;
  grp.add(panel);
  return grp;
}

/** One jagged chunk of demolished marble, for instanced rubble spill. About 1.5 m across. */
export function rubbleChunk() {
  const grp = new THREE.Group(), b = new ModelBuilder();
  b.add('marbleD', box(1.35, 0.7, 0.95, 0.08, 1), { p: [0, 0.3, 0], r: [0.15, 0.5, 0.08] });
  b.add('site', box(0.85, 0.5, 0.7, 0.06, 1), { p: [0.55, 0.18, 0.32], r: [0, 1.1, 0.3] });
  b.add('marble', box(0.5, 0.95, 0.45, 0.06, 1), { p: [-0.5, 0.4, -0.22], r: [0.4, 0.2, 0.45] });
  b.add('gold', box(0.7, 0.16, 0.3, 0.04, 1), { p: [0.1, 0.62, 0.42], r: [0.2, 0.8, 0] });       // a glint of gold trim in the debris
  grp.add(b.build({ marble: marble(), marbleD: marbleD(), site: plastic(0x9b968a, 0.9), gold: gold() }));
  return grp;
}

/** A flat algae mat for the reflecting pool: a matte green disc, instanced at several scales. */
export function algaePatch(color = 0x4a8028) {
  const grp = new THREE.Group(), b = new ModelBuilder();
  b.add('mat', cyl(1, 1, 0.07, 11), { p: [0, 0.035, 0] });
  b.add('mat', cyl(0.55, 0.62, 0.1, 9), { p: [0.4, 0.05, 0.25] });                             // a thicker scum lump on it
  grp.add(b.build({ mat: plastic(color, 0.95) }));
  return grp;
}

/** A long scum strip for the pool edges. */
export function algaeStrip(color = 0x639c33) {
  const grp = new THREE.Group(), b = new ModelBuilder();
  b.add('mat', box(7, 0.07, 1.15, 0.03, 1), { p: [0, 0.035, 0] });
  grp.add(b.build({ mat: plastic(color, 0.95) }));
  return grp;
}

/** A duck. Origin at the waterline; the track bobs it. About 1.4 m long. */
export function duck() {
  const grp = new THREE.Group(), b = new ModelBuilder();
  b.add('white', sphere(0.55, 10, 8), { p: [0, 0.3, 0], s: [1, 0.72, 1.35] });                  // body
  b.add('white', sphere(0.3, 9, 7), { p: [0, 0.78, 0.52] });                                   // head
  b.add('white', cone(0.2, 0.5, 7), { p: [0, 0.48, -0.66], r: [-0.95, 0, 0] });                // tail, tipped up
  b.add('bill', box(0.34, 0.09, 0.32, 0.03, 1), { p: [0, 0.7, 0.86] });                        // the bill
  grp.add(b.build({ white: plastic(0xf7f5ee, 0.5), bill: paint(0xf08c1a, { rough: 0.45, clear: 0.3 }) }));
  return grp;
}

function poolSignTex() {
  return canvasTex(1024, 300, (g, w, h) => {
    g.fillStyle = '#14401c'; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 46; k++) {                                                                   // algae blobs in the green
      g.fillStyle = `rgba(${40 + (k * 37) % 50},${110 + (k * 53) % 60},40,0.35)`;
      g.beginPath(); g.arc((k * 197) % w, (k * 89) % h, 14 + (k * 29) % 40, 0, 7); g.fill();
    }
    g.strokeStyle = '#d4af37'; g.lineWidth = 10; g.strokeRect(9, 9, w - 18, h - 18);
    textFit(g, 'REFLECTING POOL', w / 2, 78, w - 90, 92, 92, SITE_FONT, { fill: '#f2efe6' });
    textFit(g, 'NOW WITH 100% MORE ALGAE', w / 2, 168, w - 90, 68, 68, SITE_FONT, { fill: '#ffd23c' });
    textFit(g, 'PLEASE DO NOT REFLECT · NO LIFEGUARD ON DUTY (BUDGET CUTS)', w / 2, 248, w - 110, 40, 40, SITE_SANS, { fill: '#cfe8c8' });
  }, { repeat: false, aniso: 8 });
}

/** The pool's north-end sign, 18 m wide: the algae joke at the scale the approach run can read. */
export function poolSign() {
  const grp = new THREE.Group(), b = new ModelBuilder();
  for (const x of [-7.6, 7.6]) b.add('site', box(0.38, 9.9, 0.38, 0.05, 1), { p: [x, 4.95, -0.4] });
  b.add('site', box(17.4, 0.5, 0.4, 0.05, 1), { p: [0, 4.55, -0.4] });                          // bottom rail
  grp.add(b.build({ site: plastic(0x6b6f78, 0.6, 0.4) }));
  grp.add(panelPair(18, 5, poolSignTex(), 7.3));
  return grp;
}

function poolSignSmallTex() {
  return canvasTex(768, 256, (g, w, h) => {
    g.fillStyle = '#14401c'; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 26; k++) {
      g.fillStyle = `rgba(${40 + (k * 41) % 50},${110 + (k * 47) % 60},40,0.35)`;
      g.beginPath(); g.arc((k * 173) % w, (k * 71) % h, 10 + (k * 23) % 30, 0, 7); g.fill();
    }
    g.strokeStyle = '#d4af37'; g.lineWidth = 9; g.strokeRect(8, 8, w - 16, h - 16);
    textFit(g, 'NO REFLECTING', w / 2, 88, w - 70, 96, 96, SITE_FONT, { fill: '#f2efe6' });
    textFit(g, 'THE ALGAE LIVE HERE NOW', w / 2, 188, w - 70, 54, 54, SITE_FONT, { fill: '#ffd23c' });
  }, { repeat: false, aniso: 8 });
}

/** The far-side sign, standing in the water on long posts: it rises out of the algae. */
export function poolSignSmall() {
  const grp = new THREE.Group(), b = new ModelBuilder();
  for (const x of [-3.3, 3.3]) b.add('site', box(0.3, 7.9, 0.3, 0.05, 1), { p: [x, 3.95, -0.35] });
  grp.add(b.build({ site: plastic(0x6b6f78, 0.6, 0.4) }));
  grp.add(panelPair(8.4, 2.8, poolSignSmallTex(), 6.4));
  return grp;
}
