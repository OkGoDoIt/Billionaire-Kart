/* The design gallery's product tests are full-size props, facing arrivals at +Z. */
import { CylinderGeometry, DoubleSide, ExtrudeGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Shape, SphereGeometry } from 'three';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, capsule, cyl, glow, plastic, sphere, torus, tube } from './build.js';

const materials = {
  white: plastic(0xf4f2e8, 0.56), silver: plastic(0xb9d0db, 0.34, 0.56),
  graphite: plastic(0x242b37, 0.45), black: plastic(0x080d1b, 0.35),
  amber: plastic(0xffb65b, 0.59), orange: plastic(0xec7633, 0.54),
  cookie: plastic(0xba814e, 0.87), chip: plastic(0x42231c, 0.89),
  magenta: plastic(0xda5389, 0.61),
  denim: plastic(0x355a93, 0.84), thread: plastic(0xf9d5a8, 0.79),
  beige: plastic(0xc9bc93, 0.62), brown: plastic(0x65493c, 0.79),
  chill: glow(0x829dfb, 1.02), heat: glow(0xff7462, 1.15), green: glow(0x7ce2a4, 1.03),
  lake: plastic(0x62c3e1, 0.48), red: plastic(0xf65862, 0.48),
  velvet: plastic(0x71263d, 0.92), gold: plastic(0xd8a94e, 0.32, 0.8),
  bondi: plastic(0x2f8fa3, 0.22, 0.05), bondiTop: plastic(0x8fc9d4, 0.3),
  braid: plastic(0x17181c, 0.85), aluminium: plastic(0xd9dee2, 0.25, 0.85),
};
const font = '"Arial Black", "Fredoka", Arial, sans-serif';
const tau = Math.PI * 2;

function block(builder, material, size, p, radius = 0.08, r) {
  builder.add(material, box(...size, radius, 1), { p, r });
}

function round(builder, material, p, s) {
  builder.add(material, sphere(1, 14, 10), { p, s });
}

function line(builder, material, points, radius) {
  builder.add(material, tube(points, radius, 16, 6));
}

function build(builder) { return builder.build(materials, { cast: false }); }

function panel(parent, name, p, w, h, draw, { cutout = false } = {}) {
  const texture = canvasTex(768, Math.ceil(768 * h / w), draw, { repeat: false });
  const mesh = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: texture, toneMapped: false, alphaTest: cutout ? 0.5 : 0 }));
  mesh.name = name;
  mesh.position.set(...p);
  parent.add(mesh);
  return mesh;
}

function label(parent, title, joke, p, w, h, { bg = '#142132', fg = '#fff9e8', accent = '#ffcf79' } = {}) {
  return panel(parent, title, p, w, h, (ctx, cw, ch) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, cw, ch * 0.045);
    fitText(ctx, title, cw * 0.5, ch * (joke ? 0.36 : 0.52), cw * 0.94, ch * (joke ? 0.52 : 0.88), 250, font, { fill: fg });
    if (joke) fitText(ctx, joke, cw * 0.5, ch * 0.76, cw * 0.94, ch * 0.38, 150, font, { fill: accent });
  });
}

function island(builder, w, d, { trim = 'graphite', base = 'silver' } = {}) {
  block(builder, base, [w, 0.4, d], [0, 0.22, 0], 0.19);
  block(builder, trim, [w - 0.14, 0.11, d - 0.22], [0, 0.457, 0], 0.045);
}

function crumb(builder, scale = 1) {
  const pieces = [
    [0, 0.72, 0, 0.80, 0.70, 0.71], [-0.34, 0.42, 0.21, 0.58, 0.41, 0.51],
    [0.46, 0.34, 0.02, 0.57, 0.40, 0.55], [0.31, 0.82, 0.21, 0.57, 0.47, 0.55],
    [-0.52, 0.80, -0.07, 0.49, 0.44, 0.55], [-0.20, 1.10, 0.14, 0.47, 0.48, 0.50],
  ];
  for (const [x, y, z, sx, sy, sz] of pieces) round(builder, 'cookie', [x * scale, y * scale, z * scale], [sx * scale, sy * scale, sz * scale]);
  for (const [x, y, z] of [[-0.42, 0.93, 0.58], [0.44, 0.80, 0.71], [0.14, 1.43, 0.15], [0.84, 0.48, -0.22], [-0.86, 0.65, 0.12], [0.39, 1.06, -0.57]]) {
    round(builder, 'chip', [x * scale, y * scale, z * scale], [0.22 * scale, 0.16 * scale, 0.16 * scale]);
  }
}

/** The test crumb has its own cart and can patrol the race as an obstacle. */
export function galleryCrumb() {
  const b = new ModelBuilder();
  block(b, 'graphite', [1.91, 0.24, 1.52], [0, 0.24, 0], 0.12);
  block(b, 'amber', [1.99, 0.12, 1.59], [0, 0.42, 0], 0.055);
  for (const x of [-0.64, 0.64]) for (const z of [-0.5, 0.5]) {
    b.add('black', cyl(0.15, 0.15, 0.17, 10), { p: [x, 0.16, z], r: [0, 0, Math.PI / 2] });
  }
  const crumbBuilder = new ModelBuilder();
  crumb(crumbBuilder, 1.04);
  const group = build(b);
  const sample = build(crumbBuilder);
  sample.position.y = 0.5;
  group.add(sample);
  return group;
}

function butterfly() {
  const b = new ModelBuilder();
  island(b, 11.3, 4.2, { trim: 'amber' });
  block(b, 'silver', [9.3, 1.37, 3.16], [0, 1.29, 0.12], 0.29, [0.40, 0, 0]);
  // Oversize the keys and the one empty socket. The crumb on the road is the missing key's replacement.
  for (const [row, count] of [6, 6, 5].entries()) {
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * 1.2;
      const y = 1.66 + row * 0.36;
      const z = 1.16 - row * 0.82;
      const missing = row === 1 && i === 2;
      block(b, missing ? 'orange' : 'black', [1.04, missing ? 0.133 : 0.43, 0.67], [x, y, z], 0.14, [0.40, 0, 0]);
      if (!missing) block(b, 'silver', [0.24, 0.035, 0.06], [x - 0.27, y + 0.195, z + 0.10], 0.015, [0.40, 0, 0]);
    }
  }
  block(b, 'silver', [10.0, 2.47, 0.48], [0, 3.84, -1.02], 0.24);
  block(b, 'black', [9.62, 2.10, 0.17], [0, 3.84, -0.74], 0.09);
  for (const x of [-5.13, 5.13]) {
    block(b, 'graphite', [0.46, 3.75, 0.46], [x, 2.37, -0.95], 0.1);
    b.add('amber', cyl(0.28, 0.33, 0.28, 12), { p: [x, 4.38, -0.95] });
    block(b, 'orange', [0.4, 0.1, 1.40], [x, 0.57, 1.15], 0.04);
  }
  const group = build(b);
  label(group, 'BUTTERFLY REPAIR', 'ONE CRUMB. ONE NEW LAPTOP.', [0, 3.84, -0.642], 9.48, 1.97, { bg: '#122132', accent: '#ffbe58' });
  label(group, 'EVERYYYY KEY PASSED', '', [0.6, 1.03, 2.14], 5.72, 0.49, { bg: '#f0ba54', fg: '#372411', accent: '#633218' });
  return group;
}

function silhouette(points, depth) {
  const shape = new Shape();
  shape.moveTo(...points[0]);
  for (const p of points.slice(1)) shape.lineTo(...p);
  shape.closePath();
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: false });
}

function bend() {
  const b = new ModelBuilder();
  island(b, 10.5, 4.6, { trim: 'denim' });
  // A giant jeans pocket is the jaws of the bending machine.
  const profile = [[-4.8, 1.2], [-4.56, 3.70], [-2.75, 4.50], [2.68, 4.50], [4.39, 3.58], [4.5, 1.2], [2.14, 0.55], [-2.2, 0.55]];
  b.add('denim', silhouette(profile, 0.5), { p: [0, 0, -1.1] });
  line(b, 'thread', [[-4.34, 3.66, -0.57], [-2.43, 4.18, -0.57], [2.27, 4.18, -0.57], [4.14, 3.47, -0.57]], 0.075);
  for (const x of [-4.3, 4.12]) {
    b.add('orange', cyl(0.17, 0.17, 0.093, 12), { p: [x, 3.53, -0.536], r: [Math.PI / 2, 0, 0] });
    block(b, 'silver', [0.45, 1.95, 0.68], [x * 0.9, 1.40, 0.32], 0.13);
  }
  const phone = [[-4.6, 2.75], [-2.8, 2.64], [-1.4, 2.43], [-0.36, 2.58], [1.16, 3.25], [2.94, 4.25], [3.68, 3.10], [1.51, 1.97], [0.26, 1.47], [-1.12, 1.23], [-3.11, 1.40], [-4.63, 1.53]];
  b.add('silver', silhouette(phone, 0.36), { p: [0, 0.46, 0.36] });
  b.add('black', silhouette(phone.map(([x, y]) => [x * 0.94, 2.52 + (y - 2.52) * 0.90]), 0.06), { p: [0, 0.46, 0.72] });
  b.add('lake', silhouette([[-3.59, 2.52], [-1.40, 2.32], [-0.36, 2.47], [1.13, 3.09], [2.48, 3.80], [2.99, 3.02], [1.47, 2.17], [0.22, 1.65], [-1.10, 1.45], [-3.60, 1.66]], 0.04), { p: [0, 0.46, 0.78] });
  b.add('silver', torus(0.18, 0.042, 6, 16), { p: [-4.01, 2.48, 0.85] });
  block(b, 'silver', [0.12, 0.36, 0.06], [2.92, 3.98, 0.85], 0.027, [0, 0, 0.54]);
  block(b, 'orange', [0.65, 2.15, 0.75], [-0.68, 1.49, 1.16], 0.13);
  block(b, 'silver', [1.42, 0.28, 1.18], [-0.67, 2.49, 1.14], 0.12);
  block(b, 'graphite', [9.88, 1.33, 0.19], [0, 1.36, 2.19], 0.075);
  const group = build(b);
  label(group, 'BENDGATE', 'YOU’RE SITTING ON IT WRONG.', [0, 1.55, 2.30], 9.7, 1.7, { bg: '#182e52', accent: '#ffcd84' });
  return group;
}

function beachball() {
  const b = new ModelBuilder();
  island(b, 11.2, 4.3, { trim: 'magenta' });
  block(b, 'silver', [10.5, 3.14, 0.59], [0, 2.39, -0.38], 0.2);
  block(b, 'graphite', [10.18, 2.88, 0.2], [0, 2.39, 0.01], 0.12);
  block(b, 'white', [9.87, 2.61, 0.09], [0, 2.4, 0.15], 0.04);
  for (const [x, color] of [[-4.68, 'red'], [-4.39, 'amber'], [-4.1, 'green']]) {
    b.add(color, cyl(0.085, 0.085, 0.08, 12), { p: [x, 3.47, 0.228], r: [Math.PI / 2, 0, 0] });
  }
  block(b, 'magenta', [3.52, 0.73, 0.20], [2.52, 1.72, 0.22], 0.25);
  block(b, 'graphite', [3.57, 0.30, 0.15], [-2.63, 1.73, 0.22], 0.1);
  block(b, 'lake', [3.33, 0.21, 0.10], [-2.71, 1.73, 0.287], 0.075);
  block(b, 'silver', [0.38, 1.35, 0.25], [-3.1, 4.07, -0.36], 0.065);
  b.add('graphite', cyl(1.15, 1.15, 0.25, 26), { p: [-3.1, 4.59, -0.02], r: [Math.PI / 2, 0, 0] });
  const group = build(b);
  label(group, 'KART NOT RESPONDING', 'MACOS ESTIMATE: ONE LAP REMAINING', [1.04, 2.92, 0.213], 8.4, 1.55, { bg: '#eee9f4', fg: '#232037', accent: '#753369' });
  label(group, 'FORCE QUIT RACE', '', [2.52, 1.74, 0.334], 3.29, 0.49, { bg: '#b32972', fg: '#fff4f3', accent: '#dd5489' });
  label(group, '99% SINCE TUESDAY', '', [-2.63, 2.08, 0.213], 3.52, 0.29, { bg: '#f4f1f6', fg: '#2d3b61', accent: '#b094bc' });
  const wheel = panel(group, 'Spinning wait cursor', [-3.10, 4.59, 0.12], 2.40, 2.40, (ctx, w, h) => {
    const r = w * 0.459;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, tau);
    ctx.clip();
    const colors = ['#fc7476', '#fa9b47', '#ffca4a', '#82d46b', '#4ec8e9', '#a783d8'];
    for (const color of colors) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(r * 0.44, -r * 0.42, r, 0);
      ctx.arc(0, 0, r, 0, tau / colors.length);
      ctx.quadraticCurveTo(r * 0.1, r * 0.4, 0, 0);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.rotate(tau / colors.length);
    }
    const light = ctx.createRadialGradient(-r * 0.28, -r * 0.32, 0, 0, 0, r);
    light.addColorStop(0, '#ffffff8c');
    light.addColorStop(0.63, '#ffffff00');
    light.addColorStop(1, '#26334aac');
    ctx.fillStyle = light;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }, { cutout: true });
  group.userData.animate = time => { wheel.rotation.z = -time * 2.7; };
  return group;
}

function thermal() {
  const b = new ModelBuilder();
  island(b, 11.4, 4.4, { trim: 'brown', base: 'beige' });
  // Beige Apple III chassis, a sloped keyboard, and dark vent slots along the console.
  block(b, 'beige', [6.5, 2.08, 2.76], [-1.88, 1.53, 0.0], 0.17);
  block(b, 'brown', [6.24, 0.2, 2.5], [-1.88, 0.62, 0.0], 0.04);
  block(b, 'beige', [5.5, 0.56, 1.3], [-1.89, 1.49, 1.49], 0.11, [-0.14, 0, 0]);
  for (const x of [-4.25, -3.41, -2.57, -1.73, -0.89, -0.05, 0.79]) {
    for (const row of [0, 1]) block(b, 'brown', [0.67, 0.11, 0.27], [x, 1.84 - row * 0.065, 1.3 + row * 0.34], 0.035);
  }
  block(b, 'beige', [5.06, 2.54, 1.82], [-1.94, 3.56, -0.40], 0.21);
  block(b, 'brown', [4.42, 1.92, 0.23], [-1.94, 3.56, 0.55], 0.11);
  block(b, 'black', [4.0, 1.58, 0.14], [-1.94, 3.56, 0.69], 0.065);
  for (const x of [-3.98, -3.4, -2.82, -2.24, -1.66, -1.08, -0.5, 0.08]) {
    block(b, 'heat', [0.30, 0.19, 0.11], [x, 2.26, 1.40], 0.033);
  }
  // An industrial duct and a big fan try to make air happen from the outside.
  line(b, 'silver', [[0.73, 3.03, -0.62], [1.99, 3.34, -0.56], [2.40, 4.05, -0.48], [3.7, 4.3, -0.41]], 0.41);
  block(b, 'graphite', [2.61, 2.61, 0.44], [3.62, 2.68, 0.14], 0.27);
  b.add('chill', torus(1.03, 0.08, 8, 24), { p: [3.62, 2.68, 0.4] });
  block(b, 'orange', [2.39, 0.44, 0.77], [3.62, 1.10, 0.81], 0.13);
  const blades = new ModelBuilder();
  for (let i = 0; i < 5; i++) {
    const a = i * tau / 5;
    blades.add('silver', sphere(1, 14, 10), { p: [Math.cos(a) * 0.51, Math.sin(a) * 0.51, 0], s: [0.48, 0.20, 0.13], r: [0, 0, a + 0.32] });
  }
  blades.add('beige', cyl(0.28, 0.28, 0.23, 12), { r: [Math.PI / 2, 0, 0] });
  const rotor = build(blades);
  rotor.position.set(3.62, 2.68, 0.46);
  const group = build(b);
  group.add(rotor);
  label(group, 'APPLE III', 'ALL KEYS ARE HOTKEYS.', [-1.94, 3.56, 0.768], 3.85, 1.44, { bg: '#081a14', fg: '#a1fdb7', accent: '#60da89' });
  label(group, 'FAN SOLD SEPARATELY', '', [3.63, 1.11, 1.212], 2.23, 0.32, { bg: '#f38955', fg: '#451e20', accent: '#ffbe6d' });
  group.userData.animate = time => { rotor.rotation.z = time * 12.5; };
  return group;
}

function maps() {
  const b = new ModelBuilder();
  island(b, 11.1, 4.72, { trim: 'lake' });
  const mapPin = new Shape();
  mapPin.moveTo(0, -1.55);
  mapPin.bezierCurveTo(-0.32, -1.02, -1.19, -0.42, -1.25, 0.38);
  mapPin.bezierCurveTo(-1.25, 2.0, 1.27, 2.0, 1.27, 0.38);
  mapPin.bezierCurveTo(1.19, -0.42, 0.32, -1.02, 0, -1.55);
  b.add('red', new ExtrudeGeometry(mapPin, { depth: 0.37, bevelEnabled: true, bevelSize: 0.13, bevelThickness: 0.12, bevelSegments: 1, curveSegments: 8 }), { p: [-3.74, 1.6, 1.38], s: 0.70 });
  b.add('white', cyl(0.32, 0.32, 0.08, 22), { p: [-3.74, 1.96, 1.698], r: [Math.PI / 2, 0, 0] });
  block(b, 'graphite', [11.16, 2.96, 0.46], [0, 3.64, 0.16], 0.19);
  for (const x of [-4.45, 4.45]) block(b, 'graphite', [0.31, 2.1, 0.34], [x, 1.45, 0.15], 0.07);
  block(b, 'graphite', [5.13, 0.49, 1.18], [1.15, 0.725, 1.12], 0.14);
  // The route crosses a plane. A bright fuselage and wings make the wrong destination legible on approach.
  round(b, 'white', [1.54, 1.57, 0.96], [3.06, 0.40, 0.40]);
  b.add('lake', silhouette([[-1.77, 0], [-1.24, 0.85], [-0.65, 0.92], [-0.30, 0.06]], 0.092), { p: [-0.66, 1.62, 0.88] });
  b.add('silver', silhouette([[-0.38, 0.26], [0.72, -0.41], [2.04, -0.42], [0.98, 0.21]], 0.11), { p: [0.71, 1.35, 1.38] });
  for (const [x, z] of [[-0.9, 0.84], [2.86, 0.93]]) {
    b.add('black', cyl(0.24, 0.24, 0.18, 11), { p: [x, 1.15, z], r: [Math.PI / 2, 0, 0] });
  }
  for (let x = -0.49; x <= 3.1; x += 0.52) round(b, 'graphite', [x, 1.65, 1.35], [0.12, 0.074, 0.04]);
  for (const x of [-4.3, -2.9, -1.5, -0.10, 1.30, 2.70, 4.10]) block(b, 'chill', [0.15, 0.11, 0.15], [x, 0.62, 2.19], 0.033);
  const group = build(b);
  label(group, 'YOU HAVE ARRIVED', 'SIR, THIS IS A TAXIWAY.', [0, 3.64, 0.406], 10.85, 2.72, { bg: '#123458', accent: '#9ee2f1' });
  return group;
}

/** Airport-style dash marks turn part of the gallery into a test taxiway. */
export function appleParkMapsRoad(ctx) {
  const { track, group, THREE } = ctx;
  const paint = new ModelBuilder();
  const s0 = track.sAtCp(36.94);
  const s1 = track.sAtCp(37.22);
  const runway = canvasTex(448, 192, (g, w, h) => {
    g.fillStyle = '#223a57';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#f8f1db';
    for (const x of [15, w - 29]) g.fillRect(x, 12, 14, h - 24);
    fitText(g, 'TAXIWAY B', w / 2, h / 2, w - 74, h - 40, 67, font, { fill: '#ffca6d' });
  }, { repeat: false });
  const stencil = new THREE.Mesh(new PlaneGeometry(5.6, 2.4), new MeshBasicMaterial({ map: runway, toneMapped: false }));
  const s = s0 + 1.1;
  const station = Math.round(s / track.ds);
  track.pointAt(s, -4.1, stencil.position, 0.055);
  stencil.rotation.y = track.yawAt(s) + Math.PI;
  stencil.rotateX(-Math.PI / 2 + Math.asin(track.ty[station]));
  stencil.rotateY(-track.bank[station]);   // follow the bank so the left edge stays above the road
  group.add(stencil);
  for (let at = s0 + 5.8; at < s1; at += 4.8) {
    for (const lat of [-6.35, -1.85]) {
      const p = track.pointAt(at, lat, {}, 0.049);
      block(paint, 'amber', [0.245, 0.026, 2.92], [p.x, p.y, p.z], 0.009,
        [-Math.atan2(track.ty[Math.round(at / track.ds)], 1), track.yawAt(at), 0]);
    }
  }
  group.add(build(paint));
}

function escape() {
  const b = new ModelBuilder();
  island(b, 11.35, 4.0, { trim: 'graphite' });
  block(b, 'silver', [10.4, 4.15, 0.73], [0, 2.51, -0.70], 0.26);
  block(b, 'black', [9.94, 0.96, 0.18], [0, 3.83, -0.28], 0.14);
  // The empty key socket acts as a sealed office door, with the physical key on a relic stand.
  block(b, 'black', [3.65, 2.78, 0.32], [-2.63, 1.84, -0.20], 0.12);
  block(b, 'graphite', [3.10, 2.46, 0.34], [-2.63, 1.76, 0.03], 0.13);
  block(b, 'red', [1.95, 0.112, 0.105], [-2.63, 1.72, 0.248], 0.035);
  block(b, 'graphite', [2.55, 1.03, 2.19], [2.52, 0.94, 0.61], 0.14);
  block(b, 'silver', [3.02, 1.5, 1.28], [2.52, 2.24, 0.66], 0.25, [-0.17, 0, 0.11]);
  block(b, 'white', [2.84, 1.31, 0.15], [2.49, 2.12, 1.342], 0.06, [-0.17, 0, 0.11]);
  const group = build(b);
  panel(group, 'Touch Bar', [0, 3.83, -0.182], 9.74, 0.79, (ctx, w, h) => {
    ctx.fillStyle = '#171b2d';
    ctx.fillRect(0, 0, w, h);
    fitText(ctx, 'NO ESCAPE', w * 0.27, h * 0.52, w * 0.49, h * 0.84, 180, font, { fill: '#ff838e' });
    const faces = ['☺', '♥', '☀', '♪'];
    for (const [i, face] of faces.entries()) {
      const x = w * (0.57 + i * 0.105);
      ctx.fillStyle = ['#6b4b9e', '#7b3764', '#a9723a', '#376ca9'][i];
      ctx.fillRect(x - w * 0.043, 4, w * 0.085, h - 8);
      fitText(ctx, face, x, h * 0.51, w * 0.08, h * 0.80, 140, 'Arial, sans-serif', { fill: '#fff0e0' });
    }
  });
  label(group, 'E M O J I  O N L Y', '', [-2.63, 2.42, 0.207], 2.59, 0.44, { bg: '#232338', accent: '#dc90bd' });
  const key = label(group, 'esc', '', [2.50, 2.16, 1.438], 2.68, 1.11, { bg: '#f1e9e4', fg: '#252a39', accent: '#da9eb8' });
  key.rotation.set(-0.17, 0, 0.11);
  label(group, 'BACK BY POPULAR DEMAND', '', [2.52, 0.91, 1.72], 2.31, 0.45, { bg: '#292834', accent: '#ef9cc1' });
  return group;
}

function pippin() {
  const b = new ModelBuilder();
  island(b, 10.8, 5.1, { trim: 'denim', base: 'graphite' });
  block(b, 'graphite', [8.94, 3.33, 2.34], [0, 2.47, -1.22], 0.31);
  block(b, 'beige', [5.33, 1.05, 2.8], [0, 0.98, -0.69], 0.25);
  block(b, 'black', [2.97, 0.18, 0.1], [0, 1.01, 0.73], 0.06);
  block(b, 'green', [0.16, 0.1, 0.1], [1.88, 0.98, 0.74], 0.035);
  for (const x of [-2.63, 2.63]) {
    const color = x < 0 ? 'denim' : 'magenta';
    block(b, color, [2.17, 0.48, 1.78], [x, 0.88, 1.23], 0.21);
    block(b, color, [2.17, 1.29, 0.32], [x, 1.42, 2.03], 0.17, [0.15, 0, 0]);
    block(b, 'black', [1.46, 0.34, 1.16], [x, 0.61, 1.3], 0.14);
    line(b, 'graphite', [[x, 1.16, 1.19], [x * 0.83, 0.62, 0.76], [x * 0.47, 0.57, 0.02], [x * 0.34, 0.91, 0.85]], 0.055);
    line(b, 'white', [[x - 0.58, 0.99, 0.82], [x - 0.32, 1.13, 1.28], [x + 0.37, 1.13, 1.28], [x + 0.58, 0.97, 0.82]], 0.19);
  }
  const group = build(b);
  label(group, 'PIPPIN MATCHMAKING', 'PLAYER 2 LAST SEEN IN 1996', [0, 3.07, 0.014], 6.83, 1.79, { bg: '#19245c', accent: '#d1b5fc' });
  const status = new ModelBuilder();
  for (let i = 0; i < 7; i++) {
    const angle = i * Math.PI * 2 / 8;
    round(status, i < 4 ? 'chill' : 'silver', [0.54 * Math.cos(angle), 0.54 * Math.sin(angle), 0], [0.09, 0.14, 0.08]);
  }
  const wheel = build(status);
  wheel.position.set(3.83, 3.05, 0.012);
  group.add(wheel);
  group.userData.animate = time => { wheel.rotation.z = -time * 1.9; };
  return group;
}

function lisa() {
  const b = new ModelBuilder();
  island(b, 10.2, 4.64, { trim: 'beige', base: 'brown' });
  block(b, 'beige', [5.75, 3.57, 2.96], [-1.5, 2.46, -0.62], 0.44);
  block(b, 'brown', [3.38, 2.32, 0.18], [-2.36, 2.75, 0.89], 0.29);
  block(b, 'graphite', [2.97, 1.95, 0.18], [-2.36, 2.75, 1.011], 0.25);
  for (const y of [2.27, 3.2]) {
    block(b, 'black', [1.24, 0.1, 0.08], [0.6, y, 0.88], 0.04);
    block(b, 'brown', [0.68, 0.32, 0.09], [0.83, y - 0.27, 0.88], 0.11);
  }
  block(b, 'beige', [4.51, 0.34, 1.45], [-1.73, 0.75, 1.36], 0.16, [-0.11, 0, 0]);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 12; x++) block(b, 'white', [0.26, 0.08, 0.19], [-3.49 + x * 0.32, 0.97 + y * 0.03, 1.11 + y * 0.22], 0.021);
  }
  block(b, 'beige', [1.01, 0.44, 1.17], [2.37, 0.77, 1.43], 0.19);
  block(b, 'white', [0.68, 0.12, 0.38], [2.37, 1.014, 1.64], 0.07);
  block(b, 'beige', [2.92, 0.76, 2.86], [2.67, 1.07, -0.92], 0.2);
  block(b, 'brown', [2.26, 0.12, 0.11], [2.65, 1.18, 0.57], 0.052);
  block(b, 'brown', [4.43, 2.78, 0.2], [2.84, 2.89, 1.08], 0.11);
  for (const x of [1.74, 3.88]) block(b, 'brown', [0.24, 0.48, 0.8], [x, 1.52, 0.74], 0.06);
  const group = build(b);
  label(group, 'LISA', 'ONE MEGABYTE', [-2.36, 2.75, 1.109], 2.73, 1.66, { bg: '#164950', accent: '#a9f0bc' });
  label(group, '$9,995', 'MOUSE INCLUDED', [2.84, 2.89, 1.2], 4.25, 2.63, { bg: '#422c38', accent: '#ffe6a0' });
  return group;
}

function thunderbolt() {
  const b = new ModelBuilder();
  island(b, 10.6, 4.4, { trim: 'graphite', base: 'silver' });
  // A museum plinth, a velvet cushion, and the crown jewel: a cable.
  // The plinth runs 3.3 m deep, so the whole glass dome has a footing.
  block(b, 'graphite', [3.1, 0.92, 3.3], [0, 0.91, 0.1], 0.07);
  block(b, 'gold', [3.26, 0.09, 3.46], [0, 1.4, 0.1], 0.04);
  b.add('velvet', cyl(1.04, 1.14, 0.3, 24), { p: [0, 1.6, 0.1] });
  // Three metres of black braid, turned toward the gallery like a royal rope.
  for (const [i, r] of [0.97, 0.73, 0.5].entries()) {
    b.add('braid', torus(r, 0.123, 10, 36), { p: [0, 2.7, 0.11 + i * 0.08], r: [0.32, 0, 0] });
  }
  // One end rears up out of the coil in a broad sweep, and the giant
  // connector turns its port to face the kart: a wide flat shell, the
  // dark mouth of the port, and the tongue inside it. It reads as a
  // plug at speed, not a microphone.
  line(b, 'braid', [[0.64, 2.99, 0.2], [0.36, 3.29, 0.28], [0.08, 3.45, 0.38]], 0.13);
  b.add('black', cyl(0.15, 0.21, 0.5, 16), { p: [0.08, 3.58, 0.52], r: [1.15, 0, 0] });
  block(b, 'aluminium', [1.08, 0.5, 1.05], [0.08, 3.68, 0.95], 0.2);
  block(b, 'aluminium', [0.92, 0.38, 0.05], [0.08, 3.68, 1.49], 0.02);
  block(b, 'graphite', [0.74, 0.26, 0.05], [0.08, 3.68, 1.52], 0.02);
  block(b, 'silver', [0.46, 0.09, 0.05], [0.08, 3.68, 1.545], 0.02);
  // The other end drapes over the cushion's front edge, presented too.
  line(b, 'braid', [[0.23, 1.83, 0.36], [0.32, 1.75, 0.65], [0.42, 1.67, 0.85]], 0.1);
  block(b, 'aluminium', [0.4, 0.16, 0.78], [0.42, 1.62, 0.98], 0.07, [-0.35, 0.1, 0]);
  block(b, 'graphite', [0.26, 0.09, 0.1], [0.44, 1.48, 1.4], 0.04, [-0.35, 0.1, 0]);
  // Two concierge arms in black sleeves present it, palms up, white gloves.
  for (const side of [-1, 1]) {
    line(b, 'black', [[side * 3.35, 0.48, -0.55], [side * 2.95, 1.1, -0.2], [side * 2.45, 1.66, 0.16]], 0.21);
    b.add('white', cyl(0.26, 0.29, 0.34, 14), { p: [side * 2.5, 1.58, 0.1], r: [0.95, 0, side * 0.42] });
    round(b, 'white', [side * 2.28, 1.86, 0.3], [0.37, 0.13, 0.47]);
    for (let f = 0; f < 4; f++) {
      b.add('white', capsule(0.062, 0.2, 4, 8), { p: [side * 2.28 + (f - 1.5) * 0.155, 1.9, 0.72], r: [1.25, 0, 0] });
    }
    b.add('white', capsule(0.06, 0.16, 4, 8), { p: [side * 1.95, 1.88, 0.52], r: [1.1, 0, side * 0.7] });
  }
  b.add('gold', torus(1.5, 0.05, 8, 36), { p: [0, 1.42, 0.1], r: [Math.PI / 2, 0, 0] });
  round(b, 'gold', [0, 5.86, 0.1], [0.1, 0.1, 0.1]);
  // The price has its own pedestal beside the dome, clear of the cable silhouette.
  block(b, 'graphite', [2.0, 0.22, 1.5], [3.02, 0.57, 0.8], 0.1);
  block(b, 'gold', [0.25, 1.83, 0.28], [3.02, 1.56, 0.78], 0.06);
  block(b, 'graphite', [4.54, 2.51, 0.22], [3.02, 3.43, 0.8], 0.11);
  const group = build(b);
  // The dome is a real mesh, not builder geometry: faint and see-through,
  // so the coil and connector stay visible through it from the racing line.
  const glass = new MeshStandardMaterial({
    color: 0xd8eef7, transparent: true, opacity: 0.15, roughness: 0.08, metalness: 0, depthWrite: false, side: DoubleSide,
  });
  const dome = new Mesh(new CylinderGeometry(1.5, 1.5, 2.9, 28, 1, true), glass);
  dome.position.set(0, 2.85, 0.1);
  const cap = new Mesh(new SphereGeometry(1.5, 28, 14, 0, tau, 0, Math.PI / 2), glass);
  cap.position.set(0, 4.3, 0.1);
  group.add(dome, cap);
  label(group, '$159', 'A CABLE', [3.02, 3.43, 0.93], 4.38, 2.4, { bg: '#382324', fg: '#fff2c9', accent: '#ffe283' });
  label(group, 'CABLE: $159', 'COILS WITHOUT TANGLING', [0, 0.92, 1.765], 2.9, 0.66, { bg: '#2a2118', fg: '#f7e8c8', accent: '#d8a94e' });
  return group;
}

function puck() {
  const b = new ModelBuilder();
  island(b, 10.6, 4.6, { trim: 'graphite', base: 'silver' });
  // A raised display plinth and a giant desk mat, and on it the
  // roundest mouse Apple ever shipped, lifted to be the big shape.
  block(b, 'graphite', [8.2, 0.55, 3.9], [0, 0.725, 0.25], 0.07);
  block(b, 'graphite', [7.8, 0.16, 3.5], [0, 1.08, 0.25], 0.07);
  // The puck in Bondi blue (the 1998 iMac mouse, M4848: 75 mm across,
  // a single button): base shell, the seam where the button top meets
  // it, the lighter button top, and the little divot Apple added once
  // nobody could tell which way it pointed.
  b.add('bondi', cyl(1.87, 1.94, 0.41, 30), { p: [-0.7, 1.36, 0.25] });
  b.add('graphite', torus(1.90, 0.045, 8, 40), { p: [-0.7, 1.53, 0.25], r: [Math.PI / 2, 0, 0] });
  b.add('bondiTop', cyl(1.73, 1.81, 0.32, 30), { p: [-0.7, 1.71, 0.25] });
  round(b, 'bondiTop', [-0.7, 1.85, 0.25], [1.58, 0.26, 1.58]);
  round(b, 'white', [-1.62, 1.88, -0.68], [0.17, 0.07, 0.17]);
  // Its white cord leaves the front and drapes over the mat, and still
  // ends in a coil: the puck rotated in every hand it ever met,
  // exactly as it did in 1998.
  line(b, 'white', [[-0.7, 1.50, 2.12], [-0.48, 1.44, 2.26], [-0.1, 1.21, 2.04], [0.42, 1.19, 1.62], [0.96, 1.19, 0.98]], 0.085);
  b.add('white', torus(0.4, 0.07, 8, 28), { p: [1.3, 1.19, 0.75], r: [Math.PI / 2, 0, 0] });
  block(b, 'silver', [0.36, 0.17, 0.52], [1.95, 1.24, 1.05], 0.05, [0, 0.5, 0]);
  // A miniature hockey stick leans on the mat, in case of overtime.
  block(b, 'brown', [0.09, 2.6, 0.05], [3.35, 2.27, 1.55], 0.03, [0, 0, 0.34]);
  block(b, 'black', [0.1, 0.3, 0.9], [3.76, 1.17, 1.78], 0.03, [0, -0.5, 0]);
  block(b, 'black', [0.11, 0.34, 0.07], [2.92, 3.41, 1.55], 0.03, [0, 0, 0.34]);
  // The banner stands behind the raised puck, so the mouse is the big
  // shape in front of its own sign instead of hidden behind it.
  for (const x of [-4.4, 4.4]) block(b, 'graphite', [0.24, 3.75, 0.24], [x, 2.25, -1.98], 0.06);
  block(b, 'graphite', [9.9, 2.57, 0.19], [0, 4.43, -1.98], 0.075);
  const group = build(b);
  label(group, 'THE PUCK', 'IT ROTATED. YOU ADAPTED.', [0, 4.43, -1.86], 9.7, 2.38, { bg: '#0d3038', fg: '#eafcff', accent: '#7ce2a4' });
  return group;
}

const exhibits = { butterfly, bend, beachball, thermal, maps, escape, pippin, lisa, thunderbolt, puck };

export function appleParkGalleryParody(kind) {
  const group = exhibits[kind]();
  group.name = kind;
  return group;
}
