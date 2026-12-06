/* Small jokes in the furniture and fixtures between the major exhibits. */
import { Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cyl, plastic, sphere, tube } from './build.js';

const materials = {
  white: plastic(0xf6f4ed, 0.42), steel: plastic(0xb3bcbc, 0.34, 0.58),
  black: plastic(0x313a39, 0.62), wood: plastic(0xa78766, 0.68),
  felt: plastic(0x6f263d, 0.89), rice: plastic(0xe8dabb, 0.9),
};

function block(b, material, size, p, r, corner = 0.08) {
  b.add(material, box(...size, corner, 1), { p, r });
}

function piece(b, text, { w, h, y, z, bg, fg }) {
  const group = b.build(materials, { cast: false });
  const tex = canvasTex(512, Math.round(512 * h / w), (g, cw, ch) => {
    g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
    fitText(g, text, cw / 2, ch / 2, cw - 25, ch * 0.85, 100, 'Arial, sans-serif', { fill: fg });
  }, { repeat: false });
  const sign = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: tex, toneMapped: false }));
  sign.position.set(0, y, z);
  group.add(sign);
  return group;
}

function worktop(b, w, d, top = 'wood') {
  block(b, top, [w, 0.18, d], [0, 1.55, 0], undefined, 0.075);
  for (const x of [-w / 2 + 0.27, w / 2 - 0.27]) {
    block(b, 'steel', [0.25, 1.54, d - 0.28], [x, 0.75, 0]);
  }
}

function mouse() {
  const b = new ModelBuilder();
  worktop(b, 5.15, 2.7);
  b.add('white', sphere(1, 16, 10), { p: [-0.38, 1.78, 0.2], s: [0.74, 0.35, 1.13] });
  block(b, 'black', [1.05, 0.16, 1.72], [-0.38, 2.03, 0.19], undefined, 0.07);
  for (const x of [-0.8, 0.04]) block(b, 'steel', [0.12, 0.08, 1.25], [x, 2.12, 0.19]);
  block(b, 'white', [0.34, 0.3, 0.24], [-0.37, 2.27, 0.55]);
  block(b, 'white', [0.67, 0.54, 0.64], [1.73, 1.9, -0.22]);
  b.add('white', tube([[-0.37, 2.35, 0.56], [-0.22, 2.61, 0.57], [0.77, 2.44, 0.88], [1.43, 1.65, 0.68], [1.72, 1.85, 0.1]], 0.058, 18, 6));
  block(b, 'white', [4.3, 0.55, 0.13], [0, 1.18, 1.31]);
  return piece(b, 'MOUSE BREAK • CHARGING', { w: 4.16, h: 0.47, y: 1.18, z: 1.39, bg: '#eee8da', fg: '#303831' });
}

function stylus() {
  const b = new ModelBuilder();
  worktop(b, 5.2, 3.1);
  block(b, 'black', [2.65, 2.28, 0.56], [0, 2.92, -0.24], [-0.14, 0, 0], 0.16);
  b.add('steel', cyl(0.075, 0.075, 1.8, 8), { p: [-1.78, 2.07, 0.8], r: [0.24, 0.32, 0.73] });
  b.add('white', cyl(0.62, 0.35, 0.36, 16), { p: [1.77, 1.8, 0.59] });
  b.add('rice', sphere(0.49, 12, 8), { p: [1.77, 1.99, 0.59], s: [1, 0.44, 1] });
  for (const [x, z] of [[0.81, 0.9], [1.1, 0.8], [0.96, 0.66], [1.24, 1.22]]) block(b, 'rice', [0.12, 0.06, 0.19], [x, 1.68, z]);
  return piece(b, 'RACE → RICE', { w: 2.35, h: 1.1, y: 2.94, z: 0.08, bg: '#bdcaa1', fg: '#33442e' });
}

function shuffle() {
  const b = new ModelBuilder();
  worktop(b, 5.7, 2.64, 'white');
  block(b, 'steel', [0.52, 1.56, 0.22], [-1.6, 2.49, 0.2], [0, 0, -0.14], 0.095);
  for (const x of [1.05, 1.8]) {
    b.add('white', sphere(0.38, 12, 8), { p: [x, 3.12, 0.01], s: [0.85, 1, 0.61] });
    b.add('white', tube([[-1.55, 3.31, 0.23], [-0.99, 3.38, 0.38], [-0.43, 1.74, 0.58], [0.48, 2.14, 0.54], [x, 3.02, 0.05]], 0.05, 18, 6));
  }
  block(b, 'white', [0.25, 0.96, 0.38], [0.47, 2.31, 0.55], [0, 0, -0.34], 0.095);
  for (const y of [2.13, 2.34, 2.54]) block(b, 'steel', [0.12, 0.075, 0.1], [0.47, y, 0.76]);
  block(b, 'black', [4.8, 0.52, 0.13], [0, 1.2, 1.26]);
  return piece(b, 'BUTTONS ARE IN THE WIRE', { w: 4.7, h: 0.45, y: 1.2, z: 1.335, bg: '#252b2d', fg: '#e1e7e4' });
}

function cloth() {
  const b = new ModelBuilder();
  b.add('white', cyl(1.26, 1.54, 1.8, 22), { p: [0, 0.9, 0] });
  b.add('felt', cyl(1.48, 1.48, 0.24, 22), { p: [0, 1.91, 0] });
  block(b, 'rice', [1.62, 0.085, 1.43], [0, 2.08, 0], [0, -0.24, 0.14], 0.036);
  block(b, 'white', [1.9, 0.28, 0.2], [0, 1.95, 1.28], undefined, 0.05);
  return piece(b, '$19 • DO NOT POLISH', { w: 1.83, h: 0.24, y: 1.96, z: 1.39, bg: '#ecdfcb', fg: '#513126' });
}

const details = { mouse, stylus, shuffle, cloth };
export function appleParkDetail(id) { return details[id](); }

// The archive can move one photo at a time. The whole forklift is the patrol.
export function floppyForklift() {
  const b = new ModelBuilder();
  block(b, 'rice', [2.01, 0.79, 2.18], [0, 0.64, -0.14], undefined, 0.19);
  block(b, 'black', [1.41, 0.54, 0.85], [0, 1.03, -0.47]);
  for (const x of [-0.82, 0.82]) {
    for (const z of [-0.93, 0.72]) b.add('black', cyl(0.39, 0.39, 0.25, 14), { p: [x, 0.37, z], r: [0, 0, Math.PI / 2] });
    block(b, 'steel', [0.15, 1.55, 0.16], [x, 1.15, 0.85]);
    block(b, 'steel', [0.19, 0.14, 1.2], [x, 0.65, 1.3]);
  }
  block(b, 'black', [1.82, 1.82, 0.26], [0, 1.57, 1.29], [0, 0, -0.16], 0.12);
  block(b, 'steel', [1.08, 0.5, 0.09], [0.1, 2.13, 1.45], [0, 0, -0.16], 0.06);
  block(b, 'white', [1.1, 0.43, 0.094], [-0.06, 1.23, 1.44], [0, 0, -0.16], 0.05);
  return piece(b, '128 K', { w: 1.0, h: 0.32, y: 1.24, z: 1.494, bg: '#f8eedb', fg: '#29352d' });
}

export function velvetCaster() {
  const b = new ModelBuilder();
  block(b, 'felt', [2.02, 0.55, 2.01], [0, 0.25, 0], undefined, 0.23);
  block(b, 'rice', [1.54, 0.1, 1.52], [0, 0.55, 0], undefined, 0.052);
  b.add('black', cyl(0.57, 0.57, 0.49, 22), { p: [0, 1.08, 0.02], r: [0, 0, Math.PI / 2] });
  for (const x of [-0.3, 0.3]) {
    b.add('steel', cyl(0.3, 0.3, 0.07, 18), { p: [x, 1.08, 0.02], r: [0, 0, Math.PI / 2] });
  }
  block(b, 'steel', [0.86, 0.13, 0.76], [0, 1.78, 0], undefined, 0.06);
  block(b, 'steel', [0.13, 0.63, 0.36], [-0.35, 1.43, 0], undefined, 0.055);
  block(b, 'steel', [0.13, 0.63, 0.36], [0.35, 1.43, 0], undefined, 0.055);
  return piece(b, '1 OF 4', { w: 1.58, h: 0.28, y: 0.28, z: 1.007, bg: '#662740', fg: '#f8eac8' });
}
