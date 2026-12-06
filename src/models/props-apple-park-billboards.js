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

/** Newton's handwriting team regrets the error. The pigs are excellent. */
function pigCrew() {
  const w = 15, h = 4.2, y = 4.6;
  const roofDrop = 3.3;
  const b = new ModelBuilder();
  // The deck brings the crew up to track height while its feet sit on the solar roof.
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
  // One oversized green handwriting board: the printed word, struck through
  // in red, and the correction scrawled over it at a tilt, marker-yellow.
  const tex = canvasTex(1024, Math.round(1024 * h / w), (g, cw, ch) => {
    g.fillStyle = '#17563a'; g.fillRect(0, 0, cw, ch);
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, 0, cw, ch * 0.05); g.fillRect(0, ch * 0.95, cw, ch * 0.05);
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(232,245,233,0.92)';
    g.font = '900 84px "Arial Black", Arial, sans-serif';
    g.fillText('PIT CREW', 56, ch * 0.26);
    // the strike: two red marker strokes through the printed word
    g.strokeStyle = '#ff5252'; g.lineCap = 'round';
    g.lineWidth = 15; g.beginPath(); g.moveTo(44, ch * 0.27); g.lineTo(560, ch * 0.235); g.stroke();
    g.lineWidth = 9; g.beginPath(); g.moveTo(48, ch * 0.225); g.lineTo(548, ch * 0.275); g.stroke();
    // the correction, hastily tilted, in marker yellow
    g.save();
    g.translate(cw / 2, ch * 0.68); g.rotate(-0.035);
    g.textAlign = 'center';
    g.fillStyle = '#ffe14d';
    g.font = '900 138px "Arial Black", Arial, sans-serif';
    g.fillText('PIG CREW', 0, 0);
    g.restore();
    g.textAlign = 'right';
    g.fillStyle = 'rgba(232,245,233,0.75)';
    g.font = '700 34px Arial, sans-serif';
    g.fillText('fixed it. — N.', cw - 36, ch * 0.93);
  }, { repeat: false });
  const sign = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: tex, toneMapped: false }));
  sign.name = 'PIG CREW';
  sign.position.set(0, y, 0);
  group.add(sign);
  // the crew, with faces a driver can actually read: big round heads,
  // snouts and eyes facing the road; the middle pig stands on the toolbox,
  // marker still in hoof, looking pleased with the correction
  const p = new ModelBuilder();
  for (const [x, lift] of [[-2.7, 0], [0, 0.55], [2.7, 0]]) {
    p.add('pink', cyl(0.62, 0.74, 1.05, 14), { p: [x, lift + 0.55, 2.6] });
    p.add('denim', box(0.98, 0.52, 0.62, 0.08, 1), { p: [x, lift + 0.42, 2.66] });
    p.add('pink', sphere(0.56), { p: [x, lift + 1.52, 2.6] });
    for (const s of [-1, 1]) p.add('pink', cone(0.17, 0.3, 10), { p: [x + s * 0.4, lift + 1.98, 2.6], r: [0, 0, -s * 0.25] });
    p.add('snout', cyl(0.21, 0.21, 0.12, 14), { p: [x, lift + 1.44, 3.14], r: [Math.PI / 2, 0, 0] });
    for (const s of [-1, 1]) {
      p.add('dark', sphere(0.045), { p: [x + s * 0.075, lift + 1.44, 3.21] });
      p.add('dark', sphere(0.075), { p: [x + s * 0.21, lift + 1.68, 3.08] });
    }
  }
  p.add('ink', box(1.3, 0.55, 0.7, 0.06, 1), { p: [0, 0.28, 2.6] }); // the toolbox step
  p.add('pink', cyl(0.07, 0.07, 0.85, 8), { p: [0.62, 2.35, 2.75], r: [0.5, 0, -0.7] }); // raised arm
  p.add('paper', box(0.1, 0.34, 0.1, 0.03, 1), { p: [0.86, 2.62, 2.95], r: [0.5, 0, -0.7] }); // the marker
  group.add(p.build({ pink: plastic(0xf2a7b8, 0.65), snout: plastic(0xe88ca0, 0.6), dark: plastic(0x241a20, 0.5), denim: plastic(0x33549e, 0.8), ink, paper }, { cast: false }));
  return group;
}

const billboards = { hoverRing, chandelier, pawnGold, standTruck, wheels, pigCrew };

export function appleParkBillboard(id) {
  const group = billboards[id]();
  group.name = id;
  return group;
}
