import { Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cyl, glow, lathe, loft, plastic, sphere, torus, tube } from './build.js';

const materials = {
  case: plastic(0xf8f7ee, 0.47), metal: plastic(0xb8bdc1, 0.34, 0.54),
  dark: plastic(0x192b3c, 0.59), cells: plastic(0x263c71, 0.32, 0.34),
  rail: plastic(0x526c7e, 0.57), brass: plastic(0xf4bd67, 0.34, 0.4),
  leather: plastic(0xa42d54, 0.85), cloud: plastic(0x515e83, 0.87),
  red: glow(0xff355d, 1.18), green: glow(0xa7e83a, 1.04), cyan: glow(0x36dcee, 1.08),
  warm: glow(0xffc56b, 1.12), rain: plastic(0x58c7ed, 0.41),
  pinkSock: plastic(0xd9477c, 0.87), limeSock: plastic(0x86c92e, 0.83),
};
const font = '"Arial Black", Fredoka, Arial, sans-serif';

function solid(builder) {
  return builder.build(materials, { cast: false });
}

function block(builder, material, dimensions, p, bevel = 0.1, r) {
  builder.add(material, box(...dimensions, bevel, 1), { p, r });
}

function ball(builder, material, p, s) {
  builder.add(material, sphere(1, 14, 9), { p, s });
}

function label(group, title, sub, [x, y, z], width, height, accent) {
  const texHeight = Math.round(1024 * height / width);
  const texture = canvasTex(1024, texHeight, (g, w, h) => {
    g.fillStyle = '#132032';
    g.fillRect(0, 0, w, h);
    g.fillStyle = accent;
    g.fillRect(0, 0, w, h * 0.055);
    fitText(g, title, w / 2, h * (sub ? 0.35 : 0.53), w - 60, h * 0.57, h * 0.5, font);
    if (sub) fitText(g, sub, w / 2, h * 0.77, w - 60, h * 0.32, h * 0.31, font, { fill: accent });
  }, { repeat: false });
  const face = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: texture, toneMapped: false }));
  face.name = title;
  face.position.set(x, y, z);
  group.add(face);
}

function display(builder, x, y, z, width, height) {
  block(builder, 'dark', [width + 0.15, height + 0.15, 0.24], [x, y, z - 0.14], 0.14);
}

function pedestal(builder, width, depth) {
  block(builder, 'rail', [width, 0.44, depth], [0, 0.22, 0], 0.18);
  block(builder, 'case', [width - 0.23, 0.12, depth - 0.2], [0, 0.48, 0], 0.05);
}

// These are the Activity display's three rings turned into a full-road arch.
// The clear opening at driving height is over 22 m wide with the inner hoop.
function watchRings() {
  const frame = new ModelBuilder();
  const rings = [
    { color: 'red', radius: 13.3, z: 2.2 },
    { color: 'green', radius: 12.4, z: 0 },
    { color: 'cyan', radius: 11.5, z: -2.2 },
  ];
  for (const { color, radius, z } of rings) {
    frame.add('dark', torus(radius, 0.54, 8, 52, Math.PI), { p: [0, 0.47, z] });
    frame.add(color, torus(radius, 0.28, 8, 52, Math.PI), { p: [0, 0.49, z + 0.43] });
    for (const side of [-1, 1]) {
      block(frame, 'rail', [0.87, 4.1, 0.88], [side * radius, -1.56, z], 0.11);
      block(frame, 'dark', [1.45, 0.57, 1.54], [side * radius, 0.29, z], 0.14);
      block(frame, color, [0.88, 0.14, 0.27], [side * radius, 0.42, z + 0.71]);
    }
  }
  display(frame, 0, 10.7, 2.8, 12.8, 2.69);
  const group = solid(frame);
  label(group, 'CLOSE YOUR RINGS', 'STAND GOAL WHILE SEATED', [0, 10.7, 2.8], 12.8, 2.69, '#d8ff86');
  const lights = rings.map(({ color }) => {
    const b = new ModelBuilder();
    ball(b, color, [0, 0, 0], [0.59, 0.59, 0.43]);
    const light = solid(b);
    group.add(light);
    return light;
  });
  group.userData.animate = time => {
    for (let i = 0; i < rings.length; i++) {
      const { radius, z } = rings[i];
      const angle = Math.PI * ((time * 0.2 + i * 0.19) % 1);
      lights[i].position.set(Math.cos(angle) * radius, Math.sin(angle) * radius + 0.49, z + 0.49);
    }
  };
  return group;
}

function imacSolar() {
  const group = new Group();
  const b = new ModelBuilder();
  pedestal(b, 11.6, 5.45);
  for (const x of [-4.83, 4.83]) block(b, 'metal', [0.33, 7.72, 0.38], [x, 4.35, -1.82], 0.09);
  block(b, 'metal', [9.8, 0.3, 0.39], [0, 8.08, -1.82], 0.1);
  display(b, 0, 7.24, -1.58, 9.56, 1.93);
  group.add(solid(b));
  label(group, 'iMAC G4 SOLAR FARM', '2002 MEMORY SURCHARGE: +$100', [0, 7.24, -1.58], 9.56, 1.93, '#ffe6a0');
  const screens = [];
  for (const [x, z, scale] of [[-3.8, -1.1, 0.8], [0, 0.1, 1.32], [3.7, -1.2, 0.87]]) {
    const housing = new ModelBuilder(), monitor = new ModelBuilder();
    housing.add('case', lathe([[0, 0], [1.46, 0], [1.64, 0.13], [1.57, 0.62], [1.3, 1.18], [0.78, 1.52], [0.14, 1.66], [0, 1.67]], 22), { p: [0, 0.53, 0] });
    block(housing, 'dark', [1.06, 0.095, 0.07], [0, 0.98, 1.6], 0.02);
    housing.add('metal', tube([[0, 2.04, 0], [0, 2.65, 0], [0, 3.18, 0.22], [0, 3.51, 0.52]], 0.15, 12, 8));
    ball(housing, 'metal', [0, 3.5, 0.52], [0.31, 0.31, 0.31]);
    block(monitor, 'case', [3.55, 2.54, 0.4], [0, 0, 0.17], 0.16);
    block(monitor, 'cells', [3.2, 2.2, 0.09], [0, 0, 0.4], 0.055);
    for (const gx of [-1.04, -0.52, 0, 0.52, 1.04]) block(monitor, 'rail', [0.035, 2.12, 0.04], [gx, 0, 0.46], 0.012);
    for (const gy of [-0.73, 0, 0.73]) block(monitor, 'rail', [3.12, 0.035, 0.04], [0, gy, 0.46], 0.012);
    const post = solid(housing), screen = solid(monitor);
    screen.position.set(0, 3.5, 0.52);
    post.position.set(x, (1 - scale) * 0.53, z);
    post.scale.setScalar(scale);
    post.add(screen);
    group.add(post);
    screens.push(screen);
  }
  group.userData.animate = time => {
    for (let i = 0; i < screens.length; i++) {
      screens[i].rotation.set(-0.34 + 0.12 * Math.sin(time * 0.9 + i), 0.33 * Math.sin(time * 0.95 + i * 1.25), 0);
    }
  };
  return group;
}

function findMyKart() {
  const b = new ModelBuilder();
  pedestal(b, 10, 4.6);
  for (const x of [-2.8, 2.8]) block(b, 'metal', [0.72, 7.25, 1.19], [x, 4.15, -1.2], 0.2);
  block(b, 'metal', [7.6, 0.55, 1.04], [0, 7.92, -1.12], 0.19);
  block(b, 'metal', [0.2, 0.22, 1.01], [-0.64, 7.79, -0.58], 0.05);
  block(b, 'metal', [0.13, 1.94, 0.12], [2.56, 6.9, -0.75], 0.05);
  display(b, 0, 1.75, 2.43, 8.9, 1.91);
  display(b, 3.02, 0.92, -0.52, 2.95, 0.59);
  const group = solid(b);
  label(group, 'FIND MY KART', 'LAST SEEN IN LAST PLACE', [0, 1.75, 2.43], 8.9, 1.91, '#7aeed9');
  label(group, 'LOOP SOLD SEPARATELY', '', [3.02, 0.92, -0.52], 2.95, 0.59, '#cdeee2');

  const tag = new ModelBuilder();
  tag.add('leather', torus(2.07, 0.25, 10, 36), { p: [0, -2.55, 0] });
  block(tag, 'leather', [1.03, 1.98, 0.44], [0, -0.69, 0], 0.2);
  tag.add('metal', torus(0.56, 0.15, 8, 26), { p: [0, 0.32, 0] });
  tag.add('case', cyl(1.85, 1.87, 0.46, 36), { p: [0, -2.55, 0], r: [Math.PI / 2, 0, 0] });
  tag.add('metal', cyl(1.68, 1.68, 0.12, 36), { p: [0, -2.55, 0.25], r: [Math.PI / 2, 0, 0] });
  tag.add('cells', cyl(1.43, 1.43, 0.1, 36), { p: [0, -2.55, 0.33], r: [Math.PI / 2, 0, 0] });
  for (const radius of [0.35, 0.75, 1.16]) tag.add('cyan', torus(radius, 0.04, 6, 30), { p: [0, -2.55, 0.39] });
  ball(tag, 'green', [0.42, -2.05, 0.43], [0.15, 0.15, 0.06]);
  const marker = solid(tag);
  marker.position.set(-0.64, 7.32, -0.5);
  group.add(marker);

  const keys = new ModelBuilder();
  for (const [x, z, angle] of [[-0.9, 0.06, 0.18], [-0.55, 0.47, -0.13]]) {
    keys.add('brass', torus(0.36, 0.12, 8, 22), { p: [x, 0.07, z] });
    block(keys, 'brass', [0.35, 1.12, 0.2], [x + 0.03, -0.67, z], 0.06, [0, 0, angle]);
    block(keys, 'brass', [0.62, 0.22, 0.2], [x + 0.17, -1.02, z], 0.05);
  }
  const jangling = solid(keys);
  jangling.position.set(2.56, 5.96, -0.75);
  group.add(jangling);
  group.userData.animate = time => {
    marker.rotation.set(0, 0.18 * Math.sin(time * 1.4), 0.16 * Math.sin(time * 2.2));
    jangling.rotation.z = 0.21 * Math.sin(time * 2.2 + 0.4);
  };
  return group;
}

function satellite() {
  const b = new ModelBuilder();
  pedestal(b, 10.8, 5.4);
  for (const x of [-2.8, 2.8]) block(b, 'rail', [0.88, 3.3, 1.15], [x, 1.99, -0.79], 0.18);
  display(b, 0, 2.06, 2.05, 8.9, 1.98);
  block(b, 'case', [3.9, 2.25, 2.6], [0, 1.53, -0.65], 0.27);
  b.add('metal', cyl(0.75, 1.24, 2.62, 18), { p: [0, 3.2, -1.22] });
  const group = solid(b);
  label(group, 'SOS VIA SATELLITE', 'I’VE LEFT THE WI-FI', [0, 2.06, 2.05], 8.9, 1.98, '#70dbff');

  const bDish = new ModelBuilder();
  bDish.add('case', lathe([[0, 0], [0.7, 0.08], [1.27, 0.28], [2.05, 0.58], [2.86, 1.12], [3.09, 1.38], [3.1, 1.5], [2.84, 1.24], [2.01, 0.73], [1.24, 0.42], [0.63, 0.23], [0, 0.18]], 36));
  for (const a of [0, Math.PI * 2 / 3, Math.PI * 4 / 3]) {
    bDish.add('metal', tube([[Math.cos(a) * 2.8, 1.15, Math.sin(a) * 2.8], [0, 2.14, 0]], 0.075, 2, 6));
  }
  bDish.add('warm', cyl(0.36, 0.2, 0.62, 16), { p: [0, 2.18, 0] });
  bDish.add('rail', torus(3.08, 0.08, 8, 36), { p: [0, 1.44, 0], r: [Math.PI / 2, 0, 0] });
  const dish = solid(bDish);
  dish.position.set(0, 4.52, -1.22);
  group.add(dish);
  group.userData.animate = time => dish.rotation.set(0.76 + 0.12 * Math.sin(time * 1.12), 0, 0.2 * Math.sin(time * 0.68));
  return group;
}

function darkSky() {
  const b = new ModelBuilder();
  pedestal(b, 11.2, 4.85);
  display(b, -1.95, 2.68, 2.6, 6.38, 2.05);
  display(b, -1.95, 1.22, 2.6, 4.35, 0.56);
  block(b, 'rail', [0.85, 5.7, 0.84], [2.69, 3.28, -0.9], 0.16);
  block(b, 'rail', [4.05, 0.44, 0.66], [1.64, 5.87, -0.9], 0.12);
  b.add('warm', cyl(1.03, 1.03, 0.11, 24), { p: [-2.15, 4.48, 2.1], r: [Math.PI / 2, 0, 0] });
  ball(b, 'rain', [1.63, 0.56, 0.62], [2.42, 0.038, 1.55]);
  ball(b, 'rain', [2.64, 0.56, 1.58], [1.59, 0.038, 0.65]);
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    block(b, 'warm', [0.18, 0.45, 0.15], [-2.15 - 1.39 * Math.sin(angle), 4.48 + 1.39 * Math.cos(angle), 2.1], 0.07, [0, 0, angle]);
  }
  const group = solid(b);
  label(group, '0% CHANCE OF RAIN', 'LOOK AT THE APP', [-1.95, 2.68, 2.6], 6.38, 2.05, '#ffc65f');
  label(group, 'FORMER DARK SKY DIVISION', '', [-1.95, 1.22, 2.6], 4.35, 0.56, '#c8d6ff');

  const cloud = new ModelBuilder();
  for (const [x, y, width, height] of [[-1.55, -0.55, 1.28, 0.82], [-0.55, 0.2, 1.49, 1.27], [0.73, 0.29, 1.38, 1.47], [1.72, -0.53, 1.02, 0.9]]) {
    ball(cloud, 'cloud', [x, y, 0], [width, height, 1.06]);
  }
  const storm = solid(cloud);
  storm.position.set(1.38, 6.45, -0.28);
  group.add(storm);
  const drops = [0, 1, 2, 3].map(phase => {
    const rain = new ModelBuilder();
    for (let i = 0; i < 7; i++) {
      block(rain, 'rain', [0.15, 0.74, 0.14], [i * 0.55 - 0.23 + phase * 0.15, (i % 2) * 0.45, 0.48 + (i % 3) * 0.34], 0.05, [0, 0, -0.23]);
    }
    const falling = solid(rain);
    group.add(falling);
    return falling;
  });
  group.userData.animate = time => {
    for (let i = 0; i < drops.length; i++) drops[i].position.y = 5.48 - ((time * 7.4 + i * 1.08) % 4.35);
  };
  return group;
}

function ipodClassic(builder, x, y, z, scale) {
  block(builder, 'case', [1.61 * scale, 2.78 * scale, 0.27 * scale], [x, y, z], 0.16 * scale);
  block(builder, 'cells', [1.24 * scale, 0.92 * scale, 0.04 * scale], [x, y + 0.54 * scale, z + 0.145 * scale], 0.042 * scale);
  builder.add('metal', cyl(0.52, 0.52, 0.075, 20), { p: [x, y - 0.44 * scale, z + 0.14 * scale], r: [Math.PI / 2, 0, 0], s: scale });
  builder.add('case', cyl(0.2, 0.2, 0.09, 20), { p: [x, y - 0.44 * scale, z + 0.15 * scale], r: [Math.PI / 2, 0, 0], s: scale });
}

function ipodWeatherPole() {
  const b = new ModelBuilder();
  pedestal(b, 10.5, 4.86);
  block(b, 'case', [9.68, 2.92, 3.66], [0, 2.04, -0.28], 0.45);
  block(b, 'dark', [9.25, 2.58, 0.14], [0, 2.04, 1.57], 0.28);
  display(b, 0, 2.19, 1.83, 3.98, 1.24);
  for (const x of [-3.2, 3.2]) {
    b.add('rail', cyl(1.13, 1.13, 0.13, 26), { p: [x, 2.04, 1.67], r: [Math.PI / 2, 0, 0] });
    b.add('dark', cyl(0.89, 0.89, 0.14, 26), { p: [x, 2.04, 1.74], r: [Math.PI / 2, 0, 0] });
  }
  ipodClassic(b, 0, 4.35, 0.02, 0.91);
  for (const x of [-4, 3.92]) b.add('metal', cyl(0.09, 0.14, 4.25, 10), { p: [x, 5.58, -1.02] });
  display(b, 0, 3.53, 1.84, 7.22, 0.96);
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 0.55 + 3.26;
    b.add('dark', cyl(0.25, 0.25, 0.51, 14), { p: [x, 3.77, -0.43] });
    b.add('brass', cyl(0.26, 0.26, 0.14, 14), { p: [x, 3.96, -0.43] });
    b.add('metal', cyl(0.09, 0.09, 0.075, 12), { p: [x, 4.05, -0.43] });
  }
  const group = solid(b);
  label(group, 'iPOD HI-FI', '6 D BATTERIES', [0, 2.19, 1.83], 3.98, 1.24, '#c8deff');
  label(group, 'iPOD WINDSOCKS • $29', '', [0, 3.53, 1.84], 7.22, 0.96, '#ffb2c8');

  const socks = [-1, 1].map(side => {
    const sock = new ModelBuilder(), fabric = side < 0 ? 'pinkSock' : 'limeSock';
    sock.add(fabric, loft([
      { z: 0, w: 0.68, h: 0.69, y: 0 }, { z: 0.32, w: 0.7, h: 0.67, y: 0 },
      { z: 1.44, w: 0.6, h: 0.52, y: -0.18 }, { z: 2.63, w: 0.49, h: 0.54, y: -0.39 },
      { z: 3.75, w: 0.58, h: 0.55, y: -0.78 }, { z: 4.55, w: 0.04, h: 0.07, y: -0.95 },
    ], 16, 2));
    for (const z of [0.05, 0.18, 0.31]) sock.add('case', torus(0.69, 0.04, 6, 20), { p: [0, 0, z] });
    const windsock = solid(sock);
    windsock.position.set(side * 3.96, 7.76, -1.02);
    group.add(windsock);
    return windsock;
  });
  group.userData.animate = time => {
    for (let i = 0; i < socks.length; i++) {
      socks[i].rotation.set(0.15 * Math.sin(time * 5.1 + i), -1.18 + i * 2.35 + 0.23 * Math.sin(time * 3 + i), 0.12 * Math.sin(time * 4.5 + i));
    }
  };
  return group;
}

const rooftop = { watchRings, imacSolar, findMyKart, satellite, darkSky, ipodWeatherPole };

export function appleParkRoofParody(id) {
  const group = rooftop[id]();
  group.name = id;
  return group;
}
