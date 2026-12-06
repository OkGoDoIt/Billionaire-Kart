/* The gallery runs between the two displays of a giant foldable. */
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cyl, glow, plastic } from './build.js';

const shell = plastic(0x263447, 0.27, 0.62);
const edge = plastic(0xb9c9cd, 0.37, 0.56);
const gold = plastic(0xdfb180, 0.37, 0.45);
const stone = plastic(0xe9d8c1, 0.78);
const lime = glow(0x8ef0c8, 0.78);
const lavender = glow(0xd18bfa, 0.65);
const FONT = 'Arial Black, Arial, sans-serif';

function screen(side) {
  return canvasTex(1024, 512, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, side > 0 ? '#163f55' : '#301d4d');
    bg.addColorStop(1, side > 0 ? '#26716e' : '#704398');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = '#eeeeea'; g.fillRect(36, 34, 62, 8);
    for (let i = 0; i < 3; i++) g.fillRect(w - 110 + i * 22, 40 - i * 5, 13, 8 + i * 5);
    if (side > 0) {
      for (const [x, color] of [[176, '#a5e5d0'], [515, '#d0efac']]) {
        g.fillStyle = color; g.beginPath(); g.roundRect(x, 178, 332, 189, 17); g.fill();
        g.fillStyle = '#1e5c5d'; g.fillRect(x + 22, 202, 218, 21);
        g.fillRect(x + 22, 258, 279, 13); g.fillRect(x + 22, 291, 246, 13);
      }
      fitText(g, 'SPLIT VIEW', w / 2, 104, 920, 91, 88, FONT);
      fitText(g, 'TWO APPS. TWO ITEM BOXES.', w / 2, 430, 928, 59, 55, FONT, { fill: '#d3f6b6' });
    } else {
      g.fillStyle = '#1c183b'; g.beginPath(); g.roundRect(87, 100, 166, 345, 18); g.fill();
      g.fillStyle = '#f1cb83'; g.beginPath(); g.roundRect(102, 120, 136, 303, 13); g.fill();
      g.fillStyle = '#4f3858';
      for (let y = 160; y < 368; y += 30) g.fillRect(119, y, 92, 12);
      g.strokeStyle = '#fbb1c8'; g.lineWidth = 9; g.lineCap = 'round';
      g.beginPath(); g.arc(761, 148, 29, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(734, 181); g.lineTo(790, 118); g.stroke();
      fitText(g, '$1,999', 582, 227, 568, 128, 120, FONT);
      fitText(g, 'PORTRAIT APP ONLY', 616, 333, 630, 76, 66, FONT, { fill: '#f3cae7' });
      fitText(g, 'FOLD TO APPLY', 610, 433, 620, 76, 60, FONT, { fill: '#efebfc' });
    }
  }, { repeat: false });
}

function wing(side) {
  const b = new ModelBuilder();
  const w = 11.2, h = 5.07, x = side * (w / 2 + 0.33);
  b.add('case', box(w, h, 0.48, 0.22, 2), { p: [x, h / 2, 0] });
  b.add('rim', box(w - 0.07, h - 0.045, 0.42, 0.2, 2), { p: [x, h / 2, 0.11] });
  const group = b.build({ case: shell, rim: edge }, { cast: false });
  const face = new Mesh(new PlaneGeometry(w - 0.47, h - 0.38),
    new MeshBasicMaterial({ map: screen(side), toneMapped: false }));
  face.position.set(x, h / 2, -0.252);
  face.rotation.y = Math.PI;
  group.add(face);
  return group;
}

export function keynoteFoldable() {
  const group = new Group();
  const b = new ModelBuilder();
  b.add('stone', box(2.71, 0.46, 9.8, 0.22, 2), { p: [0, 0.19, -0.68] });
  b.add('gold', box(2.76, 0.16, 4.68, 0.08, 1), { p: [0, 0.39, -2.97] });
  b.add('case', box(1.85, 3.91, 3.4, 0.34, 2), { p: [0, 2, -0.02] });
  b.add('left', box(0.22, 2.67, 0.24, 0.08, 1), { p: [0.66, 2.01, -1.79] });
  b.add('right', box(0.22, 2.67, 0.24, 0.08, 1), { p: [-0.66, 2.01, -1.79] });
  b.add('gold', cyl(0.36, 0.36, 5.18, 24), { p: [0, 6.24, -0.05] });
  for (const y of [3.93, 6.23, 8.56]) b.add('case', cyl(0.4, 0.4, 0.2, 22), { p: [0, y, -0.045] });
  const hub = b.build({ stone, gold, case: shell, left: lime, right: lavender }, { cast: false });
  const [left, right] = [wing(1), wing(-1)];
  left.position.y = right.position.y = 3.7;
  group.add(hub, left, right);
  group.userData.animate = time => {
    const fold = 0.24 + 0.11 * Math.cos(time * 1.05);
    left.rotation.y = fold;
    right.rotation.y = -fold;
  };
  group.userData.animate(0);
  return group;
}
