/* Cupertino's research exhibits stand at y=0 and face the arriving kart (+Z). */
import * as THREE from 'three';
import { mod } from '../core/util.js';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cone, cyl, glow, plastic, sphere, torus, tube } from './build.js';

const mats = {
  porcelain: plastic(0xeff3ef, 0.5), aluminum: plastic(0xadcad2, 0.34, 0.52),
  edge: plastic(0x335863, 0.54, 0.24), black: plastic(0x17202d, 0.58),
  glass: plastic(0x2d3867, 0.22, 0.68), sky: plastic(0x54afd6, 0.35, 0.36),
  rose: plastic(0xf97788, 0.44), orange: plastic(0xfbb44c, 0.44),
  aqua: glow(0x65eed5, 1.16), amber: glow(0xffc464, 1.17), red: glow(0xf95369, 1.05),
  violet: glow(0xa87cff, 1.29), cyan: glow(0x4de0ff, 1.28),
  navy: plastic(0x355589, 0.62), leaf: plastic(0x5e973b, 0.92), pine: plastic(0x315733, 0.9),
  paper: plastic(0xf8f2d9, 0.85), folder: plastic(0xeec388, 0.74),
};
const font = '"Arial Black", "Fredoka", Arial, sans-serif';

function block(b, material, size, p, radius = 0.08, r) {
  b.add(material, box(...size, radius, 1), { p, r });
}

function round(b, material, p, s) {
  b.add(material, sphere(1, 24, 12), { p, s });
}

function cable(b, material, points, radius) {
  b.add(material, tube(points, radius, 22, 7));
}

function solid(b) {
  return b.build(mats, { cast: false });
}

function bench(b, w, d, trim = 'aqua') {
  block(b, 'porcelain', [w, 0.66, d], [0, 0.33, 0], 0.21);
  block(b, 'aluminum', [w - 0.36, 0.13, d - 0.28], [0, 0.70, 0], 0.055);
  block(b, trim, [w - 0.58, 0.06, 0.08], [0, 0.36, d / 2 + 0.03], 0.027);
}

function display(group, heading, joke, [x, y, z], width, height, accent = '#76efd9') {
  const texture = canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#11242d';
    g.fillRect(0, 0, w, h);
    g.fillStyle = accent;
    g.fillRect(0, 0, w, 12);
    fitText(g, heading, w / 2, 96, w - 58, 126, 112, font);
    fitText(g, joke, w / 2, 190, w - 58, 75, 62, font, { fill: accent });
  }, { repeat: false });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  sign.position.set(x, y, z);
  sign.name = heading;
  group.add(sign);
}

function vision() {
  const b = new ModelBuilder();
  block(b, 'edge', [12.4, 0.5, 4.5], [0, 0.25, 0], 0.24);
  block(b, 'navy', [11.75, 0.14, 4.17], [0, 0.51, 0], 0.06);
  for (const x of [-4.25, -1.55, 1.15, 3.85]) {
    block(b, 'aluminum', [2.27, 0.045, 0.11], [x, 0.58, 1.48], 0.02);
  }

  // A showroom mannequin reaches into a virtual space and trails its very physical battery.
  cable(b, 'navy', [[-1.54, 2.04, -0.06], [-1.78, 1.27, 0.18], [-2.22, 0.82, 0.85]], 0.24);
  cable(b, 'navy', [[-1.22, 2.08, -0.21], [-0.81, 1.22, -0.42], [-0.47, 0.82, -0.85]], 0.24);
  block(b, 'porcelain', [0.57, 0.34, 1.02], [-2.18, 0.74, 0.98], 0.13, [0, -0.39, 0]);
  block(b, 'porcelain', [0.57, 0.34, 1.02], [-0.52, 0.74, -0.72], 0.13, [0, 0.23, 0]);
  round(b, 'navy', [-1.42, 2.57, -0.12], [0.82, 1.04, 0.48]);
  round(b, 'porcelain', [-1.47, 3.77, -0.08], [0.95, 1.02, 0.73]);
  cable(b, 'navy', [[-2.08, 2.89, 0], [-2.72, 2.69, 0.74], [-3.08, 3.12, 1.18]], 0.22);
  cable(b, 'navy', [[-0.75, 2.93, -0.12], [-0.22, 2.43, 0.09], [0.31, 2.48, 0.73]], 0.22);
  round(b, 'porcelain', [-3.11, 3.17, 1.21], [0.23, 0.22, 0.18]);
  round(b, 'porcelain', [0.37, 2.49, 0.77], [0.21, 0.20, 0.22]);
  cable(b, 'porcelain', [[-3.15, 3.23, 1.25], [-3.28, 3.48, 1.26], [-3.37, 3.54, 1.26]], 0.06);

  b.add('black', torus(1.04, 0.12, 7, 24), {
    p: [-1.48, 4.07, -0.13], r: [Math.PI / 2, 0, 0], s: [1.13, 0.75, 1.39],
  });
  round(b, 'aluminum', [-1.49, 4.07, 0.46], [1.52, 0.59, 0.49]);
  round(b, 'glass', [-1.49, 4.05, 0.73], [1.41, 0.51, 0.38]);
  for (const dx of [-0.94, -0.57, 0.57, 0.94]) {
    round(b, 'sky', [-1.49 + dx, 3.92, 0.73 + 0.37 * Math.sqrt(1 - (dx / 1.38) ** 2)], [0.058, 0.045, 0.035]);
  }
  b.add('aluminum', cyl(0.14, 0.14, 0.15, 12), { p: [-0.45, 4.44, 0.57] });

  // The separate battery gets moving-cart wheels and a carry handle the size of the mannequin's feet.
  block(b, 'aluminum', [3.06, 2.75, 1.14], [3.34, 1.99, 0.40], 0.24, [0, -0.13, -0.09]);
  block(b, 'black', [2.40, 1.51, 0.10], [3.36, 2.18, 1.02], 0.12, [0, -0.13, -0.09]);
  for (let index = 0; index < 4; index++) block(b, 'aqua', [0.36, 0.79, 0.12], [2.56 + index * 0.49, 2.16 - index * 0.043, 1.15]);
  cable(b, 'black', [[2.82, 3.31, 0.38], [2.73, 3.68, 0.38], [3.77, 3.72, 0.38], [3.95, 3.30, 0.41]], 0.095);
  for (const x of [2.29, 4.36]) {
    b.add('black', cyl(0.31, 0.31, 0.18, 14), { p: [x, 0.67, 0.25], r: [Math.PI / 2, 0, 0] });
  }
  cable(b, 'black', [[-0.02, 4.02, 0.18], [0.74, 3.47, 0.89], [0.68, 2.15, 1.31],
    [1.68, 1.02, 1.61], [2.34, 1.20, 1.41], [2.07, 2.11, 0.81]], 0.14);

  const panes = new ModelBuilder();
  for (const [x, y, w, h] of [[-4.47, 3.67, 1.54, 1.62], [-5.24, 3.32, 0.94, 1.08]]) {
    block(panes, 'navy', [w, h, 0.11], [x, y, 0.46], 0.13, [0, 0.33, -0.05]);
    block(panes, 'cyan', [w * 0.61, 0.075, 0.12], [x, y + h * 0.28, 0.53]);
    block(panes, 'aqua', [w * 0.46, 0.075, 0.12], [x, y + h * 0.13, 0.53]);
    round(panes, 'violet', [x - 0.13, y - h * 0.17, 0.55], [w * 0.21, h * 0.16, 0.05]);
  }
  const hud = solid(panes);
  const group = solid(b);
  group.add(hud);
  display(group, 'VISION-ISH PRO', '$3,499 · POCKET REQUIRED', [0.45, 1.4, 2.32], 9.3, 1.35);
  group.userData.animate = time => { hud.position.y = Math.sin(time * 2) * 0.12; };
  return group;
}

export function siriPatrol() {
  const car = new ModelBuilder();
  block(car, 'rose', [1.75, 0.53, 2.8], [0, 0.63, 0], 0.22);
  block(car, 'porcelain', [1.78, 0.19, 0.38], [0, 0.49, 1.39], 0.08);
  block(car, 'black', [1.25, 0.52, 1.04], [0, 0.95, -0.31], 0.22);
  round(car, 'glass', [0, 1.34, -0.19], [0.56, 0.52, 0.53]);
  for (const [i, tint] of ['cyan', 'violet', 'aqua', 'red'].entries()) {
    car.add(tint, torus(0.52, 0.065, 6, 16, Math.PI / 1.8), {
      p: [0, 1.34, 0.02], r: [0, 0, i * Math.PI / 2.0],
    });
  }
  for (const x of [-0.91, 0.91]) for (const z of [-0.88, 0.94]) {
    car.add('black', cyl(0.45, 0.45, 0.29, 13), { p: [x, 0.47, z], r: [0, 0, Math.PI / 2] });
    car.add('aluminum', cyl(0.23, 0.23, 0.30, 10), { p: [x, 0.47, z], r: [0, 0, Math.PI / 2] });
  }
  return solid(car);
}

function siri() {
  const b = new ModelBuilder();
  block(b, 'black', [12.3, 0.44, 4.46], [0, 0.22, 0], 0.22);
  block(b, 'edge', [11.67, 0.13, 4.23], [0, 0.46, 0], 0.06);
  for (let x = 0; x <= 4.5; x += 1.5) {
    block(b, 'porcelain', [0.74, 0.045, 0.11], [x, 0.54, 0.77], 0.02);
  }
  block(b, 'porcelain', [2.42, 0.82, 2.42], [-4.2, 0.95, -0.2], 0.23, [0, 0.19, 0]);
  for (const [x, y, z, s] of [[-4.91, 1.55, -0.15, 0.67], [-4.35, 1.78, -0.44, 0.87], [-3.83, 1.77, 0.16, 0.82], [-4.31, 1.52, 0.65, 0.66]]) {
    b.add(y > 1.6 ? 'leaf' : 'pine', new THREE.IcosahedronGeometry(s, 1), { p: [x, y, z], s: [1, 0.86, 1.17] });
  }
  for (const [x, z, tilt] of [[1.2, 1.10, -0.16], [-3.23, 1.03, 0.97], [-2.65, -1.07, 0.18]]) {
    block(b, 'black', [0.43, 0.11, 0.43], [x, 0.57, z], 0.045, [0, 0, tilt]);
    b.add('orange', cone(0.19, 0.51, 10), { p: [x - tilt * 0.18, 0.81, z], r: [0, 0, tilt] });
  }
  block(b, 'porcelain', [2.00, 0.68, 1.63], [3.14, 0.86, 0.09], 0.29);
  block(b, 'black', [1.22, 1.15, 1.02], [3.14, 1.39, 0.09], 0.39);
  block(b, 'violet', [2.12, 0.25, 0.18], [-0.67, 2.94, 0.48], 0.085);
  b.add('violet', cone(0.43, 0.87, 4), { p: [-1.88, 2.94, 0.48], r: [0, 0.75, Math.PI / 2] });
  const group = solid(b);
  display(group, 'HEY, SURELY', 'LEFT? I HEARD LEAF.', [-0.98, 4.10, 0.71], 6.88, 1.38, '#d6b8ff');

  const voice = new ModelBuilder();
  round(voice, 'glass', [0, 0, 0], [1.23, 1.23, 0.51]);
  for (const [i, tint] of ['cyan', 'violet', 'aqua', 'red'].entries()) {
    voice.add(tint, torus(1.04 + i * 0.075, 0.055, 6, 17, Math.PI * 0.72), {
      p: [0, 0, 0.45], r: [0, 0, i * Math.PI / 2],
    });
  }
  const orb = solid(voice);
  orb.position.set(3.14, 2.97, 0.21);
  group.add(orb);

  const kart = siriPatrol();
  kart.rotation.y = -1.47;
  group.add(kart);

  const bump = new ModelBuilder();
  for (const [endX, endY] of [[0.64, 0.62], [0.1, 0.87], [-0.5, 0.74], [-0.69, 0.4]]) {
    cable(bump, 'amber', [[0, 0, 0], [endX * 0.7, endY * 0.66, 0.07], [endX, endY, 0.08]], 0.055);
  }
  const sparks = solid(bump);
  sparks.position.set(-3.05, 1.56, 0.85);
  group.add(sparks);
  group.userData.animate = time => {
    const shove = 0.5 + 0.5 * Math.cos(time * 3.7);
    kart.position.set(-1.62 + 0.46 * shove, 0.53 + 0.09 * shove, 0.11);
    kart.rotation.z = 0.12 * Math.sin(time * 3.7);
    sparks.scale.setScalar(0.42 + (1 - shove) * 0.6);
    orb.rotation.z = time * 0.94;
    orb.position.y = 2.97 + Math.sin(time * 2.3) * 0.14;
  };
  group.userData.animate(0);
  return group;
}

function titan() {
  const b = new ModelBuilder();
  bench(b, 12.6, 6.4, 'red');
  block(b, 'edge', [1.25, 2.45, 1.0], [-4.68, 1.99, -0.91], 0.19);
  block(b, 'porcelain', [1.12, 2.09, 0.3], [-4.68, 2.05, -0.34], 0.15);
  block(b, 'red', [0.63, 0.69, 0.1], [-4.68, 2.53, -0.15], 0.078);
  cable(b, 'black', [[-4.22, 2.34, -0.16], [-3.8, 1.58, -0.09], [-4.23, 0.96, 0.81],
    [-4.04, 0.91, 1.65], [-3.22, 1.1, 1.86]], 0.105);
  block(b, 'aluminum', [0.59, 0.25, 0.28], [-3.07, 1.13, 1.86], 0.055);
  block(b, 'black', [0.22, 0.15, 0.19], [-2.73, 1.14, 1.86], 0.026);
  for (const x of [-2.73, 4.48]) block(b, 'aluminum', [0.22, 3.25, 0.18], [x, 2.31, 2.94]);
  block(b, 'edge', [8.86, 1.58, 0.25], [0.86, 3.99, 2.98], 0.13);

  const chassis = new ModelBuilder();
  block(chassis, 'aluminum', [3.8, 0.36, 3.56], [0, 0.72, 0], 0.16);
  for (const z of [-1.86, 1.86]) {
    chassis.add('edge', cyl(0.16, 0.16, 4.64, 10), { p: [0, 0.85, z], r: [0, 0, Math.PI / 2] });
    for (const side of [-1, 1]) {
      chassis.add('black', torus(0.62, 0.23, 9, 20), { p: [side * 2.24, 0.85, z], r: [0, Math.PI / 2, 0] });
      chassis.add('aluminum', cyl(0.56, 0.56, 0.28, 12), { p: [side * 2.26, 0.85, z], r: [0, 0, Math.PI / 2] });
    }
  }
  for (const side of [-1, 1]) {
    const x = side * 1.78;
    cable(chassis, 'aqua', [[x, 1.0, 2.47], [x, 1.48, 2.24], [x, 1.62, 1.31],
      [x, 2.51, 0.57], [x, 2.6, -0.65], [x, 2.25, -1.4], [x, 1.4, -2.35], [x, 0.93, -2.45]], 0.067);
  }
  for (const [y, z] of [[1.49, 2.24], [2.52, 0.56], [1.43, -2.32]]) {
    block(chassis, 'aqua', [3.56, 0.115, 0.11], [0, y, z], 0.04);
  }
  const vehicle = solid(chassis);
  vehicle.position.set(1.42, 0.76, -0.14);
  vehicle.rotation.y = -0.51;
  const group = solid(b);
  group.add(vehicle);
  display(group, 'PROJECT TITAN', 'UNPLUGGED', [0.86, 3.99, 3.12], 8.6, 1.38, '#ff8299');
  return group;
}

function talent() {
  const b = new ModelBuilder();
  bench(b, 12.7, 4.2, 'amber');
  block(b, 'edge', [10.9, 2.03, 0.46], [0, 3.66, -0.83], 0.13);
  for (const side of [-1, 1]) block(b, 'aluminum', [0.26, 3.14, 0.39], [side * 4.93, 2.28, -0.82]);
  block(b, 'black', [11.24, 0.17, 1.06], [0, 0.86, 0.68], 0.05);
  const group = solid(b);
  display(group, 'TALENT DEPARTURES', 'CUPERTINO → OPEN A.I.R.', [0, 3.66, -0.58], 10.64, 1.93, '#ffcd72');

  const bags = ['rose', 'orange', 'sky'].map(material => {
    const bag = new ModelBuilder();
    block(bag, material, [1.35, 1.58, 0.75], [0, 1.15, 0], 0.17);
    for (const side of [-1, 1]) {
      block(bag, 'black', [0.13, 0.49, 0.11], [side * 0.27, 1.99, -0.02]);
      bag.add('black', cyl(0.14, 0.14, 0.14, 10), { p: [side * 0.43, 0.29, 0.04], r: [0, 0, Math.PI / 2] });
    }
    block(bag, 'black', [0.66, 0.12, 0.14], [0, 2.22, -0.02]);
    block(bag, 'paper', [0.24, 0.37, 0.075], [0.4, 1.53, 0.4], 0.02, [0, 0, 0.16]);
    const model = solid(bag);
    group.add(model);
    return model;
  });
  group.userData.animate = time => {
    for (const [i, bag] of bags.entries()) {
      bag.position.set(mod(time * 0.85 + i * 3.23, 10.23) - 5.115, 0.82, 0.67);
      bag.rotation.z = Math.sin(time * 6 + i) * 0.05;
    }
  };
  group.userData.animate(0);
  return group;
}

function lawsuit() {
  const b = new ModelBuilder();
  bench(b, 12.3, 4.9);
  for (const [y, z, accent] of [[1.59, 0.76, 'aqua'], [2.55, -0.96, 'red']]) {
    block(b, 'edge', [11.1, 0.32, 1.21], [0, y, z], 0.13);
    block(b, 'black', [10.9, 0.19, 0.87], [0, y + 0.16, z], 0.055);
    block(b, accent, [10.84, 0.065, 0.06], [0, y - 0.015, z + 0.64], 0.026);
    for (const x of [-4.5, 4.5]) {
      const h = y - 0.82;
      block(b, 'aluminum', [0.27, h, 0.72], [x, 0.66 + h / 2, z]);
    }
  }
  const group = solid(b);
  display(group, 'TRADE SECRETS', 'NOW WITH TWO-WAY SYNC', [0, 1.13, 2.51], 10.3, 1.25);

  const dossiers = Array.from({ length: 4 }, (_, i) => {
    const b = new ModelBuilder();
    for (let k = 0; k < 3; k++) {
      const y = 0.13 + k * 0.22;
      block(b, 'folder', [1.94, 0.16, 0.91], [0, y, 0], 0.04, [0, (1 - k) * 0.12, 0]);
      block(b, 'paper', [1.65, 0.10, 0.86], [0, y + 0.08, 0.02], 0.025);
    }
    block(b, i < 2 ? 'aqua' : 'red', [0.97, 0.1, 0.09], [0, 0.52, 0.47], 0.036);
    const papers = solid(b);
    group.add(papers);
    return papers;
  });
  group.userData.animate = time => {
    for (const [i, dossier] of dossiers.entries()) {
      const forward = i < 2;
      const x = mod(time * 1.37 + i * 4.1, 9.04) - 4.52;
      dossier.position.set(forward ? x : -x, forward ? 1.82 : 2.78, forward ? 0.76 : -0.96);
    }
  };
  group.userData.animate(0);
  return group;
}

function cube() {
  const b = new ModelBuilder();
  bench(b, 13.4, 5.95);
  block(b, 'sky', [6.4, 0.65, 4.72], [0, 1.04, -0.11], 0.26);
  block(b, 'aluminum', [4.7, 0.16, 3.95], [0, 1.42, -0.16], 0.058);
  for (const [x, y, z, width, height] of [
    [-4.76, 1.43, -0.24, 1.14, 1.04], [-3.80, 1.10, 1.21, 0.82, 0.68],
    [3.81, 1.23, 1.18, 0.85, 0.81], [4.88, 1.42, -0.66, 1.03, 1.05],
    [4.14, 1.57, -1.58, 0.79, 1.18],
  ]) {
    b.add('sky', new THREE.DodecahedronGeometry(1), { p: [x, y, z], s: [width, height, width * 0.69], r: [0.22, x, 0.15] });
    b.add('porcelain', new THREE.DodecahedronGeometry(1), { p: [x, y + height * 0.62, z], s: [width * 0.63, height * 0.54, width * 0.48], r: [0.22, x, 0.15] });
  }

  const unit = new ModelBuilder();
  block(unit, 'aluminum', [3.96, 3.67, 3.59], [0, 3.38, 0], 0.16);
  block(unit, 'porcelain', [3.84, 3.49, 0.19], [0, 3.34, 1.81], 0.11);
  block(unit, 'black', [3.2, 0.16, 3.13], [0, 5.23, 0], 0.06);
  for (let k = 0; k < 7; k++) {
    block(unit, 'edge', [0.065, 0.045, 2.43], [-1.24 + 0.42 * k, 5.33, -0.05], 0.013);
  }
  block(unit, 'black', [1.64, 0.065, 0.3], [0, 5.35, 0.71], 0.018);
  round(unit, 'aqua', [0, 4.84, 1.925], [0.126, 0.126, 0.06]);
  for (const x of [-2.19, 2.19]) for (const z of [-2.04, 2.04]) {
    block(unit, 'sky', [0.10, 4.1, 0.10], [x, 3.44, z], 0.035);
  }
  const computer = solid(unit);
  const polycarbonate = new THREE.Mesh(box(4.46, 4.19, 4.16, 0.15, 2), new THREE.MeshStandardMaterial({
    color: 0x8edcf4, roughness: 0.26, metalness: 0.12, opacity: 0.31, transparent: true, depthWrite: false,
  }));
  polycarbonate.position.y = 3.46;
  computer.add(polycarbonate);
  computer.position.z = -0.13;
  computer.rotation.y = -0.42;

  const group = solid(b);
  group.add(computer);
  display(group, 'CUBE ON ICE', 'SINCE 2001', [0, 1.45, 3.04], 9.45, 1.53, '#98e6ff');
  return group;
}

const labs = { vision, siri, titan, talent, lawsuit, cube };

export function appleParkLab(id) {
  return labs[id]();
}
