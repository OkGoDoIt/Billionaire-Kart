/* The showroom exhibits face +Z, with their feet at y=0. The lap places each
   display off the racing surface and turns it toward the arriving camera. */
import * as THREE from 'three';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cyl, glow, lathe, plastic, sphere, torus, tube } from './build.js';

const metal = plastic(0xb8cbda, 0.34, 0.54);
const casing = plastic(0xf0f5f6, 0.53);
const ink = plastic(0x19283b, 0.58);
const dark = plastic(0x141522, 0.48);
const gold = plastic(0xffbd45, 0.33, 0.5);
const cyan = glow(0x4af0fd, 1.18);
const lime = glow(0xaaff66, 0.9);
const violet = glow(0x8868ff, 0.9);
const peach = plastic(0xffa774, 0.69);
const pink = glow(0xff4d79, 1.12);
const white = glow(0xe4f8ff, 0.8);
const glass = new THREE.MeshStandardMaterial({
  color: 0x5bc4ed, transparent: true, opacity: 0.25, side: THREE.DoubleSide, roughness: 0.22, depthWrite: false,
});
const displayMaterials = { metal, casing, ink, dark, gold, cyan, lime, violet, peach, pink, white, glass };
const font = '"Arial Black", "Arial Bold", Arial, sans-serif';

function block(builder, material, size, pos, radius = 0.08, rotation) {
  builder.add(material, box(...size, radius, 1), { p: pos, r: rotation });
}

function spherePart(builder, material, radius, pos, scale = 1) {
  builder.add(material, sphere(radius, 12, 8), { p: pos, s: scale });
}

function line(builder, material, points, radius = 0.09) {
  builder.add(material, tube(points, radius, points.length * 3, 6));
}

function model(builder) {
  return builder.build(displayMaterials, { cast: false });
}

function caseBase(builder, w, d, trim = 'cyan') {
  block(builder, 'casing', [w, 0.69, d], [0, 0.34, 0], 0.23);
  block(builder, 'metal', [w * 0.94, 0.16, d * 0.92], [0, 0.77, 0], 0.06);
  block(builder, trim, [w * 0.92, 0.06, 0.07], [0, 0.47, d / 2 + 0.022], 0.02);
}

function exhibit(builder, title, caption, { w, z, y = 1.56, h = 1.94, backing = 'ink', paper = '#122038', foreground = '#ffffff', accent = '#71e7ff' }) {
  block(builder, backing, [w + 0.17, h + 0.12, 0.25], [0, y, z - 0.14], 0.1);
  const group = model(builder);
  group.add(surfaceLabel(title, caption, { w, h, pos: [0, y, z], paper, foreground, accent, stripe: true }));
  return group;
}

/** A fitted sign for the surface of a machine, ticket, or building. */
function surfaceLabel(title, caption, { w, h, pos, paper, foreground, accent = foreground, stripe = false, even = false }) {
  const [titleY, titleH, captionY, captionH] = even ? [0.29, 0.49, 0.73, 0.47] : [0.34, 0.58, 0.76, 0.32];
  const texture = canvasTex(1024, Math.round(1024 * h / w), (g, cw, ch) => {
    g.fillStyle = paper;
    g.fillRect(0, 0, cw, ch);
    if (stripe) {
      g.fillStyle = accent;
      g.fillRect(0, 0, cw, ch * 0.055);
      g.fillRect(0, ch * 0.945, cw, ch * 0.055);
    }
    fitText(g, title, cw / 2, ch * (caption ? titleY : 0.5), cw * 0.94, ch * (caption ? titleH : 0.84), 700, font, { fill: foreground });
    if (caption) fitText(g, caption, cw / 2, ch * captionY, cw * 0.9, ch * captionH, 360, font, { fill: accent });
  }, { repeat: false });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
  );
  sign.name = caption ? title + ' / ' + caption : title;
  sign.position.set(...pos);
  return sign;
}

/** The circular theater became a shrine. The casket reopens for the encore. */
function jobs() {
  const b = new ModelBuilder();
  b.add('casing', cyl(6.25, 6.57, 0.54, 42), { p: [0, 0.27, 0] });
  b.add('metal', cyl(5.87, 6.04, 0.4, 42), { p: [0, 0.73, 0] });
  b.add('casing', cyl(5.71, 5.83, 0.4, 42), { p: [0, 1.12, 0] });
  for (let i = 0; i < 3; i++) {
    block(b, 'casing', [4.6, 0.27 + i * 0.27, 1.36], [0, 0.135 + i * 0.135, 6.18 - i * 0.74], 0.12);
  }
  b.add('glass', new THREE.CylinderGeometry(5.57, 5.57, 5.34, 24, 1, true, Math.PI / 2, Math.PI), { p: [0, 4.0, 0] });
  b.add('ink', lathe([[0, 0], [6.0, 0], [6.22, 0.11], [6.20, 0.23], [5.95, 0.38], [0, 0.53]], 42), { p: [0, 6.69, 0] });
  b.add('gold', torus(6.05, 0.07, 6, 48), { p: [0, 6.8, 0], r: [Math.PI / 2, 0, 0] });
  for (const a of [0.88, 1.48, 2.09, 2.93, 3.77, 4.61, 5.45]) {
    const x = 5.48 * Math.sin(a);
    const z = 5.48 * Math.cos(a);
    b.add('metal', cyl(0.12, 0.17, 5.38, 10), { p: [x, 4.01, z] });
    b.add('white', cyl(0.23, 0.23, 0.14, 10), { p: [x, 6.67, z] });
  }
  // Raised black casket with a bright seam, on a separate ivory stage.
  block(b, 'casing', [6.32, 0.65, 3.05], [0, 1.65, -0.36], 0.17);
  block(b, 'ink', [5.99, 1.1, 2.69], [0, 2.42, -0.36], 0.24);
  block(b, 'dark', [5.63, 0.28, 2.47], [0, 3.05, -0.36], 0.12);
  block(b, 'gold', [5.98, 0.075, 0.09], [0, 2.92, 1.013], 0.026);
  for (const x of [-4.65, -3.45, 3.45, 4.65]) {
    b.add('gold', cyl(0.28, 0.31, 0.19, 10), { p: [x, 1.4, 2.89] });
    b.add('metal', cyl(0.06, 0.08, 1.42, 8), { p: [x, 2.07, 2.89] });
    spherePart(b, 'gold', 0.13, [x, 2.79, 2.89]);
  }
  for (const side of [-1, 1]) {
    line(b, 'pink', [[side * 3.45, 2.66, 2.89], [side * 4.1, 2.39, 3.01], [side * 4.65, 2.66, 2.89]], 0.068);
    // Gift boxes and earbud-shaped candles left by visitors.
    for (const [x, z, size] of [[2.74, 3.74, 0.6], [3.33, 3.91, 0.38], [3.76, 3.61, 0.66]]) {
      block(b, 'casing', [size, size, size], [side * x, 1.31 + size / 2, z], 0.08);
      block(b, 'gold', [size * 0.23, size * 1.02, size * 1.02], [side * x, 1.31 + size / 2, z], 0.03);
    }
    // Pilgrims in matching turtlenecks raise their old phones for the encore.
    for (const [x, z, height] of [[3.99, 4.05, 1.52], [4.55, 3.49, 1.73], [5.33, 2.48, 1.66]]) {
      block(b, 'ink', [0.55, 0.85, 0.36], [side * x, 1.42 + height * 0.42, z], 0.13);
      spherePart(b, 'peach', 0.25, [side * x, 1.4 + height * 0.88, z], [0.94, 1.09, 1]);
      line(b, 'dark', [[side * x, 1.78, z + 0.2], [side * (x - 0.47), 2.28, z + 0.16], [side * (x - 0.66), 2.8, z + 0.14]], 0.11);
      block(b, 'metal', [0.25, 0.45, 0.12], [side * (x - 0.66), 2.89, z + 0.2], 0.045);
      block(b, 'cyan', [0.17, 0.30, 0.05], [side * (x - 0.66), 2.9, z + 0.28], 0.022);
    }
  }
  block(b, 'ink', [10.18, 1.22, 1.12], [0, 6.37, 4.73], 0.12);
  const group = model(b);
  group.add(surfaceLabel('FOUNDER’S MAUSOLEUM', '', {
    w: 10, h: 1.05, pos: [0, 6.37, 5.31], paper: '#22262b', foreground: '#ffecad', accent: '#ebbe64', stripe: true,
  }));
  group.add(surfaceLabel('ONE MORE THING', '', {
    w: 5.40, h: 0.84, pos: [0, 2.38, 1.006], paper: '#182031', foreground: '#ffdc8a',
  }));
  const lidBuilder = new ModelBuilder();
  block(lidBuilder, 'dark', [6.06, 0.31, 2.70], [0, 0.06, 1.35], 0.19);
  block(lidBuilder, 'gold', [5.95, 0.07, 0.10], [0, 0.06, 2.69], 0.028);
  for (const x of [-2.63, 2.63]) block(lidBuilder, 'gold', [0.13, 0.11, 1.68], [x, 0.14, 1.21], 0.026);
  const lid = model(lidBuilder);
  lid.position.set(0, 3.14, -1.72);
  const relicBuilder = new ModelBuilder();
  block(relicBuilder, 'dark', [3.15, 1.55, 0.76], [0, 0.76, 0], 0.32);
  block(relicBuilder, 'dark', [0.98, 0.67, 0.71], [0, 1.68, 0], 0.21);
  spherePart(relicBuilder, 'peach', 0.82, [0, 2.31, 0.10], [0.89, 1.09, 0.83]);
  spherePart(relicBuilder, 'peach', 0.23, [0, 2.24, 0.71], [0.83, 1.08, 0.93]);
  block(relicBuilder, 'metal', [0.65, 0.21, 0.14], [0, 1.97, 0.63], 0.07);
  for (const side of [-1, 1]) {
    block(relicBuilder, 'dark', [0.61, 1.62, 0.62], [side * 1.43, 1.13, 0], 0.2, [0, 0, side * 0.55]);
    spherePart(relicBuilder, 'peach', 0.29, [side * 1.82, 1.89, 0.07], [0.91, 1.32, 0.75]);
    relicBuilder.add('metal', torus(0.24, 0.058, 7, 21), { p: [side * 0.32, 2.52, 0.73] });
    spherePart(relicBuilder, 'ink', 0.067, [side * 0.28, 2.52, 0.745], [1, 1.2, 0.4]);
  }
  block(relicBuilder, 'metal', [0.19, 0.058, 0.07], [0, 2.53, 0.77], 0.023);
  const relic = model(relicBuilder);
  group.add(lid, relic);
  group.userData.animate = time => {
    const open = Math.min(1, Math.max(0, 0.9 + 0.69 * Math.sin(time * 0.94)));
    lid.rotation.x = -0.10 - open * 0.47;
    relic.position.set(0, 2.12 + open * 1.49, -0.54);
  };
  group.userData.foundationRadius = 6.48;
  group.userData.animate(0);
  return group;
}

/** A squeeze rig shows the link between the antenna seam and the falling signal. */
function grip() {
  const b = new ModelBuilder();
  block(b, 'ink', [12.25, 0.74, 5.6], [0, 0.37, 0], 0.24);
  block(b, 'metal', [11.9, 0.18, 5.2], [0, 0.75, 0], 0.09);
  block(b, 'metal', [4.45, 3.57, 1.38], [3.7, 2.56, -1.46], 0.31);
  block(b, 'ink', [4.14, 2.54, 0.24], [3.7, 2.76, -0.67], 0.1);
  // The phone on the test stand is modeled after a glass-and-metal slab with a home button.
  block(b, 'metal', [4.52, 5.34, 0.73], [-0.55, 3.52, 0.2], 0.33);
  block(b, 'dark', [4.26, 5.14, 0.15], [-0.55, 3.52, 0.64], 0.27);
  block(b, 'ink', [3.96, 3.59, 0.13], [-0.55, 3.56, 0.728], 0.21);
  block(b, 'metal', [1.01, 0.14, 0.14], [-0.55, 5.77, 0.73], 0.06);
  b.add('metal', torus(0.32, 0.05, 8, 18), { p: [-0.55, 1.45, 0.74] });
  block(b, 'pink', [0.61, 0.15, 0.79], [-2.67, 3.14, 0.21], 0.06);
  // A yellow pressure cylinder and feed pipe sell the joke as a repeatable test.
  block(b, 'gold', [2.44, 0.91, 0.92], [4.2, 3.92, -0.21], 0.25);
  line(b, 'gold', [[4.62, 3.89, -0.23], [5.23, 3.89, -0.32], [5.41, 3.47, -0.4], [5.44, 1.61, -0.3]], 0.18);
  block(b, 'metal', [11.65, 1.42, 0.47], [0, 1.84, 2.73], 0.15);
  const group = model(b);
  group.add(surfaceLabel('YOU’RE HOLDING IT WRONG', '0 BARS • WORKS AS DESIGNED', {
    w: 11.36, h: 1.28, pos: [0, 1.84, 2.98], paper: '#231923', foreground: '#fff4ea', accent: '#ff7bbc', stripe: true,
  }));
  const handBuilder = new ModelBuilder();
  const rubber = plastic(0xff8e51, 0.63);
  block(handBuilder, 'casing', [1.72, 1.1, 1.35], [3.18, 3.61, -0.36], 0.29);
  const palm = [1.73, 3.58, 0.17];
  spherePart(handBuilder, 'skin', 1.31, palm, [1.21, 1.05, 0.72]);
  // Four curled fingers wrap over the exposed seam, and a larger thumb lies diagonally on the glass.
  for (let finger = 0; finger < 4; finger++) {
    const y = 2.68 + finger * 0.51;
    const reach = [0.38, 0.22, 0.07, 0.31][finger];
    line(handBuilder, 'skin', [[1.22, y, -0.51], [-0.63, y + 0.08, -0.48], [-2.46, y + 0.08, -0.31], [-2.74, y - 0.09, 0.42], [-2.48 + reach, y, 0.95]], 0.28);
  }
  line(handBuilder, 'skin', [[2.23, 3.13, 0.22], [1.67, 3.38, 0.93], [0.91, 3.70, 1.06], [0.23, 3.92, 1.03]], 0.37);
  const hand = handBuilder.build({ ...displayMaterials, skin: rubber }, { cast: false });
  group.add(hand);
  const bars = Array.from({ length: 4 }, (_, i) => {
    const bar = new THREE.Mesh(box(0.45, 0.27 + i * 0.32, 0.13, 0.065, 1), new THREE.MeshBasicMaterial());
    bar.position.set(-1.67 + 0.64 * i, 4.26 + i * 0.16, 0.82);
    group.add(bar);
    return bar;
  });
  const status = new THREE.Mesh(sphere(0.23, 10, 6), new THREE.MeshBasicMaterial());
  status.position.set(3.16, 4.11, -0.50);
  group.add(status);
  group.userData.animate = time => {
    const phase = time % 3.7;
    const squeeze = Math.min(1, Math.max(0, (phase - 0.5) * 2.6), (3.7 - phase) * 3.2);
    hand.position.set(0.85 * (1 - squeeze), 0, -0.40 * (1 - squeeze));
    const count = Math.floor(4.01 * (1 - squeeze));
    bars.forEach((bar, i) => bar.material.color.setHex(i < count ? 0xabff5c : 0x402444));
    status.material.color.setHex(count ? 0xa7ff60 : 0xff3969);
  };
  group.userData.animate(0);
  return group;
}

/** The outside checkout booth literally sorts your coins into a toll machine. */
function gatekeeper() {
  const b = new ModelBuilder();
  block(b, 'ink', [13.1, 0.56, 6.55], [0, 0.28, 0], 0.22);
  block(b, 'metal', [12.8, 0.22, 6.25], [0, 0.58, 0], 0.1);
  block(b, 'casing', [6.72, 4.72, 3.85], [-2.63, 2.88, -0.78], 0.28);
  block(b, 'pink', [6.81, 0.27, 3.97], [-2.63, 5.16, -0.78], 0.095);
  block(b, 'ink', [5.99, 2.62, 0.34], [-2.63, 3.17, 1.18], 0.21);
  // The coin hopper is an open funnel with visible rollers in the throat.
  b.add('gold', cyl(1.44, 0.77, 1.35, 24, true), { p: [-2.86, 4.16, 1.82] });
  b.add('metal', torus(1.45, 0.13, 6, 24), { p: [-2.86, 4.88, 1.82], r: [Math.PI / 2, 0, 0] });
  for (const x of [-3.62, -2.10]) b.add('metal', cyl(0.48, 0.48, 1.52, 16), { p: [x, 3.21, 2.02], r: [Math.PI / 2, 0, 0] });
  block(b, 'ink', [4.72, 0.38, 0.23], [-2.65, 2.27, 1.42], 0.09);
  // A U-shaped coin chute feeds the hopper from a chrome collector over the booth.
  line(b, 'gold', [[-5.35, 5.88, -1.0], [-5.23, 5.96, 0.26], [-4.02, 5.70, 1.46], [-3.09, 5.25, 1.78]], 0.14);
  line(b, 'gold', [[-4.26, 5.89, -1.02], [-4.19, 5.97, 0.24], [-3.47, 5.65, 1.17], [-2.35, 5.22, 1.49]], 0.14);
  block(b, 'gold', [1.73, 0.39, 1.53], [-4.8, 5.36, -1.1], 0.16);
  // The paper comes out of a separate printer, with a real spindle and cutting comb.
  block(b, 'ink', [5.56, 3.96, 3.28], [3.27, 2.62, -0.86], 0.3);
  block(b, 'metal', [5.77, 1.15, 3.56], [3.27, 4.62, -0.86], 0.25);
  b.add('white', cyl(0.45, 0.45, 4.79, 18), { p: [3.27, 4.08, 0.93], r: [0, 0, Math.PI / 2] });
  for (let tooth = 0; tooth < 12; tooth++) block(b, 'metal', [0.17, 0.23, 0.18], [1.08 + tooth * 0.40, 3.79, 1.20], 0.036, [0, 0, 0.39]);
  block(b, 'pink', [5.26, 0.19, 0.14], [3.26, 1.41, 0.82], 0.05);
  const group = model(b);
  group.add(surfaceLabel('INSERT PROFIT', '', {
    w: 6.18, h: 1.12, pos: [-2.64, 1.58, 1.61], paper: '#24252f', foreground: '#b6f7e1',
  }));
  const ticket = new ModelBuilder();
  block(ticket, 'casing', [4.96, 2.92, 0.14], [0, -1.23, 0], 0.064);
  ticket.add('white', cyl(0.26, 0.26, 4.91, 16), { p: [0, -2.69, -0.1], r: [0, 0, Math.PI / 2] });
  for (let i = 0; i < 16; i++) {
    block(ticket, 'casing', [0.22, 0.25, 0.13], [-2.32 + i * 0.31, -2.77, 0.015], 0.025, [0, 0, Math.PI / 4]);
  }
  const slip = model(ticket);
  slip.add(surfaceLabel('27¢', 'FROM YOUR $1', {
    w: 4.78, h: 2.74, pos: [0, -1.19, 0.075], paper: '#fff3db', foreground: '#b22655', accent: '#273943', stripe: true,
  }));
  slip.position.set(3.26, 3.91, 1.27);
  group.add(slip);
  const mint = new ModelBuilder();
  mint.add('gold', cyl(0.55, 0.55, 0.18, 20), { r: [Math.PI / 2, 0, 0] });
  mint.add('casing', torus(0.39, 0.047, 6, 20), { p: [0, 0, 0.10] });
  const coin = model(mint);
  const money = [coin, coin.clone(), coin.clone()];
  group.add(...money);
  group.userData.animate = time => {
    const turn = time % 2.8;
    slip.position.y = 3.98 - 0.42 * Math.min(1, (2.8 - turn) * 3, turn * 2);
    slip.rotation.x = -0.10 - 0.105 * Math.sin(2.2 * time);
    for (const [i, disk] of money.entries()) {
      const u = (time * 0.73 + i * 0.33) % 1;
      disk.position.set(-5.02 + u * 2.21, 6.05 - u * u * 2.55, 0.02 + u * 2.05);
      disk.rotation.set(0.24 + u * 0.3, 0.45 + u * 6.1, 0.4);
      disk.scale.setScalar(Math.min(1, (1 - u) * 12));
    }
  };
  group.userData.animate(0);
  return group;
}

function euro() {
  const b = new ModelBuilder();
  block(b, 'casing', [11.6, 0.38, 5.1], [0, 0.19, -0.25], 0.22);
  block(b, 'ink', [10.7, 1.31, 2.95], [0, 0.98, -0.12], 0.22);
  block(b, 'gold', [10.9, 0.14, 3.04], [0, 1.69, -0.1], 0.07);
  block(b, 'dark', [10.9, 5.23, 0.37], [0, 2.84, -2.4], 0.23);
  for (const x of [-5.1, 5.1]) {
    b.add('casing', cyl(0.35, 0.51, 4.94, 18), { p: [x, 2.82, -2.05] });
    block(b, 'casing', [0.98, 0.22, 1.07], [x, 5.33, -2.05], 0.09);
  }
  block(b, 'casing', [11.36, 0.39, 1.41], [0, 5.56, -2.02], 0.14);
  // An actual set of scales, buckling under the pile of coins.
  b.add('gold', cyl(0.19, 0.33, 2.4, 14), { p: [-2.25, 2.96, 0.09] });
  b.add('gold', cyl(0.72, 0.82, 0.16, 16), { p: [-2.25, 1.85, 0.09] });
  block(b, 'gold', [4.08, 0.14, 0.16], [-2.25, 3.77, 0.08], 0.03, [0, 0, -0.2]);
  for (const [x, y, count] of [[-4.07, 3.03, 1], [-0.48, 2.29, 7]]) {
    b.add('gold', cyl(0.74, 0.55, 0.11, 14), { p: [x, y, 0.07] });
    for (const side of [-1, 1]) line(b, 'gold', [[x, y + 0.73, 0.06], [x + side * 0.62, y + 0.08, 0.16]], 0.035);
    for (let j = 0; j < count; j++) b.add('gold', cyl(0.43, 0.43, 0.116, 12), { p: [x + Math.sin(j * 5) * 0.1, y + 0.11 + j * 0.113, 0.05] });
  }
  b.add('metal', cyl(1.19, 1.34, 0.21, 16), { p: [2.7, 1.86, 0.5] });
  const group = exhibit(b, 'STEERING PENALTY', '€500M FOR THE TURN SIGNAL', {
    w: 10.2, z: 1.56, y: 1.24, backing: 'gold', paper: '#ffe9b4', foreground: '#33243d', accent: '#9b3042',
  });
  const hammer = new ModelBuilder();
  block(hammer, 'ink', [3.12, 0.3, 0.35], [-1.35, 0, 0], 0.12);
  hammer.add('ink', cyl(0.62, 0.62, 2.13, 16), { p: [0, 0, 0] });
  for (const y of [-0.74, 0.74]) hammer.add('gold', cyl(0.69, 0.69, 0.52, 16), { p: [0, y, 0] });
  const gavel = model(hammer);
  group.add(gavel);
  group.userData.animate = time => {
    const cycle = time % 3.3;
    const lift = Math.min(cycle / 1.3, (3.3 - cycle) / 0.32, 1);
    gavel.position.set(2.75, 2.76 + lift * 1.38, 0.52);
    gavel.rotation.z = 0.78 - lift * 1.34;
  };
  group.userData.animate(0);
  return group;
}

function air() {
  const b = new ModelBuilder();
  block(b, 'metal', [11.9, 0.51, 4.55], [0, 0.25, -0.31], 0.24);
  block(b, 'ink', [10.9, 0.59, 3.17], [0, 0.82, -0.26], 0.18);
  for (const side of [-1, 1]) {
    block(b, 'casing', [0.78, 4.66, 1.07], [side * 3.9, 3.32, -1.04], 0.19);
    block(b, 'cyan', [0.16, 3.44, 0.075], [side * 3.9, 3.62, -0.475], 0.024);
  }
  block(b, 'metal', [9.05, 0.62, 1.08], [0, 5.63, -1.04], 0.18);
  block(b, 'dark', [4.71, 0.36, 2.51], [0, 1.66, 0.58], 0.09);
  block(b, 'metal', [4.76, 0.17, 2.55], [0, 1.91, 0.58], 0.08);
  block(b, 'ink', [2.81, 0.28, 2.43], [3.83, 1.39, 0.9], 0.11);
  // A bright, narrow handset rotated up just far enough to show its edge.
  block(b, 'metal', [4.52, 0.15, 2.14], [0, 2.07, 0.59], 0.066, [0.08, 0, 0]);
  block(b, 'violet', [4.38, 0.04, 1.97], [0, 2.147, 0.59], 0.015, [0.08, 0, 0]);
  const group = exhibit(b, 'THINNER THAN EVER', 'BATTERY SOLD SEPARATELY', {
    w: 11.48, z: 2.16, y: 1.34, backing: 'casing', paper: '#e3f1ee', foreground: '#133b4b', accent: '#487455',
  });
  const jaw = new ModelBuilder();
  block(jaw, 'metal', [5.06, 0.73, 1.96], [0, 0, 0], 0.16);
  block(jaw, 'gold', [4.75, 0.2, 1.88], [0, -0.43, 0], 0.085);
  for (const x of [-1.58, 1.58]) jaw.add('ink', cyl(0.18, 0.18, 2.6, 12), { p: [x, 1.29, -0.45] });
  const battery = new ModelBuilder();
  block(battery, 'ink', [2.27, 0.87, 1.3], [0, 0, 0], 0.2);
  block(battery, 'metal', [0.34, 0.45, 0.73], [1.21, 0, 0], 0.09);
  for (let i = 0; i < 4; i++) block(battery, 'lime', [0.37, 0.43, 0.07], [-0.69 + i * 0.45, 0, 0.65], 0.025);
  const piston = model(jaw), pack = model(battery);
  group.add(piston, pack);
  group.userData.animate = time => {
    const phase = time % 4.7;
    const pressure = Math.min(1, phase / 1.2, (4.7 - phase) / 0.75);
    const eject = Math.max(0, Math.min(1, (phase - 1.0) * 3.8, (4.7 - phase) / 0.75));
    piston.position.set(0, 3.94 - 1.24 * pressure, 0.54);
    pack.position.set(1.4 + eject * 2.51, 2.29 - eject * 0.42, 0.76);
    pack.rotation.z = -0.13 * Math.sin(eject * Math.PI);
  };
  group.userData.animate(0);
  return group;
}

function ive() {
  const b = new ModelBuilder();
  block(b, 'casing', [13.7, 0.33, 5.3], [0, 0.17, -0.1], 0.21);
  block(b, 'metal', [13.09, 0.19, 0.27], [0, 0.42, 1.18], 0.08);
  block(b, 'metal', [13.09, 0.19, 0.27], [0, 0.42, -1.43], 0.08);
  const room = side => {
    const b = new ModelBuilder();
    const trim = side < 0 ? 'cyan' : 'pink', finish = side < 0 ? 'casing' : 'dark';
    block(b, finish, [5.01, 4.32, 0.48], [0, 2.44, -1.98], 0.21);
    block(b, 'metal', [4.98, 0.54, 3.82], [0, 0.59, -0.15], 0.15);
    block(b, trim, [4.35, 0.13, 0.13], [0, 4.03, -1.73], 0.035);
    block(b, 'casing', [3.9, 0.21, 1.45], [0, 1.94, -0.48], 0.11);
    for (const x of [-1.68, 1.68]) block(b, 'ink', [0.16, 1.05, 1.21], [x, 1.31, -0.48], 0.053);
    block(b, 'metal', [0.89, 0.66, 0.91], [side * 0.79, 1.34, 0.95], 0.16);
    block(b, finish, [0.97, 0.82, 0.17], [side * 0.79, 1.88, 1.28], 0.085);
    if (side < 0) {
      block(b, 'metal', [1.58, 1.29, 0.23], [-0.42, 2.65, -0.42], 0.11);
      block(b, 'cyan', [1.35, 1.01, 0.075], [-0.42, 2.69, -0.286], 0.039);
      block(b, 'casing', [1.15, 0.13, 0.3], [0.77, 2.1, -0.1], 0.045);
    } else {
      for (let i = 0; i < 3; i++) block(b, i % 2 ? 'casing' : 'gold', [1.36, 0.37, 0.74], [0.26, 2.14 + i * 0.39, -0.23], 0.14);
      for (let i = 0; i < 3; i++) block(b, 'ink', [0.19, 0.13, 0.065], [-0.09 + i * 0.32, 2.98, 0.145], 0.021);
    }
    return model(b);
  };
  const group = exhibit(b, 'DESIGN DIVORCE', 'HE GOT THE PORTS', {
    w: 12.6, h: 2.16, z: 2.41, y: 2.01, backing: 'casing', paper: '#f3dbe6', foreground: '#3e2251', accent: '#934066',
  });
  const studios = [room(-1), room(1)];
  group.add(...studios);
  group.userData.animate = time => {
    const gap = 0.21 + (1 + Math.sin(time * 1.22)) * 0.45;
    studios[0].position.x = -2.56 - gap;
    studios[1].position.x = 2.56 + gap;
  };
  group.userData.animate(0);
  return group;
}

/** The deluxe repair machine puts one strip of tape over the fracture. */
function repair() {
  const b = new ModelBuilder();
  caseBase(b, 10.4, 3.9, 'pink');
  for (const [side, rot] of [[-1, 0.35], [1, -0.35]]) {
    const x = side * 1.39;
    block(b, 'metal', [2.87, 3.41, 0.57], [x, 2.79, -0.35], 0.17, [0, rot, 0]);
    block(b, 'violet', [2.61, 3.17, 0.43], [x, 2.79, -0.074], 0.13, [0, rot, 0]);
  }
  line(b, 'dark', [[0.2, 4.43, 0.39], [-0.46, 3.72, 0.63], [0.34, 3.35, 0.52], [-0.68, 2.58, 0.59], [-0.22, 2.45, 0.46], [-0.46, 1.28, 0.5]], 0.075);
  line(b, 'dark', [[-0.63, 2.61, 0.59], [-1.47, 2.13, 0.7], [-2.77, 2.29, 0.77]], 0.054);
  line(b, 'dark', [[0.34, 3.35, 0.52], [1.19, 3.58, 0.67], [2.8, 3.16, 0.77]], 0.056);
  b.add('gold', torus(0.89, 0.14, 8, 18), { p: [2.66, 3.73, 1.03] });
  block(b, 'ink', [0.33, 1.3, 0.31], [3.64, 2.7, 1.03], 0.11, [0, 0, 0.72]);
  block(b, 'casing', [2.05, 0.31, 1.12], [-4.02, 1.1, 0.21], 0.14);
  block(b, 'pink', [1.85, 0.4, 1.04], [-4.02, 1.43, 0.21], 0.15);
  for (const z of [-0.12, 0.49]) block(b, 'casing', [1.71, 0.1, 0.11], [-4.02, 1.67, z], 0.043);
  block(b, 'ink', [5.37, 0.23, 0.45], [-1.12, 4.49, 0.5], 0.09);
  block(b, 'gold', [5.22, 0.075, 0.12], [-1.12, 4.51, 0.78], 0.031);
  block(b, 'metal', [0.49, 1.38, 0.48], [-3.72, 3.85, 0.5], 0.15);
  const group = exhibit(b, 'CRACKGATE CARE', 'PLEASE FOLD RESPONSIBLY', {
    w: 10.1, z: 2.07, y: 1.80, backing: 'casing', paper: '#ffedd8', foreground: '#4e1b3f', accent: '#a03169',
  });
  const strip = new THREE.Mesh(box(1, 0.49, 0.05, 0.019, 1), plastic(0xffdf78, 0.80));
  strip.position.set(-2.42, 3.32, 0.85);
  const carriageBuilder = new ModelBuilder();
  block(carriageBuilder, 'metal', [1.06, 0.53, 0.70], [0, 1.11, -0.21], 0.16);
  block(carriageBuilder, 'metal', [0.32, 0.93, 0.45], [0, 0.72, 0.02], 0.11);
  const carriage = model(carriageBuilder);
  const rollBuilder = new ModelBuilder();
  rollBuilder.add('gold', cyl(0.55, 0.55, 0.57, 18), { r: [Math.PI / 2, 0, 0] });
  rollBuilder.add('ink', torus(0.26, 0.107, 8, 18), { p: [0, 0, 0.306] });
  block(rollBuilder, 'casing', [0.15, 0.78, 0.14], [0, 0, 0.35], 0.045);
  const roll = model(rollBuilder);
  carriage.add(roll);
  group.add(strip, carriage);
  group.userData.animate = time => {
    const cycle = time % 4.25;
    const pass = Math.min(1, Math.max(0, (cycle - 0.38) / 1.6));
    const rewind = Math.min(1, Math.max(0, (cycle - 3.2) / 0.83));
    const stroke = Math.max(0.01, 4.1 * (pass - rewind));
    carriage.position.set(-2.42 + stroke, 3.37, 0.95 + rewind * 0.24);
    roll.rotation.z = -stroke / 0.55;
    strip.position.x = -2.42 + stroke / 2;
    strip.scale.x = stroke;
  };
  group.userData.animate(0);
  return group;
}

function ram() {
  const b = new ModelBuilder();
  caseBase(b, 12.4, 4.4, 'gold');
  b.add('ink', cyl(2.61, 2.61, 0.65, 24), { p: [-2.84, 2.79, -1.37], r: [Math.PI / 2, 0, 0] });
  b.add('gold', torus(2.46, 0.2, 8, 26), { p: [-2.84, 2.78, -0.93] });
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    b.add('metal', cyl(0.17, 0.17, 0.64, 8), { p: [-2.84 + 2.30 * Math.cos(a), 2.78 + 2.30 * Math.sin(a), -0.84], r: [Math.PI / 2, 0, 0] });
  }
  for (let i = 0; i < 3; i++) {
    const x = -2.5 + i * 2.5;
    const y = 2.62 + i * 0.61;
    const z = -i * 0.79 - 0.1;
    block(b, 'ink', [6.28, 1.78, 0.34], [x, y, z], 0.15);
    block(b, i % 2 === 0 ? 'lime' : 'cyan', [6.02, 1.37, 0.13], [x, y + 0.1, z + 0.18], 0.06);
    for (let chip = 0; chip < 4; chip++) block(b, 'dark', [1.14, 0.68, 0.2], [x - 2.06 + chip * 1.36, y + 0.16, z + 0.27], 0.07);
    for (let pin = 0; pin < 14; pin++) block(b, 'gold', [0.25, 0.33, 0.15], [x - 2.71 + pin * 0.415, y - 0.69, z + 0.19], 0.035);
  }
  for (const [x, h] of [[-3.77, 1.31], [0, 2], [4.6, 2.68]]) block(b, 'metal', [0.72, h, 0.85], [x, 0.82 + h / 2, -1.46], 0.14);
  return exhibit(b, 'RAM RESERVE', 'MORTGAGES AVAILABLE', {
    w: 12.3, h: 2.23, z: 2.33, y: 1.74, backing: 'gold', paper: '#20372e', foreground: '#ffe7a1', accent: '#b7ff9d',
  });
}

function accessories() {
  const b = new ModelBuilder();
  caseBase(b, 11.3, 4.3, 'gold');
  b.add('gold', lathe([[0, 0], [2.27, 0], [2.27, 0.22], [1.91, 0.39], [0.45, 0.42], [0, 0.49]], 24), { p: [-0.25, 0.87, 0.12], s: [1, 1, 0.69] });
  block(b, 'metal', [0.97, 3.27, 0.71], [-0.25, 2.71, -0.2], 0.27, [-0.13, 0, 0]);
  block(b, 'gold', [1.94, 1.09, 0.40], [-0.25, 4.23, 0.36], 0.21);
  for (const y of [3.95, 4.52]) for (const x of [-0.88, 0.38]) spherePart(b, 'ink', 0.08, [x, y, 0.59], [1, 1, 0.4]);
  for (const x of [-3.9, 3.9]) {
    b.add('gold', cyl(0.49, 0.49, 0.18, 14), { p: [x, 0.96, 0.77] });
    b.add('metal', cyl(0.065, 0.11, 2.15, 8), { p: [x, 2.01, 0.77] });
    spherePart(b, 'gold', 0.22, [x, 3.1, 0.77]);
  }
  line(b, 'pink', [[-3.9, 2.79, 0.77], [-2.3, 2.1, 1.46], [0, 1.98, 1.68], [2.3, 2.1, 1.46], [3.9, 2.79, 0.77]], 0.075);
  // The velvet rope protects a mount and empty air where the screen should be.
  return exhibit(b, 'THE $999 STAND', 'DISPLAY SOLD SEPARATELY', {
    w: 10.95, z: 2.28, y: 1.45, backing: 'gold', paper: '#5c192c', foreground: '#fff4d6', accent: '#ffcb77',
  });
}

/** The café's patented vented box is the expensive part of the meal. */
function pizza() {
  const b = new ModelBuilder();
  caseBase(b, 12.4, 4.6, 'gold');
  block(b, 'metal', [11.55, 0.19, 3.86], [0, 1.08, 0.05], 0.11);
  for (const x of [-4.45, -2.73]) {
    for (let boxNumber = 0; boxNumber < 3; boxNumber++) {
      b.add('casing', cyl(0.86, 0.92, 0.32, 24), { p: [x, 1.39 + boxNumber * 0.31, -0.54] });
      b.add('metal', cyl(0.95, 0.95, 0.055, 24), { p: [x, 1.51 + boxNumber * 0.31, -0.54] });
    }
  }
  const round = [Math.PI / 2, 0, 0];
  b.add('metal', cyl(2.34, 2.36, 0.51, 48), { p: [2.48, 3.57, -0.72], r: round });
  b.add('gold', cyl(2.16, 2.23, 0.34, 48), { p: [2.48, 3.57, -0.43], r: round });
  b.add('peach', cyl(1.94, 1.94, 0.06, 48), { p: [2.48, 3.57, -0.21], r: round });
  for (const [x, y, radius] of [[-0.97, 0.5, 0.29], [-0.55, -0.68, 0.33], [0.13, 1.03, 0.34], [0.62, 0.18, 0.3], [1.19, -0.72, 0.33], [0.24, -1.28, 0.31]]) {
    b.add('pink', cyl(radius, radius, 0.052, 18), { p: [2.48 + x, 3.57 + y, -0.156], r: round });
  }
  const group = exhibit(b, 'PIZZA IP', 'BOX SOLD SEPARATELY', {
    w: 10.65, h: 2.48, z: 2.31, y: 2.03, backing: 'metal', paper: '#4b2b28', foreground: '#fff0c7', accent: '#ffc683',
  });
  const lid = new ModelBuilder();
  lid.add('casing', cyl(2.34, 2.32, 0.34, 48), { p: [0, 0, 0], r: round });
  lid.add('metal', torus(2.17, 0.065, 8, 48), { p: [0, 0, 0.182] });
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    lid.add('ink', cyl(0.107, 0.107, 0.018, 12), { p: [1.3 * Math.sin(a), 1.3 * Math.cos(a), 0.178], r: round });
  }
  const top = model(lid);
  top.add(surfaceLabel('D774900', '', { w: 2.7, h: 0.7, pos: [0, 0, 0.194], paper: '#e5e9df', foreground: '#353639' }));
  group.add(top);
  group.userData.animate = time => {
    const opened = 0.46 + Math.sin(time * 1.17) * 0.43;
    top.position.set(1.14 - 3.42 * opened, 3.54 + 0.12 * opened, 0.44 + opened * 0.46);
    top.rotation.y = -opened * 0.39;
  };
  group.userData.animate(2.7);
  return group;
}

function bubble(b, color, x, y, z, sign) {
  block(b, color, [2.4, 1.42, 0.42], [x, y, z], 0.21, [0, 0, 0.13 * sign]);
  block(b, color, [0.44, 0.68, 0.42], [x - sign * 0.83, y - 0.64, z], 0.16, [0, 0, -0.48 * sign]);
  for (const dx of [-0.48, 0, 0.48]) spherePart(b, 'white', 0.12, [x + dx, y, z + 0.23]);
}

function bubbles() {
  const b = new ModelBuilder();
  caseBase(b, 11.6, 4.0);
  for (const [side, material] of [[-1, 'cyan'], [1, 'lime']]) {
    block(b, 'ink', [4.5, 4.51, 1.2], [side * 2.56, 3.1, -0.75], 0.28);
    block(b, material, [4.12, 0.24, 1.1], [side * 2.56, 4.84, -0.58], 0.10);
    block(b, 'metal', [0.38, 2.83, 0.52], [side * 0.4, 2.38, 0.4], 0.11);
  }
  const group = exhibit(b, 'GREEN ROOM', 'WAIT HERE FOREVER', {
    w: 11.5, h: 2.12, z: 2.12, y: 1.69, backing: 'metal', paper: '#1d344e', foreground: '#e6f6ff', accent: '#b6ff85',
  });
  const blue = new ModelBuilder();
  bubble(blue, 'cyan', 0, 0, 0, 1);
  const vip = model(blue);
  vip.position.set(-2.53, 3.47, 0.33);
  const green = new ModelBuilder();
  bubble(green, 'lime', 0, 0, 0, -1);
  const guest = model(green);
  guest.position.set(2.51, 3.55, 0.0);
  const barrier = new ModelBuilder();
  block(barrier, 'metal', [0.41, 1.78, 0.42], [-0.36, -0.8, 0], 0.09);
  block(barrier, 'pink', [3.33, 0.21, 0.21], [1.29, 0, 0], 0.07);
  for (const x of [0.35, 1.50, 2.65]) block(barrier, 'casing', [0.22, 0.24, 0.24], [x, 0, 0], 0.04);
  const blocked = model(barrier);
  blocked.position.set(0.63, 2.86, 1.25);
  group.add(vip, guest, blocked);
  group.userData.animate = time => {
    const attempt = time % 2.1;
    guest.position.z = 0.12 + 0.8 * Math.min(attempt / 1.05, (2.1 - attempt) / 0.49, 1);
    guest.position.y = 3.53 + 0.2 * Math.sin(time * 4.0);
    vip.position.z = 0.45 + 0.38 * Math.sin(time * 2.1);
  };
  return group;
}

/** A universal socket and the unnecessarily long chain that plugs into it. */
function dongles() {
  const b = new ModelBuilder();
  caseBase(b, 12.1, 4.5);
  block(b, 'metal', [9.8, 2.1, 1.22], [0.0, 3.61, -0.73], 0.38);
  block(b, 'ink', [6.9, 1.21, 0.29], [0.0, 3.65, -0.05], 0.14);
  block(b, 'casing', [5.1, 0.32, 0.36], [0, 3.65, 0.23], 0.13);
  line(b, 'white', [[0, 3.65, 0.2], [-0.79, 2.93, 1.1], [-2.63, 2.74, 1.2], [-4.78, 2.49, 1.23]], 0.17);
  line(b, 'white', [[0, 3.65, 0.2], [0.71, 2.8, 1.16], [2.55, 2.52, 1.23], [4.59, 2.47, 1.28]], 0.17);
  for (const [x, y, rot] of [[-4.31, 2.56, 0.09], [-2.83, 2.73, 0.19], [-1.46, 2.84, 0.08], [1.55, 2.66, -0.18], [2.96, 2.53, -0.11], [4.29, 2.48, -0.04]]) {
    block(b, 'casing', [1.05, 0.66, 0.62], [x, y, 1.19], 0.2, [0, 0, rot]);
    block(b, 'cyan', [0.09, 0.14, 0.08], [x - 0.24, y, 1.53], 0.025);
  }
  return exhibit(b, 'UNIVERSAL PORT', 'SIX DONGLES SOLD SEPARATELY', {
    w: 11.8, z: 2.36, backing: 'metal', paper: '#d9efe9', foreground: '#205149', accent: '#285a86',
  });
}

const exhibits = { jobs, grip, gatekeeper, euro, air, ive, repair, ram, accessories, pizza, bubbles, dongles };

export function appleParkExhibit(id) {
  const group = exhibits[id]();
  group.name = id;
  return group;
}

/** Place each exhibit off the track facing a point on the racing approach. */
export function decorateGags(ctx, placements, build = appleParkExhibit) {
  const { track, group, anim } = ctx;
  const ahead = {};
  const approach = {};
  const animated = [];
  for (const { gag, at, side, offset, look = 26, scale = 1, floor = null } of placements) {
    const i = track.indexAtCp(at);
    const s = i * track.ds;
    const edge = side > 0 ? track.hwL[i] : track.hwR[i];
    track.pointAt(s, side * (edge + offset), ahead);
    track.pointAt(s - look, 0, approach);
    const prop = build(gag);
    prop.position.set(ahead.x, ahead.y, ahead.z);
    prop.rotation.y = Math.atan2(approach.x - ahead.x, approach.z - ahead.z);
    prop.scale.setScalar(scale);
    if (floor != null && ahead.y - floor > 0.2) {
      const legs = new ModelBuilder();
      const height = (ahead.y - floor) / scale + 0.12;
      const radius = prop.userData.foundationRadius;
      const y = -height / 2 + 0.08;
      if (radius) {
        legs.add('casing', cyl(radius, radius + 0.12, height, 32), { p: [0, y, 0] });
      } else {
        for (const x of [-2.5, 2.5]) {
          block(legs, 'metal', [0.84, height, 0.78], [x, y, 0], 0.1);
        }
      }
      prop.add(model(legs));
    }
    group.add(prop);
    if (prop.userData.animate) animated.push(prop.userData.animate);
  }
  if (animated.length) anim.push((dt, time) => {
    for (const update of animated) update(time);
  });
}

/** A wrapped dongle cable for a slow-moving service obstacle. */
export function appleParkCable() {
  const b = new ModelBuilder();
  b.add('casing', torus(0.83, 0.17, 8, 24), { p: [0, 0.27, 0], r: [Math.PI / 2, 0, 0] });
  block(b, 'casing', [1.03, 0.68, 0.64], [0.56, 0.36, 0.62], 0.16, [0, 0.42, 0]);
  block(b, 'metal', [0.46, 0.35, 0.31], [-0.02, 0.36, 0.89], 0.09, [0, 0.42, 0]);
  block(b, 'cyan', [0.32, 0.13, 0.14], [0.53, 0.709, 0.62], 0.03);
  return model(b);
}
