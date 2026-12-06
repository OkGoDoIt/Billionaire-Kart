/* Roadside billboards for Apple Park: the banner/billboard layer the other
   tracks get from their sign atlases, sized to the in-your-face bar — a
   headline a driver can read at racing speed, dead ahead of the approach,
   with a small scene underneath for the second look on the next lap. */
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cone, cyl, plastic, sphere, torus } from './build.js';

const font = 'Arial Black, Arial, sans-serif';
const ink = plastic(0x182132, 0.47);
const metal = plastic(0xb9cdca, 0.42, 0.3);
const paper = plastic(0xf8faf3, 0.68);

/** A big two-line panel on posts, face toward the approaching driver (+Z). */
function billboard(title, caption, { w = 15, h = 3.2, y = 4.3, bg = '#182132', fg = '#ffffff', accent = '#64f0cc', extra } = {}) {
  const b = new ModelBuilder();
  for (const x of [-w / 2 + 1.2, w / 2 - 1.2]) b.add('metal', box(0.42, y + h / 2, 0.42, 0.06, 1), { p: [x, (y + h / 2) / 2 - 0.4, -0.35] });
  b.add('ink', box(w + 0.5, h + 0.5, 0.3, 0.08, 1), { p: [0, y, -0.22] });
  const group = new Group();
  group.add(b.build({ ink, metal }, { cast: false }));
  const tex = canvasTex(1024, Math.round(1024 * h / w), (g, cw, ch) => {
    g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
    g.fillStyle = accent; g.fillRect(0, 0, cw, ch * 0.07); g.fillRect(0, ch * 0.93, cw, ch * 0.07);
    fitText(g, title, cw / 2, caption ? ch * 0.36 : ch * 0.5, cw * 0.94, ch * 0.52, 700, font, { fill: fg });
    if (caption) fitText(g, caption, cw / 2, ch * 0.76, cw * 0.9, ch * 0.3, 360, font, { fill: accent });
  }, { repeat: false });
  const sign = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: tex, toneMapped: false }));
  sign.name = caption ? title + ' / ' + caption : title;
  sign.position.set(0, y, 0);
  group.add(sign);
  if (extra) extra(group);
  return group;
}

/** The spaceship has landed. Please do not touch the spaceship. */
function hoverRing() {
  return billboard('SPACESHIP PARK', 'PLEASE DO NOT TAP THE GLASS', {
    w: 15.5, bg: '#101d2b', fg: '#eaf6ff', accent: '#7ce7ff',
    extra(group) {
      const b = new ModelBuilder();
      // the ring itself, hovering a hand's width over its lawn, gear hidden by planters
      for (const [mat, y, radius] of [['paper', 1.85, 3.82], ['blue', 1.56, 3.66], ['paper', 1.27, 3.80],
        ['blue', 0.98, 3.66], ['paper', 0.69, 3.78]]) {
        b.add(mat, torus(radius, 0.20, 8, 42), { p: [0, y, 2.6], r: [Math.PI / 2, 0, 0] });
      }
      for (const a of [0.4, 1.7, 2.9, 4.2, 5.4]) {
        const x = 3.4 * Math.sin(a), z = 2.6 + 3.4 * Math.cos(a);
        b.add('leaf', box(0.9, 0.7, 0.9, 0.12, 1), { p: [x, 0.35, z] });
      }
      group.add(b.build({ paper, leaf: plastic(0x4d9e57, 0.8), blue: plastic(0x4f9bb7, 0.33, 0.25) }, { cast: false }));
    },
  });
}

/** One port. Forty friends. A chandelier of adapters over a velvet rope. */
function chandelier() {
  return billboard('COURAGE', 'POPULATION: ONE PORT', {
    w: 12.5, bg: '#2b1030', fg: '#ffe9fb', accent: '#ff9df3',
    extra(group) {
      const b = new ModelBuilder();
      // the one-port laptop, standing like an altar (kept low: the panel's
      // lettering starts above it, and nothing in the scene may cross it)
      b.add('metal', box(4.2, 2.6, 0.28, 0.1, 1), { p: [0, 1.55, 2.2], r: [-0.16, 0, 0] });
      b.add('ink', box(3.85, 2.25, 0.1, 0.06, 1), { p: [0, 1.58, 2.38], r: [-0.16, 0, 0] });
      b.add('metal', box(4.8, 0.22, 2.2, 0.06, 1), { p: [0, 0.28, 3.1] });
      b.add('cyan', box(0.5, 0.18, 0.3, 0.03, 1), { p: [-2.42, 0.3, 3.1] });
      // the chandelier: a ring of adapters on strings, hung low and forward
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2, x = Math.sin(a) * 1.7, z = 3.4 + Math.cos(a) * 1.7;
        b.add('metal', cyl(0.03, 0.03, 1.1, 5), { p: [x, 2.85, z] });
        b.add('paper', box(0.62, 0.4, 0.4, 0.09, 1), { p: [x, 2.2, z], r: [0, a, 0.1] });
      }
      group.add(b.build({ metal, ink, paper, cyan: plastic(0x71e7ff, 0.5) }, { cast: false }));
    },
  });
}

/** A solid-gold watch, weighed by a pawnbroker who has seen things. */
function pawnGold() {
  return billboard('WE BUY GOLD', 'SOFTWARE UPDATES NOT ACCEPTED', {
    w: 12.5, bg: '#33240a', fg: '#ffecad', accent: '#ebbe64',
    extra(group) {
      const b = new ModelBuilder();
      b.add('metal', box(6.4, 0.20, 0.24, 0.07, 1), { p: [0, 0.78, 2.95], r: [0, 0, 0.07] });
      b.add('metal', cyl(0.29, 0.48, 0.74, 12), { p: [0, 0.37, 2.95] });
      for (const [x, y] of [[-2.67, 0.67], [2.67, 1.04]]) {
        b.add('gold', cyl(1.42, 1.34, 0.14, 20), { p: [x, y, 2.95] });
      }
      b.add('strap', box(1.12, 0.75, 0.42, 0.11, 1), { p: [-2.67, 2.68, 2.86] });
      b.add('gold', box(2.06, 1.82, 0.55, 0.23, 2), { p: [-2.67, 1.65, 2.96] });
      b.add('ink', box(1.76, 1.51, 0.12, 0.16, 1), { p: [-2.67, 1.65, 3.21] });
      b.add('gold', cyl(0.21, 0.21, 0.34, 12), { p: [-1.58, 1.78, 2.96], r: [0, 0, Math.PI / 2] });
      for (const [x, y, z, turn] of [[2.36, 1.23, 2.72, 0.12], [2.92, 1.23, 3.13, -0.17], [2.60, 1.53, 2.97, 0.06]]) {
        b.add('gold', box(1.21, 0.25, 0.57, 0.07, 1), { p: [x, y, z], r: [0, turn, 0] });
      }
      group.add(b.build({ gold: plastic(0xe5b554, 0.33, 0.7), strap: plastic(0x8f511e, 0.72), ink, metal }, { cast: false }));
    },
  });
}

/** An armored truck delivers the accessory exhibit's stand. */
function standTruck() {
  const b = new ModelBuilder();
  b.add('ink', box(4.9, 2.0, 2.0, 0.16, 1), { p: [0, 1.45, 2.6] });
  b.add('ink', box(1.5, 1.3, 1.9, 0.14, 1), { p: [3.1, 1.1, 2.6] });
  b.add('glass', box(0.9, 0.62, 1.7, 0.08, 1), { p: [3.35, 1.42, 2.6] });
  for (const x of [-1.7, 1.7, 3.1]) {
    for (const z of [1.6, 3.6]) b.add('tyre', cyl(0.52, 0.52, 0.34, 14), { p: [x, 0.52, z], r: [Math.PI / 2, 0, 0] });
  }
  b.add('velvet', box(1.3, 0.3, 1.3, 0.1, 1), { p: [-3.6, 0.15, 3.4] });
  b.add('metal', box(0.24, 0.95, 0.24, 0.04, 1), { p: [-3.6, 0.78, 3.4] });
  b.add('metal', box(1.05, 0.16, 0.7, 0.04, 1), { p: [-3.6, 1.32, 3.4] });
  return b.build({ ink, glass: plastic(0x1b2533, 0.15, 0.5), tyre: plastic(0x14161a, 0.9), velvet: plastic(0x7c1d3a, 0.85), metal }, { cast: false });
}

/** Four Mac Pro wheels on velvet pillows. The kart they belong to is on blocks. */
function wheels() {
  return billboard('WHEELS: $699', 'CAR NOT INCLUDED', {
    bg: '#241a2e', fg: '#f6ecff', accent: '#d9a7ff',
    extra(group) {
      const b = new ModelBuilder();
      for (const x of [-3.3, -1.1, 1.1, 3.3]) {
        b.add('velvet', box(1.25, 0.32, 1.25, 0.1, 1), { p: [x, 0.16, 2.6] });
        b.add('metal', torus(0.42, 0.13, 8, 20), { p: [x, 0.78, 2.6] });
        b.add('metal', cyl(0.13, 0.13, 0.2, 10), { p: [x, 0.78, 2.6], r: [Math.PI / 2, 0, 0] });
      }
      // the tower itself, up on cinder blocks, waiting
      for (const x of [-1.3, 1.3]) b.add('stone', box(0.7, 0.55, 0.7, 0.04, 1), { p: [x, 0.28, 5.6] });
      b.add('metal', box(3.4, 2.2, 1.1, 0.12, 1), { p: [0, 1.7, 5.6] });
      group.add(b.build({ velvet: plastic(0x7c1d3a, 0.85), metal, stone: plastic(0x9aa0a3, 0.9) }, { cast: false }));
    },
  });
}

/** The AI pit bay is very proud of its output. Every tire is square. */
function aiPitCrew() {
  const w = 15, h = 4.2, y = 4.6;
  const roofDrop = 3.3;
  const b = new ModelBuilder();
  // The deck brings the bay up to track height while its feet sit on the solar roof.
  b.add('ink', box(7.7, 0.29, 4.8, 0.12, 1), { p: [0, -0.12, 1.84] });
  b.add('metal', box(7.38, 0.13, 0.15, 0.046, 1), { p: [0, -0.1, 4.24] });
  for (const x of [-2.7, 2.7]) {
    b.add('metal', box(0.43, roofDrop - 0.13, 0.43, 0.07, 1), { p: [x, -(roofDrop + 0.13) / 2, 3.42] });
    b.add('ink', box(0.89, 0.15, 0.84, 0.06, 1), { p: [x, -roofDrop + 0.05, 3.42] });
  }
  const postHeight = roofDrop + y + h / 2 - 0.4;
  for (const x of [-w / 2 + 1.2, w / 2 - 1.2]) {
    b.add('metal', box(0.42, postHeight, 0.42, 0.06, 1), { p: [x, postHeight / 2 - roofDrop, -0.35] });
    b.add('ink', box(0.82, 0.15, 0.82, 0.06, 1), { p: [x, -roofDrop + 0.05, -0.35] });
  }
  b.add('ink', box(w + 0.5, h + 0.5, 0.3, 0.08, 1), { p: [0, y, -0.22] });
  const group = new Group();
  group.add(b.build({ ink, metal }, { cast: false }));
  const tex = canvasTex(1024, Math.round(1024 * h / w), (g, cw, ch) => {
    g.fillStyle = '#10151f'; g.fillRect(0, 0, cw, ch);
    g.fillStyle = '#6ee7ff'; g.fillRect(0, 0, cw, ch * 0.07); g.fillRect(0, ch * 0.93, cw, ch * 0.07);
    fitText(g, 'AI PIT CREW', cw / 2, ch * 0.36, cw * 0.94, ch * 0.52, 700, font, { fill: '#ffffff' });
    fitText(g, 'GENERATING TIRES…', cw / 2, ch * 0.76, cw * 0.9, ch * 0.3, 360, font, { fill: '#6ee7ff' });
  }, { repeat: false });
  const sign = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: tex, toneMapped: false }));
  sign.name = 'AI PIT CREW / GENERATING TIRES…';
  sign.position.set(0, y, 0);
  group.add(sign);
  // The payoff, big and square: a rack of freshly generated square tires
  // with proper wheel hubs against the bay's bright back wall, so the dark
  // square silhouettes read from the racing line; one normal round tire for
  // contrast, and a mechanic leaning his whole weight into pushing one
  // that has stopped, flat side down, and will not roll.
  const p = new ModelBuilder();
  const tyre = plastic(0x14161a, 0.9);
  // the bay back wall: bright, framed, and kept below the sign's lettering
  // (built from the scene's existing metal so it adds no new draw calls)
  p.add('ink', box(8.9, 3.06, 0.22, 0.05, 1), { p: [0, 1.45, 0.62] });
  p.add('metal', box(8.6, 2.8, 0.24, 0.04, 1), { p: [0, 1.45, 0.66] });
  p.add('vest', box(8.6, 0.16, 0.26, 0.03, 1), { p: [0, 2.78, 0.66] });
  const squareTire = (x, y2, z, s) => {
    p.add('tyre', box(s, s, s * 0.34, 0.07, 1), { p: [x, y2, z] });
    p.add('metal', cyl(s * 0.23, s * 0.23, s * 0.4, 14), { p: [x, y2, z], r: [Math.PI / 2, 0, 0] });
    p.add('metal', box(s * 0.66, s * 0.14, 0.07, 0.03, 1), { p: [x, y2, z + s * 0.19] });
    p.add('metal', box(s * 0.14, s * 0.66, 0.07, 0.03, 1), { p: [x, y2, z + s * 0.19] });
  };
  // the rack: two posts, two rails, three square tires in a proud row
  for (const x of [-3.72, -0.18]) p.add('metal', box(0.18, 2.3, 0.18, 0.04, 1), { p: [x, 1.15, 2.5] });
  for (const ry of [0.45, 2.22]) p.add('metal', box(3.9, 0.14, 0.14, 0.03, 1), { p: [-1.95, ry, 2.5] });
  for (const x of [-3.05, -1.95, -0.85]) squareTire(x, 1.38, 2.5, 1.68);
  // last year's model: round, and quietly correct about it
  p.add('tyre', torus(0.58, 0.22, 10, 22), { p: [3.35, 0.8, 3.0], r: [0, 0.35, 0] });
  p.add('metal', cyl(0.19, 0.19, 0.3, 12), { p: [3.35, 0.8, 3.0], r: [Math.PI / 2, 0, 0.35] });
  // a spare lying flat in front: squares stack beautifully, that is the problem
  p.add('tyre', box(1.25, 0.46, 1.25, 0.06, 1), { p: [-1.6, 0.23, 3.85] });
  p.add('metal', cyl(0.28, 0.28, 0.5, 14), { p: [-1.6, 0.23, 3.85] });
  // the mechanic, mid-push, centre stage: legs braced, hi-vis on, both
  // arms into the biggest square tire, flat side down and unmoved
  const mx = 0.1, mz = 2.4;
  for (const s of [-1, 1]) p.add('denim', box(0.26, 0.92, 0.3, 0.05, 1), { p: [mx + s * 0.19, 0.46, mz], r: [s * 0.1, 0, s * 0.06] });
  p.add('vest', box(0.88, 1.0, 0.52, 0.09, 1), { p: [mx, 1.42, mz], r: [0.22, 0, 0] });
  p.add('skin', sphere(0.34), { p: [mx, 2.28, mz + 0.1] });
  p.add('ink', cyl(0.37, 0.39, 0.18, 12), { p: [mx, 2.56, mz + 0.1] });
  p.add('ink', box(0.52, 0.06, 0.34, 0.02, 1), { p: [mx, 2.5, mz + 0.48] });
  for (const s of [-1, 1]) p.add('skin', box(0.19, 0.19, 0.95, 0.05, 1), { p: [mx + s * 0.3, 1.62, mz + 0.62], r: [0.35, 0, 0] });
  squareTire(1.3, 0.95, 3.35, 1.9);
  group.add(p.build({ tyre, metal, vest: plastic(0xff8c1a, 0.7), skin: plastic(0xe8b08a, 0.6), denim: plastic(0x33549e, 0.8), ink }, { cast: false }));
  return group;
}

const billboards = { hoverRing, chandelier, pawnGold, standTruck, wheels, aiPitCrew };

export function appleParkBillboard(id) {
  const group = billboards[id]();
  group.name = id;
  return group;
}
