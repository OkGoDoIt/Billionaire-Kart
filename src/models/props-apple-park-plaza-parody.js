/* Extra Apple Park ground-floor exhibits. Each scene faces the course along +Z. */
import * as THREE from 'three';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cone, cyl, glow, loft, plastic, sphere, torus, tube } from './build.js';

const mat = {
  shell: plastic(0xf5f2e4), putty: plastic(0xb9ab91), steel: plastic(0x7b8798, 0.35, 0.64),
  navy: plastic(0x172138), ink: plastic(0x21192c), cream: plastic(0xffe7ad), skin: plastic(0xe7a574),
  green: plastic(0x89d749), aqua: plastic(0x2ecce4), blue: plastic(0x435cef), purple: plastic(0x9a57ca),
  pink: plastic(0xf75b7e), rose: plastic(0x9a134e), orange: plastic(0xf49137), brick: plastic(0xde3a50),
  redLight: glow(0xff475a, 1.5), gold: glow(0xffbd50, 1.3), mint: glow(0x80ecd4, 1.05),
};
const faceFont = '"Arial Black", Arial, sans-serif';
const flat = [Math.PI / 2, 0, 0];

export const snowLeopardUpgrade = { at: 20.71, lat: 4.5, w: 6.2, len: 11.5 };
export const snowLeopardFreeItems = { at: 20.64, lats: [-7.25, -4.15, -1.05] };
const UPGRADE_GATE = 20.49;
const GLACIER = '#83e8ff', MINT = '#c0ee9f';
const bake = builder => builder.build(mat, { cast: false });

function block(b, material, size, p, r, corner = 0.09) {
  b.add(material, box(...size, corner, 1), { p, r });
}

function ball(b, material, p, s) {
  b.add(material, sphere(1, 16, 10), { p, s });
}

function cable(b, material, points, radius = 0.085) {
  b.add(material, tube(points, radius, 15, 6));
}

function sign(title, detail, { w, h, x = 0, y, z, bg = '#12172c', fg = '#fff7ed', accent = '#ffbe55' }) {
  const tex = canvasTex(768, Math.round(768 * h / w), (g, cw, ch) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, cw, ch);
    const titleY = detail ? ch * 0.33 : ch * 0.5;
    fitText(g, title, cw / 2, titleY, cw * 0.94, ch * (detail ? 0.58 : 0.88), 250, faceFont, { fill: fg });
    if (detail) fitText(g, detail, cw / 2, ch * 0.76, cw * 0.94, ch * 0.35, 125, faceFont, { fill: accent });
  }, { repeat: false });
  const label = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  label.name = title;
  label.position.set(x, y, z);
  return label;
}

function backdrop(b, material, w, h, x, y, z) {
  block(b, material, [w + 0.14, h + 0.12, 0.2], [x, y, z - 0.11], undefined, 0.07);
}

function chevron(g, x, y, w, h, down = false) {
  const spread = down ? -1 : 1;
  g.beginPath();
  g.moveTo(x - w / 2, y + h * spread / 3);
  g.lineTo(x, y - h * spread * 2 / 3);
  g.lineTo(x + w / 2, y + h * spread / 3);
  g.lineTo(x + w / 2, y + h * spread * 2 / 3);
  g.lineTo(x, y - h * spread / 3);
  g.lineTo(x - w / 2, y + h * spread * 2 / 3);
  g.closePath();
  g.fill();
}

function platform(b, material, w, d, height = 0.38) {
  block(b, material, [w, height, d], [0, height / 2, 0], undefined, 0.11);
}

function fan(b, material, x, y, z, scale, cheer = true) {
  block(b, 'navy', [0.77 * scale, 0.63 * scale, 0.44 * scale], [x, y + 0.44 * scale, z], undefined, 0.15);
  block(b, material, [0.89 * scale, 0.91 * scale, 0.50 * scale], [x, y + 1.05 * scale, z], undefined, 0.16);
  ball(b, 'skin', [x, y + 1.79 * scale, z], [0.42 * scale, 0.45 * scale, 0.38 * scale]);
  ball(b, 'ink', [x, y + 2.00 * scale, z - 0.075], [0.43 * scale, 0.27 * scale, 0.37 * scale]);
  for (const side of [-1, 1]) {
    const shoulder = x + side * 0.57 * scale;
    const pose = cheer ? 0.75 : -0.52;
    block(b, material, [0.23 * scale, 0.78 * scale, 0.27 * scale], [shoulder, y + (cheer ? 1.48 : 0.96) * scale, z + 0.11], [0, 0, -side * pose]);
    ball(b, 'skin', [shoulder + side * 0.24 * scale, y + (cheer ? 1.8 : 0.64) * scale, z + 0.11], [0.13 * scale, 0.15 * scale, 0.13 * scale]);
  }
}

function launchTent(b, x, z, shade) {
  block(b, 'shell', [2.66, 0.64, 3.28], [x, 0.59, z], undefined, 0.19);
  // Three-sided tent with the sidewalls and flaps kept separate at the opening.
  const tent = loft([
    { z: z - 1.62, x, w: 1.32, h: 0.79, y: 1.42, n: 1.1 },
    { z: z + 1.6, x, w: 1.32, h: 0.79, y: 1.42, n: 1.1 },
  ], 12, 1);
  b.add(shade, tent);
  block(b, 'navy', [1.33, 0.89, 0.12], [x, 0.83, z + 1.62], undefined, 0.13);
  block(b, 'ink', [0.15, 1.21, 3.16], [x - 1.31, 0.75, z], undefined, 0.045);
  block(b, 'shell', [0.65, 1.11, 0.35], [x + 0.89, 0.81, z + 1.48], [0, 0, -0.17], 0.15);
  block(b, 'navy', [0.52, 0.77, 0.075], [x + 0.89, 0.83, z + 1.672], [0, 0, -0.17]);
}

/** White packaging tents, overnight campers, and a first-in-line ticket that buys another wait. */
function camp() {
  const b = new ModelBuilder();
  platform(b, 'putty', 16.5, 7.0);
  for (const [x, z, tint] of [[-6.2, -0.6, 'aqua'], [-2.96, -1.32, 'shell'], [3.18, -1.48, 'purple'], [6.36, -0.82, 'orange']]) {
    launchTent(b, x, z, tint);
  }
  fan(b, 'pink', -4.73, 0.38, 0.8, 1.34);
  fan(b, 'green', 3.86, 0.38, 0.7, 1.2, false);
  fan(b, 'aqua', 5.43, 0.37, 1.2, 1.39);
  fan(b, 'purple', -6.39, 0.38, 1.06, 0.94, false);
  for (const x of [-7.55, -3.8, 3.2, 7.54]) {
    b.add('steel', cyl(0.24, 0.31, 0.14, 12), { p: [x, 0.46, 3.05] });
    b.add('steel', cyl(0.06, 0.08, 1.11, 8), { p: [x, 1.04, 3.05] });
    ball(b, 'gold', [x, 1.61, 3.05], [0.14, 0.14, 0.14]);
  }
  for (const x of [-5.68, 5.37]) {
    cable(b, 'rose', [[x - 1.84, 1.53, 3.05], [x, 1.13, 3.16], [x + 1.84, 1.53, 3.05]], 0.077);
  }
  block(b, 'ink', [4.4, 0.93, 2.55], [-0.35, 0.844, -0.28], undefined, 0.16);
  block(b, 'orange', [5.5, 4.53, 0.45], [-0.35, 3.05, -0.53], undefined, 0.35);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      b.add('ink', cyl(0.12, 0.12, 0.47, 10), { p: [-0.35 + side * 2.68, 1.42 + i * 0.5, -0.52], r: flat });
    }
  }
  backdrop(b, 'ink', 9.78, 0.86, 0, 0.80, 3.51);
  const group = bake(b);
  group.add(
    sign('TICKET #0001', 'LINE FOR NEXT YEAR', { w: 5.11, h: 2.03, x: -0.35, y: 3.17, z: -0.29, bg: '#ff993f', fg: '#2c1840', accent: '#2c1840' }),
    sign('72 HOURS EARLY • ALREADY BACKORDERED', '', { w: 9.78, h: 0.86, y: 0.80, z: 3.51, bg: '#23152e', fg: '#fff4db' }),
  );
  return group;
}

function record() {
  const b = new ModelBuilder();
  b.add('purple', cyl(1.38, 1.38, 0.15, 32), { r: flat });
  for (const radius of [0.97, 1.10, 1.23]) b.add('pink', torus(radius, 0.027, 5, 30), { p: [0, 0, 0.09] });
  b.add('cream', cyl(0.62, 0.62, 0.18, 18), { r: flat });
  const group = bake(b);
  group.add(sign('U2', '', { w: 0.87, h: 0.65, y: 0, z: 0.099, bg: '#ffe5ac', fg: '#4d183e' }));
  return group;
}

/** A three-person band spills out of a music library while delete issues another record. */
function u2() {
  const b = new ModelBuilder();
  platform(b, 'navy', 13.3, 5.56, 0.55);
  block(b, 'purple', [12.67, 4.37, 0.34], [0, 2.83, -1.74], undefined, 0.34);
  block(b, 'pink', [12.2, 0.13, 0.22], [0, 5.72, -1.56], undefined, 0.045);
  for (const x of [-5.48, 5.48]) {
    block(b, 'ink', [1.55, 3.57, 1.21], [x, 2.33, -0.77], undefined, 0.19);
    for (const [y, radius] of [[1.40, 0.62], [2.69, 0.63], [3.71, 0.33]]) {
      b.add('steel', cyl(radius, radius, 0.14, 16), { p: [x, y, -0.14], r: flat });
      b.add('navy', cyl(radius * 0.72, radius * 0.72, 0.16, 16), { p: [x, y, -0.052], r: flat });
    }
  }
  for (const [x, tone, tilt] of [[-3.57, 'blue', -0.36], [-0.55, 'rose', 0.0], [2.25, 'ink', 0.36]]) {
    fan(b, tone, x, 0.61, 0.08, 1.45, false);
    block(b, 'ink', [0.61, 0.19, 0.16], [x, 3.37, 0.58], undefined, 0.055);
    if (tilt) {
      ball(b, 'orange', [x - 0.18, 1.66, 0.50], [0.55, 0.66, 0.18]);
      block(b, 'cream', [0.17, 1.13, 0.18], [x + tilt, 2.23, 0.58], [0, 0, tilt]);
    } else {
      b.add('steel', cyl(0.065, 0.08, 1.56, 10), { p: [x, 2.03, 0.83] });
      ball(b, 'navy', [x, 2.90, 0.81], [0.18, 0.24, 0.15]);
    }
  }
  block(b, 'rose', [2.94, 1.95, 2.3], [4.25, 1.50, 1.31], undefined, 0.22);
  backdrop(b, 'ink', 7.92, 0.83, -0.61, 1.12, 2.83);
  backdrop(b, 'ink', 11.32, 1.63, 0, 4.86, -1.52);
  const group = bake(b);
  const button = sign('×', '', { w: 0.93, h: 0.84, x: 4.26, y: 1.82, z: 2.495, bg: '#ee3c5a', fg: '#fff2db' });
  group.add(
    sign('FREE U2', '', { w: 11.32, h: 1.63, y: 4.86, z: -1.52, bg: '#341450' }),
    sign('DELETE ONE. GET TWO.', '', { w: 7.92, h: 0.83, x: -0.61, y: 1.12, z: 2.83, bg: '#18162f' }),
    sign('PING BACKSTAGE', '0 FRIENDS ONLINE', { w: 2.64, h: 0.64, x: -5.22, y: 0.86, z: 2.81, bg: '#372541', accent: '#bda1f2' }),
    button,
  );
  const copies = [record(), record()];
  group.add(...copies);
  group.userData.animate = time => {
    const phase = (time % 3.2) / 3.2;
    button.scale.setScalar(phase > 0.85 ? 0.84 : 1);
    copies.forEach((copy, i) => {
      const cycle = (phase + 0.19 * i) % 1;
      copy.position.set(4.25 + (i === 0 ? -0.39 : 0.59) * Math.sin(cycle * Math.PI), 2.17 + 0.61 * Math.sin(cycle * Math.PI), 0.68 - i * 0.38);
      copy.rotation.z = time * (i === 0 ? 1.4 : -1.9);
    });
  };
  group.userData.animate(0.65);
  return group;
}

function crt(b, x, y, z, width, color) {
  block(b, color, [width, width * 0.88, width * 0.91], [x, y, z], undefined, width * 0.26);
  block(b, 'shell', [width * 0.92, width * 0.76, width * 0.15], [x, y, z + width * 0.45], undefined, width * 0.14);
  block(b, 'navy', [width * 0.71, width * 0.55, width * 0.13], [x, y + width * 0.04, z + width * 0.54], undefined, width * 0.11);
  block(b, 'steel', [width * 0.34, width * 0.026, width * 0.034], [x - width * 0.06, y - width * 0.294, z + width * 0.533], undefined, 0.02);
  ball(b, 'mint', [x + width * 0.29, y - width * 0.284, z + width * 0.555], [0.048, 0.048, 0.046]);
}

/** Ice-cream counter with the original fruit-colored machines instead of scoops. */
function flavors() {
  const b = new ModelBuilder();
  platform(b, 'cream', 14.4, 5.4);
  block(b, 'pink', [14.18, 0.33, 3.42], [0, 1.18, 0.34], undefined, 0.12);
  block(b, 'shell', [13.56, 0.91, 2.88], [0, 0.77, 0.11], undefined, 0.18);
  const menu = [
    [-5.4, 'pink', 'STRAWBERRY', '#d6456b'],
    [-2.7, 'blue', 'BLUEBERRY', '#4052bb'],
    [0, 'purple', 'GRAPE', '#8146bb'],
    [2.7, 'green', 'LIME', '#5f842f'],
    [5.4, 'orange', 'TANGERINE', '#a95015'],
  ];
  for (const [index, [x, tint]] of menu.entries()) {
    const y = 3.24 + (index === 2 ? 0.32 : 0);
    b.add('orange', cyl(1.03, 0.23, 1.58, 14), { p: [x, 1.79, 0.03] });
    for (const h of [1.5, 1.73, 1.96, 2.19]) {
      const radius = 0.38 + (h - 1.5) * 0.45;
      b.add('putty', torus(radius, 0.045, 5, 14), { p: [x, h, 0.03], r: flat });
    }
    crt(b, x, y, -0.16, 2.41, tint);
    for (const eye of [-0.29, 0.29]) block(b, 'mint', [0.12, 0.25, 0.055], [x + eye, y + 0.17, 1.34], undefined, 0.01);
    cable(b, 'mint', [[x - 0.26, y - 0.05, 1.34], [x - 0.14, y - 0.16, 1.34], [x + 0.14, y - 0.16, 1.34], [x + 0.26, y - 0.05, 1.34]], 0.047);
    ball(b, tint, [x, 1.54, 1.62], [0.42, 0.22, 0.43]);
    cable(b, 'shell', [[x, 1.52, 1.24], [x + 0.32, 1.56, 1.06], [x + 0.49, 1.36, 0.91]], 0.045);
  }
  backdrop(b, 'pink', 10.82, 1.35, 0, 5.12, -1.52);
  for (const x of [-5.11, 5.11]) block(b, 'steel', [0.15, 4.80, 0.17], [x, 2.64, -1.79]);
  const group = bake(b);
  group.add(sign('iMAC ICE CREAM', 'FIVE FLAVORS • NO FLOPPY', { w: 10.82, h: 1.35, y: 5.12, z: -1.52, bg: '#472545', accent: '#ffba83' }));
  for (const [x, tint, caption, color] of menu) {
    group.add(sign(caption, '', { w: 2.41, h: 0.43, x, y: 0.88, z: 1.57, bg: color }));
  }
  return group;
}

/** The enormous wireless charger is finally plugged in. Its rig immediately gives up. */
function airpower() {
  const b = new ModelBuilder();
  platform(b, 'steel', 13.15, 5.62, 0.52);
  block(b, 'shell', [11.55, 3.88, 0.67], [0, 2.89, -1.29], [-0.28, 0, 0], 0.94);
  block(b, 'putty', [11.24, 3.6, 0.15], [0, 2.93, -0.96], [-0.28, 0, 0], 0.72);
  for (const x of [-3.7, -0.12, 3.5]) {
    for (const radius of [0.58, 0.85]) b.add('orange', torus(radius, 0.04, 5, 18), { p: [x, 2.85, -0.78], r: [-0.28, 0, 0] });
  }
  block(b, 'navy', [1.76, 2.7, 0.41], [-3.52, 3.20, -0.55], [-0.28, 0, 0], 0.30);
  block(b, 'aqua', [1.52, 2.36, 0.1], [-3.52, 3.20, -0.30], [-0.28, 0, 0], 0.31);
  block(b, 'shell', [1.48, 1.02, 0.64], [-0.18, 2.44, -0.49], [-0.28, 0, 0], 0.28);
  block(b, 'navy', [1.52, 0.07, 0.10], [-0.18, 2.66, -0.10], [-0.28, 0, 0], 0.03);
  block(b, 'navy', [0.72, 2.48, 0.39], [3.46, 3.1, -0.61], [-0.28, 0, 0], 0.28);
  block(b, 'mint', [1.56, 1.35, 0.42], [3.46, 3.29, -0.31], [-0.28, 0, 0], 0.35);
  block(b, 'rose', [2.43, 1.57, 1.34], [4.49, 1.26, 1.32], undefined, 0.25);
  cable(b, 'cream', [[-5.5, 1.39, -1.24], [-5.94, 0.83, -0.35], [-5.3, 0.65, 1.8], [-3.9, 1.24, 2.07], [-3.16, 1.37, 1.76]], 0.20);
  block(b, 'cream', [1.62, 0.74, 0.76], [-2.59, 1.36, 1.64], undefined, 0.19);
  for (const z of [1.46, 1.82]) block(b, 'steel', [0.62, 0.09, 0.12], [-1.66, 1.38, z]);
  backdrop(b, 'navy', 10.37, 1.25, 0, 1.17, 2.86);
  const group = bake(b);
  const sparks = new ModelBuilder();
  for (const [x, y, angle] of [[-0.8, 3.28, 0.5], [-0.31, 3.17, -0.3], [0.47, 3.38, -0.4], [0.92, 3.04, -0.8]]) {
    block(sparks, 'gold', [0.1, 0.83, 0.1], [x, y, 0.43], [0, 0, angle], 0.035);
  }
  const arcing = bake(sparks);
  const phoneLevel = sign('0%', '', { w: 1.28, h: 0.75, x: -3.52, y: 3.21, z: -0.214, bg: '#2692bf', fg: '#f4fffb' });
  phoneLevel.rotation.x = -0.28;
  const watchLevel = sign('0%', '', { w: 1.22, h: 0.65, x: 3.46, y: 3.29, z: -0.065, bg: '#84ede0', fg: '#162b36' });
  watchLevel.rotation.x = -0.28;
  group.add(
    arcing,
    sign('AIRPOWER', 'SHIPS NEVER', { w: 10.37, h: 1.25, y: 1.17, z: 2.86, bg: '#712032', accent: '#ffce78' }),
    sign('UNPLUG', '', { w: 1.84, h: 0.58, x: 4.49, y: 1.39, z: 2.005, bg: '#951f43' }),
    phoneLevel, watchLevel,
  );
  group.userData.animate = time => {
    arcing.visible = Math.sin(time * 16.5) + Math.cos(time * 7.4) > -0.2;
  };
  return group;
}

/** The 1984 hammer smashes a giant CRT and uncovers an identical screen with a paywall. */
function bigBrother() {
  const b = new ModelBuilder();
  platform(b, 'ink', 12.56, 5.94);
  block(b, 'putty', [10.6, 4.94, 2.67], [0.63, 2.87, -0.61], undefined, 0.49);
  block(b, 'navy', [9.74, 3.84, 0.42], [0.65, 3.0, 0.89], undefined, 0.37);
  block(b, 'cream', [8.87, 0.56, 0.31], [0.65, 0.93, 1.14], undefined, 0.16);
  for (const x of [-3.17, -2.84, -2.51, 3.86, 4.19, 4.52]) ball(b, 'ink', [x, 0.91, 1.33], [0.07, 0.07, 0.05]);
  for (const x of [-5.61, 5.63]) {
    block(b, 'brick', [0.80, 0.83, 0.71], [x, 0.78, 1.23]);
    b.add('steel', cyl(0.09, 0.13, 2.84, 10), { p: [x, 2.57, 1.27] });
    ball(b, 'redLight', [x, 4.03, 1.27], [0.22, 0.22, 0.24]);
  }
  // The gray studio audience sits underneath the screen.
  for (const [x, shade] of [[-5.2, 'steel'], [-4.1, 'putty'], [-2.98, 'steel'], [-1.8, 'putty'], [-0.65, 'steel'], [0.5, 'putty'], [1.6, 'steel']]) {
    block(b, shade, [0.68, 0.60, 0.57], [x, 0.76, 2.0], undefined, 0.12);
    ball(b, shade, [x, 1.19, 2.02], [0.32, 0.34, 0.28]);
  }
  backdrop(b, 'ink', 9.38, 0.73, 0.65, 5.56, 1.03);
  const group = bake(b);
  group.add(sign('THINK DIFFERENT • TERMS APPLY', '', { w: 9.38, h: 0.73, x: 0.65, y: 5.56, z: 1.03, bg: '#311e39' }));
  const display = { w: 9.2, h: 3.4, x: 0.65, y: 3, z: 1.125 };
  const screen = sign('BIG BROTHER+', 'RESUBSCRIBE TO REBEL', { ...display, bg: '#372750', fg: '#fff2ed', accent: '#ffb8ce' });
  const older = sign('BIG BROTHER', 'SMASH SCREEN TO CONTINUE', { ...display, bg: '#263b49', fg: '#d6d9d4', accent: '#a5d5db' });
  const hammerBuilder = new ModelBuilder();
  block(hammerBuilder, 'orange', [0.37, 2.59, 0.34], [0, -0.78, 0], undefined, 0.12);
  block(hammerBuilder, 'steel', [2.32, 0.79, 0.76], [0, 0.55, 0], undefined, 0.17);
  for (const x of [-1.13, 1.13]) block(hammerBuilder, 'navy', [0.31, 1.03, 0.94], [x, 0.55, 0], undefined, 0.2);
  const hammer = bake(hammerBuilder);
  const cracks = new ModelBuilder();
  for (const points of [
    [[-1.36, 3.09, 1.2], [-1.03, 3.81, 1.2], [-1.28, 4.28, 1.2]],
    [[-1.36, 3.09, 1.2], [-2.34, 3.43, 1.2], [-3.05, 3.24, 1.2]],
    [[-1.36, 3.09, 1.2], [-0.55, 3.23, 1.2], [0.16, 3.51, 1.2]],
    [[-1.36, 3.09, 1.2], [-1.77, 2.43, 1.2], [-1.6, 1.62, 1.2]],
    [[-1.36, 3.09, 1.2], [-0.76, 2.34, 1.2], [-0.72, 1.42, 1.2]],
  ]) cable(cracks, 'mint', points, 0.052);
  const glass = bake(cracks);
  group.add(screen, older, hammer, glass);
  group.userData.animate = time => {
    const phase = (time % 4.8) / 4.8;
    const swing = Math.min(1, phase / 0.38);
    const swingEase = swing * swing * (3 - 2 * swing);
    hammer.position.set(-5.23 + 4.13 * swingEase, 3.03 + Math.sin(swing * Math.PI) * 0.64, 2.16);
    hammer.rotation.z = 0.65 + 4.6 * swingEase;
    hammer.visible = phase < 0.49;
    older.visible = phase < 0.38;
    screen.visible = phase >= 0.38;
    glass.visible = phase >= 0.38 && phase < 0.66;
  };
  group.userData.animate(3.3);
  return group;
}

/** A classic pocket iPod loses its headphones to an accessory claw machine. */
function ipod() {
  const b = new ModelBuilder();
  platform(b, 'purple', 13.25, 5.1, 0.46);
  block(b, 'shell', [4.13, 5.10, 0.92], [-2.73, 3.03, -0.63], [0, 0, 0.13], 0.42);
  block(b, 'navy', [3.35, 1.65, 0.19], [-2.84, 3.84, -0.11], [0, 0, 0.13], 0.19);
  b.add('steel', cyl(1.12, 1.12, 0.16, 32), { p: [-2.63, 2.16, -0.07], r: flat });
  b.add('shell', cyl(0.47, 0.47, 0.19, 24), { p: [-2.63, 2.16, -0.02], r: flat });
  b.add('ink', cyl(0.13, 0.13, 0.21, 12), { p: [-3.94, 5.52, -0.63] });
  cable(b, 'cream', [[-3.99, 5.57, -0.61], [-3.05, 5.76, -0.38], [-1.18, 4.6, 0.21], [0.88, 2.82, 0.39], [2.50, 2.70, 0.65]], 0.11);
  block(b, 'orange', [5.52, 0.62, 3.94], [2.78, 0.76, -0.12], undefined, 0.23);
  for (const x of [0.24, 5.34]) {
    block(b, 'purple', [0.26, 3.94, 0.3], [x, 2.88, -1.60]);
    block(b, 'purple', [0.26, 3.94, 0.3], [x, 2.88, 1.59]);
  }
  block(b, 'purple', [5.41, 0.39, 3.55], [2.78, 4.72, 0], undefined, 0.17);
  block(b, 'pink', [5.42, 0.19, 0.16], [2.78, 4.53, 1.76], undefined, 0.06);
  for (const [x, z, a] of [[1.16, -0.53, 0.14], [0.88, 0.67, 0.26], [2.12, 0.99, -0.42], [4.14, 0.62, 0.72], [4.5, -0.43, -0.41]]) {
    block(b, 'shell', [0.45, 0.29, 0.40], [x, 1.15, z], [0, a, 0]);
    cable(b, 'cream', [[x, 1.16, z], [x + 0.41, 1.09, z + 0.38], [x + 0.71, 1.14, z + 0.61]], 0.069);
    block(b, 'steel', [0.34, 0.26, 0.33], [x + 0.75, 1.12, z + 0.65], [0, -0.72, 0]);
  }
  backdrop(b, 'ink', 7.2, 0.79, 2.4, 0.92, 2.02);
  const group = bake(b);
  const screen = sign('1,000 SONGS', 'IN YOUR POCKET', { w: 3.1, h: 1.41, x: -2.84, y: 3.84, z: -0.005, bg: '#aac974', fg: '#222e33', accent: '#222e33' });
  screen.rotation.z = 0.13;
  group.add(
    screen,
    sign('JACK REMOVAL', 'WIN A $9 DONGLE', { w: 7.2, h: 0.79, x: 2.4, y: 0.92, z: 2.02, bg: '#651842', accent: '#ffc244' }),
  );
  const clawBuilder = new ModelBuilder();
  block(clawBuilder, 'steel', [0.78, 0.46, 0.76], [0, 0, 0], undefined, 0.17);
  for (const x of [-0.45, 0.45]) {
    cable(clawBuilder, 'steel', [[x * 0.46, -0.05, 0.04], [x, -0.44, 0.10], [x * 0.64, -0.78, 0.16]], 0.089);
  }
  block(clawBuilder, 'shell', [0.62, 0.22, 0.51], [0.07, -0.70, 0.20], [0, 0, 0.42]);
  const claw = bake(clawBuilder);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.059, 0.059, 1, 8), mat.steel);
  group.add(claw, rod);
  group.userData.animate = time => {
    const x = 2.74 + 1.15 * Math.sin(time * 0.9);
    const y = 2.45 + 0.83 * Math.sin(time * 1.8);
    claw.position.set(x, y, 0.51);
    rod.position.set(x, (y + 4.68) / 2, 0.51);
    rod.scale.y = 4.68 - y;
  };
  group.userData.animate(0.95);
  return group;
}

/** The road labels and arrows lead directly to the two real rewards. */
export function decorateSnowLeopardExit({ track, group, anim, view }) {
  const s = track.sAtCp(UPGRADE_GATE), station = track.indexAtCp(UPGRADE_GATE);
  const origin = track.pointAt(s, 0, {});
  const left = track.hwL[station], right = track.hwR[station];
  const b = new ModelBuilder();
  const transom = 6.61, headerFace = 0.43, laneHeight = 5.32, laneWidth = 8.51;
  block(b, 'steel', [left + right + 1.4, 0.23, 0.62], [0, transom + 0.7, -0.13], undefined, 0.035);
  for (const post of [-left - 0.66, right + 0.66]) {
    block(b, 'putty', [0.64, 7.3, 0.83], [post, 3.59, -0.13], undefined, 0.15);
  }
  backdrop(b, 'navy', 17.1, 1.3, 0, transom, headerFace);
  for (const x of [-4.46, 4.46]) {
    backdrop(b, 'navy', laneWidth, 1.95, x, laneHeight, 0.25);
    block(b, 'steel', [0.16, 2.21, 0.22], [x, 5.9, -0.05], undefined, 0.025);
  }
  const gate = bake(b);
  gate.name = 'Snow Leopard upgrade gantry';
  gate.position.set(origin.x, origin.y, origin.z);
  gate.rotation.y = track.yawAt(s) + Math.PI;
  gate.add(sign('SNOW LEOPARD', '', { w: 17.1, h: 1.3, y: transom, z: headerFace, bg: '#203852', fg: '#e2f8ff' }));
  for (const [x, text, fill] of [[-4.46, '$29 BOOST', GLACIER], [4.46, 'FREE ITEMS', MINT]]) {
    const tex = canvasTex(768, 176, (g, w, h) => {
      g.fillStyle = '#182439'; g.fillRect(0, 0, w, h);
      g.fillStyle = fill; g.fillRect(0, 0, w, 9);
      chevron(g, 74, h * 0.44, 96, 112, true);
      fitText(g, text, w * 0.58, h * 0.53, w * 0.79, h * 0.87, 195, faceFont, { fill: '#fffcf1' });
    }, { repeat: false });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(laneWidth, 1.95),
      new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    face.name = text;
    face.position.set(x, laneHeight, 0.25);
    gate.add(face);
  }
  group.add(gate);

  for (const [lane, fill] of [[snowLeopardUpgrade.lat, GLACIER], [snowLeopardFreeItems.lats[1], MINT]]) {
    const map = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#253148'; g.fillRect(19, 9, w - 38, h - 18);
      g.fillStyle = fill;
      chevron(g, w / 2, h * 0.32, 171, 84);
      chevron(g, w / 2, h * 0.68, 171, 84);
    }, { repeat: false, aniso: 8 });
    const material = new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.42, toneMapped: false });
    for (const at of [20.12, 20.37]) {
      const d = track.sAtCp(at), p = track.pointAt(d, lane, {}, 0.035);
      const arrow = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 4.05), material);
      const i = track.indexAtCp(at), tangent = new THREE.Vector3(track.tx[i], track.ty[i], track.tz[i]);
      const cross = new THREE.Vector3(-track.lx[i], -track.ly[i], -track.lz[i]);
      const up = new THREE.Vector3(track.ux[i], track.uy[i], track.uz[i]);
      arrow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(cross, tangent, up));
      arrow.position.set(p.x, p.y, p.z);
      arrow.name = 'Snow Leopard lane arrows';
      group.add(arrow);
    }
  }

  // The blue tiles fill like an installer as a kart actually takes the pad.
  const pad = track.boosts.find(boost => boost.i0 === track.indexAtCp(snowLeopardUpgrade.at));
  const tileCount = 6, tileLength = pad.len / tileCount;
  const tiles = new THREE.InstancedMesh(box(0.64, 0.035, tileLength - 0.15, 0.012, 1),
    new THREE.MeshBasicMaterial({ toneMapped: false }), tileCount);
  const placement = new THREE.Object3D(), light = new THREE.Color(0xa2efff), dark = new THREE.Color(0x264954);
  for (let n = 0; n < tileCount; n++) {
    const d = pad.s0 + tileLength * (n + 0.5);
    const p = track.pointAt(d, pad.lat + pad.half + 0.62, {}, 0.032);
    placement.position.set(p.x, p.y, p.z);
    placement.rotation.y = track.yawAt(d);
    placement.updateMatrix();
    tiles.setMatrixAt(n, placement.matrix);
    tiles.setColorAt(n, dark);
  }
  tiles.name = 'Snow Leopard install progress';
  group.add(tiles);
  let previous = 0;
  anim.push(() => {
    let completion = 0;
    for (const kart of view.race.karts) {
      if (kart.lastBoostPad === pad) completion = Math.max(completion, (kart.s - pad.s0) / pad.len);
    }
    const installed = Math.min(tileCount, Math.ceil(completion * tileCount));
    if (installed === previous) return;
    previous = installed;
    for (let n = 0; n < tileCount; n++) tiles.setColorAt(n, n < installed ? light : dark);
    tiles.instanceColor.needsUpdate = true;
  });
}

/** The physical install disc has its own sleepy Mac OS X mascot. */
function snowLeopard() {
  const b = new ModelBuilder();
  platform(b, 'putty', 13.5, 5.78, 0.49);
  block(b, 'putty', [12.94, 1.56, 5.38], [0, -0.74, 0], undefined, 0.18);
  block(b, 'steel', [12.36, 0.17, 5.14], [0, -1.38, 0], undefined, 0.062);
  b.add('steel', cyl(3.02, 3.02, 0.19, 32), { p: [1.56, 1.10, -0.01], r: [0.28, 0, -0.13] });
  b.add('aqua', torus(2.54, 0.075, 7, 32), { p: [1.56, 1.20, -0.01], r: [Math.PI / 2 + 0.28, 0.13, 0] });
  b.add('purple', torus(2.68, 0.055, 7, 32), { p: [1.56, 1.23, -0.01], r: [Math.PI / 2 + 0.28, 0.13, 0] });
  block(b, 'navy', [3.1, 4.36, 0.55], [-4.43, 2.64, -0.72], [0, 0, 0.09], 0.22);
  ball(b, 'shell', [1.3, 2.53, -0.3], [3, 1.29, 1.27]);
  ball(b, 'shell', [3.25, 2.49, -0.1], [1.15, 1.25, 1.15]);
  ball(b, 'shell', [-1.01, 2.74, 0.35], [1.29, 1.16, 1.08]);
  for (const x of [-1.84, -0.18]) {
    ball(b, 'shell', [x, 3.55, 0.47], [0.44, 0.55, 0.34]);
    ball(b, 'pink', [x, 3.56, 0.69], [0.30, 0.37, 0.16]);
  }
  for (const x of [-1.44, -0.56]) {
    ball(b, 'shell', [x, 2.55, 1.19], [0.46, 0.28, 0.36]);
    block(b, 'ink', [0.32, 0.10, 0.13], [x, 2.96, 1.34], [0, 0, x < -0.8 ? -0.21 : 0.21], 0.039);
  }
  ball(b, 'navy', [-1.0, 2.68, 1.52], [0.18, 0.13, 0.15]);
  for (const x of [-1.7, -0.4, 1.55, 2.83]) ball(b, 'shell', [x, 1.65, 1.15], [0.66, 0.31, 0.69]);
  cable(b, 'shell', [[3.88, 2.38, -0.78], [5.07, 2.29, -0.82], [5.70, 1.76, -0.47], [5.36, 1.66, 0.49], [4.72, 1.85, 0.59]], 0.33);
  for (const [x, y, z, a] of [[-0.95, 3.70, 0.72, 0.16], [0.44, 3.62, 0.47, -0.38], [1.18, 3.67, 0.25, 0.04], [1.96, 3.63, 0.43, 0.4], [2.91, 3.50, 0.61, -0.28], [0.0, 3.28, 0.92, 0.5], [1.68, 3.16, 0.77, -0.62], [2.94, 3.09, 0.97, 0.32], [3.79, 3.07, 0.84, 0.42]]) {
    b.add('steel', torus(0.135, 0.055, 5, 9, Math.PI * 1.6), { p: [x, y, z], r: [-0.45, 0, a], s: [1.4, 0.76, 1] });
  }
  backdrop(b, 'navy', 8.21, 1.05, 1.19, 1.04, 2.97);
  const group = bake(b);
  const cover = sign('OS X 10.6', '$29 UPGRADE', { w: 2.8, h: 3.78, x: -4.43, y: 2.64, z: -0.438, bg: '#203852', fg: '#e2f8ff', accent: '#7defff' });
  cover.rotation.z = 0.09;
  group.add(cover, sign('FASTER NAPS', 'ZERO NEW FEATURES', { w: 8.21, h: 1.05, x: 1.19, y: 1.04, z: 2.97, bg: '#203852', accent: '#88e5f0' }));
  return group;
}

const scenes = { camp, u2, flavors, airpower, bigBrother, ipod, snowLeopard };

export function appleParkPlazaParody(kind) {
  const scene = scenes[kind]();
  scene.name = kind;
  return scene;
}
