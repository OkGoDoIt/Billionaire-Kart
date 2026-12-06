/* A ground-floor spatial theater with a full-width visor, its conspicuous
   external battery, and floor markers that turn into projected driving cues. */
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from 'three';
import { damp, lerp, smoothstep } from '../core/util.js';
import { ModelBuilder, box, cyl, glow, plastic, torus, tube } from './build.js';
import { canvasTex, fitText } from '../render/textures.js';

const VISOR_CP = 11.22;
const FONT = '"Arial Black", Fredoka, Arial, sans-serif';
const TETHER = 0xfaa85c;
const AQUA = 0x4af4e2;
const sections = [
  [-1, 5.67, 5.75], [-0.94, 5.06, 6.27], [-0.82, 4.56, 6.75],
  [-0.63, 4.34, 7.14], [-0.39, 4.42, 7.25], [-0.23, 4.64, 7.3],
  [-0.1, 5.07, 7.31], [0, 5.34, 7.31], [0.1, 5.07, 7.31],
  [0.23, 4.64, 7.3], [0.39, 4.42, 7.25], [0.63, 4.34, 7.14],
  [0.82, 4.56, 6.75], [0.94, 5.06, 6.27], [1, 5.67, 5.75],
];

function block(b, material, size, p, radius = 0.08, r) {
  b.add(material, box(...size, radius, 2), { p, r });
}

function surface(rows, columns, point, repeatV = 1) {
  const positions = [], uvs = [], indices = [];
  for (let row = 0; row <= rows; row++) {
    const v = row / rows;
    for (let column = 0; column <= columns; column++) {
      const u = column / columns;
      positions.push(...point(u, v));
      uvs.push(u, v * repeatV);
      if (row && column) {
        const i = row * (columns + 1) + column, a = i - columns - 1;
        indices.push(a - 1, a, i, a - 1, i, i - 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function profile(u, index) {
  const section = sections.findIndex(point => point[0] >= u);
  if (section <= 0) return sections[0][index];
  const from = sections[section - 1], to = sections[section];
  return lerp(from[index], to[index], smoothstep(from[0], to[0], u));
}

function glassAt(u, v, half) {
  const x = u * half;
  const base = profile(u, 1), top = profile(u, 2);
  const y = lerp(base, top, v);
  const bulge = Math.sin(Math.PI * v) * 0.29;
  const z = -1.34 - bulge + 1.65 * Math.abs(u) ** 2.35;
  return [x, y, z];
}

function visorTexture() {
  return canvasTex(1280, 256, (g, w, h) => {
    const glass = g.createLinearGradient(0, 0, 0, h);
    glass.addColorStop(0, '#30496b');
    glass.addColorStop(0.28, '#1a3151');
    glass.addColorStop(0.42, '#131a33');
    glass.addColorStop(0.78, '#080d20');
    glass.addColorStop(1, '#142545');
    g.fillStyle = glass;
    g.fillRect(0, 0, w, h);
    const reflection = g.createLinearGradient(0, 0, w, 0);
    reflection.addColorStop(0, 'rgba(69,164,202,0)');
    reflection.addColorStop(0.19, 'rgba(114,203,244,.55)');
    reflection.addColorStop(0.51, 'rgba(131,230,255,.04)');
    reflection.addColorStop(0.82, 'rgba(169,149,239,.35)');
    reflection.addColorStop(1, 'rgba(146,175,248,0)');
    g.fillStyle = reflection;
    g.beginPath();
    g.moveTo(0, h * 0.01);
    g.bezierCurveTo(w * 0.42, h * 0.34, w * 0.7, h * 0.26, w, h * 0.02);
    g.lineTo(w, h * 0.35);
    g.bezierCurveTo(w * 0.63, h * 0.52, w * 0.43, h * 0.5, 0, h * 0.23);
    g.fill();
  }, { repeat: false });
}

function visorLabel() {
  const map = canvasTex(1024, 170, (g, w, h) => {
    fitText(g, 'VISION-ISH PRO', w / 2, 59, w * 0.95, 107, 105, FONT, { fill: '#eff8fc' });
    fitText(g, 'TETHERED REALITY', w / 2, 135, w * 0.92, 47, 46, FONT, { fill: '#8fd8ff' });
  }, { repeat: false });
  const label = new Mesh(new PlaneGeometry(10.3, 1.44), new MeshBasicMaterial({
    map, alphaTest: 0.08, toneMapped: false,
  }));
  label.name = 'Vision-ish Pro';
  label.position.set(0, 6.34, -1.69);
  label.rotation.y = Math.PI;
  return label;
}

function trackingEyes(half) {
  const map = canvasTex(512, 116, (g, w, h) => {
    for (const side of [-1, 1]) {
      const x = w / 2 + side * w * 0.29, y = h * 0.6;
      g.fillStyle = '#adc4d9';
      g.beginPath();
      g.moveTo(x - 70, y + 3);
      g.quadraticCurveTo(x, y - 49, x + 70, y + 1);
      g.quadraticCurveTo(x, y + 31, x - 70, y + 3);
      g.fill();
      const pupil = x - side * 17;
      g.fillStyle = '#385488';
      g.beginPath(); g.ellipse(pupil, y - 1, 22, 24, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#151d3f';
      g.beginPath(); g.ellipse(pupil, y - 1, 10, 15, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#e3faff';
      g.beginPath(); g.arc(pupil + 4, y - 9, 5, 0, Math.PI * 2); g.fill();
      g.beginPath();
      g.strokeStyle = '#759dc6'; g.lineWidth = 7; g.lineCap = 'round';
      g.moveTo(x - 52, y - 32); g.quadraticCurveTo(x - side * 20, y - 48, x + 47, y - 34); g.stroke();
    }
  }, { repeat: false });
  const eyeLayer = new Mesh(new PlaneGeometry(half * 0.89, 0.69), new MeshBasicMaterial({
    map, transparent: true, depthWrite: false, opacity: 0, toneMapped: false,
  }));
  eyeLayer.name = 'Approach-activated front display';
  eyeLayer.rotation.y = Math.PI;
  eyeLayer.position.set(0, 5.55, -1.7);
  return eyeLayer;
}

function headset(half) {
  const group = new Group();
  group.name = 'Spatial theater visor';
  const silver = plastic(0x9daebd, 0.39, 0.46);
  const seal = plastic(0x3d4d63, 0.78);
  const face = new Mesh(surface(12, 72, (u, v) => glassAt(2 * u - 1, v, half)), new MeshStandardMaterial({
    map: visorTexture(), side: DoubleSide, roughness: 0.28, metalness: 0.25, envMapIntensity: 0.32,
  }));
  face.name = 'Curved visor glass';
  group.add(face);

  const hardware = new ModelBuilder();
  for (const [v, radius] of [[0, 0.17], [1, 0.22]]) {
    const edge = sections.map(([u]) => glassAt(u, v, half));
    hardware.add('silver', tube(edge, radius, 56, 7));
    hardware.add('seal', tube(edge.map(([x, y, z]) => [x, y + (v ? -0.19 : 0.12), z + 0.57]),
      v ? 0.35 : 0.28, 50, 7));
    hardware.add('silver', tube(edge.map(([x, y, z]) => [x, y + (v ? -0.18 : 0.24), z + 0.84]),
      v ? 0.15 : 0.1, 50, 6));
  }
  for (const side of [-1, 1]) {
    hardware.add('silver', tube(
      [[side * (half - 0.3), 6.06, -0.13], [side * (half + 0.62), 5.87, 1.86],
        [side * (half + 0.06), 5.66, 4.5], [side * (half - 0.99), 5.43, 7.2]],
      0.54, 22, 9,
    ));
    block(hardware, 'seal', [1.55, 1.34, 3.08], [side * (half + 0.38), 5.85, 2.67], 0.4);
    for (let i = 0; i < 6; i++) {
      const z = 3.9 + i * 0.42;
      block(hardware, 'silver', [1.03 - i * 0.065, 1.12, 0.21], [side * (half + 0.1 - i * 0.14), 5.77, z], 0.095);
    }
    block(hardware, 'silver', [0.58, 5.65, 1.08], [side * (half + 0.66), 2.67, 1.89], 0.2);
    block(hardware, 'seal', [1.46, 0.48, 2.4], [side * (half + 0.66), 0.05, 1.89], 0.16);
  }

  // The lenses and cameras sit inside the lower glass instead of hanging in the road.
  for (const side of [-1, 1]) {
    for (const [u, v, radius] of [[0.34, 0.28, 0.37], [0.52, 0.32, 0.26], [0.71, 0.31, 0.22]]) {
      const [x, y, z] = glassAt(side * u, v, half);
      const tilt = -side * u * 0.27;
      hardware.add('sensor', cyl(radius, radius, 0.12, 20), { p: [x, y, z - 0.04], r: [Math.PI / 2, tilt, 0] });
      hardware.add('lensEdge', torus(radius * 0.76, 0.038, 6, 20), { p: [x, y, z - 0.122], r: [0, tilt, 0] });
      hardware.add('lens', cyl(radius * 0.56, radius * 0.56, 0.1, 18), { p: [x, y, z - 0.137], r: [Math.PI / 2, tilt, 0] });
    }
  }
  hardware.add('silver', cyl(0.34, 0.32, 0.19, 22), { p: [-half * 0.7, 7.04, 0.32] });
  hardware.add('amber', torus(0.28, 0.034, 6, 20), { p: [-half * 0.7, 7.14, 0.32], r: [Math.PI / 2, 0, 0] });
  group.add(hardware.build({
    silver, seal, sensor: plastic(0x081224, 0.36), lensEdge: plastic(0x4d7999, 0.27, 0.5),
    lens: plastic(0x172c4c, 0.21, 0.35), amber: glow(0xffbe76, 0.8),
  }, { cast: false }));
  group.add(visorLabel());
  return group;
}

function batteryFace() {
  const map = canvasTex(768, 182, (g, w, h) => {
    g.fillStyle = '#111e34';
    g.fillRect(0, 0, w, h);
    fitText(g, 'POCKET REQUIRED', w / 2, h * 0.55, w * 0.94, h * 0.74, h * 0.65, FONT, { fill: '#ffe6c3' });
  }, { repeat: false });
  const sign = new Mesh(new PlaneGeometry(3.91, 0.88), new MeshBasicMaterial({ map, toneMapped: false }));
  sign.name = 'Pocket required';
  sign.position.set(0, 3.03, -1.53);
  sign.rotation.y = Math.PI;
  return sign;
}

function externalBattery(ctx, s, half) {
  const { track, group } = ctx;
  const batteryS = s - 4.3;
  // The side stays clear between the two roadside exhibit pads and the track.
  const batteryLat = -half - 2.4;
  const point = track.pointAt(batteryS, batteryLat, {});
  const p = [point.x, 0.2, point.z];
  const yaw = track.yawAt(batteryS - 3) - 0.15;
  const build = new ModelBuilder();
  block(build, 'pocket', [4.65, 1.47, 3.24], [0, 0.88, 0], 0.27);
  block(build, 'silver', [4.11, 4.8, 2.77], [0, 3.36, 0.02], 0.58);
  block(build, 'panel', [3.5, 1.19, 0.18], [0, 4.28, -1.44], 0.23);
  block(build, 'panel', [0.34, 0.61, 0.18], [-1.83, 4.29, -1.45], 0.075);
  block(build, 'orange', [4.4, 0.13, 3.11], [0, 1.59, 0.02], 0.062);
  for (const x of [-1.7, 1.7]) {
    for (const z of [-1.22, 1.22]) {
      build.add('panel', cyl(0.47, 0.47, 0.39, 18), { p: [x, 0.45, z], r: [0, 0, Math.PI / 2] });
    }
  }
  build.add('panel', tube([[-1.21, 5.65, 0.3], [-1.14, 6.01, 0.3], [1.18, 6.03, 0.3], [1.21, 5.65, 0.3]], 0.14, 19, 7));
  for (const x of [-1.68, 1.68]) {
    build.add('orange', tube([[x, 1.0, -1.61], [x * 0.78, 0.49, -1.63], [x * 0.38, 0.4, -1.63], [x * 0.1, 0.42, -1.63]], 0.053, 10, 5));
  }
  const cradle = build.build({
    silver: plastic(0xb3c2cc, 0.62, 0.27), panel: plastic(0x132134, 0.53),
    pocket: plastic(0x405b92, 0.89), orange: glow(0xf3a15a, 0.7),
  }, { cast: false });
  cradle.name = 'Wheeled external battery';
  cradle.position.set(...p);
  cradle.rotation.y = yaw;
  cradle.add(batteryFace());
  group.add(cradle);

  const bars = [];
  for (let i = 0; i < 4; i++) {
    const meter = new Mesh(box(0.51, 0.73, 0.1, 0.07, 1), new MeshBasicMaterial({ color: AQUA, toneMapped: false }));
    meter.position.set(0.87 - i * 0.57, 4.28, -1.58);
    cradle.add(meter);
    bars.push(meter);
  }
  const batteryEnd = track.pointAt(batteryS - 0.3, batteryLat + 1.34, {}, 4.55);
  const headsetEnd = track.pointAt(s + 1.15, -half - 0.34, {}, 5.67);
  const points = [
    [batteryEnd.x, p[1] + 5.23, batteryEnd.z],
    [batteryEnd.x + (headsetEnd.x - batteryEnd.x) * 0.26, p[1] + 4.02, batteryEnd.z + (headsetEnd.z - batteryEnd.z) * 0.26],
    [batteryEnd.x + (headsetEnd.x - batteryEnd.x) * 0.53, lerp(p[1] + 4.02, headsetEnd.y, 0.28),
      batteryEnd.z + (headsetEnd.z - batteryEnd.z) * 0.53],
    [headsetEnd.x, headsetEnd.y, headsetEnd.z],
  ];
  const cable = new Mesh(tube(points, 0.205, 27, 9), plastic(TETHER, 0.6));
  cable.name = 'External power tether';
  group.add(cable);
  return bars;
}

function scanTiles(ctx, s) {
  const { track, group } = ctx;
  const start = s - 17, end = s + 24;
  const map = canvasTex(512, 384, (g, w, h) => {
    g.fillStyle = '#162940'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      g.fillStyle = (x + y) % 2 === 0 ? '#798b94' : '#b1b9b5';
      g.fillRect(x * w / 8 + 1, y * h / 8 + 1, w / 8 - 2, h / 8 - 2);
    }
  });
  const trace = canvasTex(768, 320, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#70f1f8'; g.lineWidth = 5;
    for (let i = 0; i < 4; i++) {
      const x = w * (i + 0.5) / 4;
      g.beginPath();
      g.roundRect(x - 66, h * 0.16, 132, h * 0.7, 19);
      g.stroke();
      if (i === 0 || i === 3) continue;
      g.fillStyle = i === 1 ? '#73f6e0' : '#df9aff';
      g.beginPath();
      g.moveTo(x, h * 0.35); g.lineTo(x - 21, h * 0.55);
      g.lineTo(x - 8, h * 0.55); g.lineTo(x, h * 0.48);
      g.lineTo(x + 8, h * 0.55); g.lineTo(x + 21, h * 0.55); g.fill();
    }
  });
  const point = (a, b, lift) => (u, v) => {
    const roadS = lerp(a, b, v);
    const index = Math.min(track.N - 1, Math.round(roadS / track.ds));
    const lane = lerp(-track.hwR[index] + 0.54, track.hwL[index] - 0.54, u);
    const p = track.pointAt(roadS, lane, {}, lift);
    return [p.x, p.y, p.z];
  };
  const mat = new MeshStandardMaterial({ map, side: DoubleSide, roughness: 0.88, transparent: true, opacity: 0.37, depthWrite: false });
  const tiled = new Mesh(surface(42, 4, point(start, end, 0.032), 4.2), mat);
  tiled.name = 'Room scan checkerboard';
  group.add(tiled);
  const light = new MeshBasicMaterial({ map: trace, side: DoubleSide, toneMapped: false, transparent: true, opacity: 0.85, depthWrite: false });
  const traced = new Mesh(surface(24, 5, point(s - 0.5, end, 0.05), 3), light);
  traced.name = 'Projected lane scan';
  group.add(traced);

  const fixtures = new ModelBuilder();
  const lensRays = new ModelBuilder();
  for (const ahead of [-14, -7, 5, 11, 18, 23]) {
    for (const direction of [-1, 1]) {
      const along = s + ahead;
      const index = Math.min(track.N - 1, Math.round(along / track.ds));
      const width = direction < 0 ? track.hwR[index] : track.hwL[index];
      const pos = track.pointAt(along, direction * (width + 0.48), {});
      const yaw = track.yawAt(along);
      block(fixtures, 'body', [0.75, 1.56, 0.83], [pos.x, pos.y + 0.74, pos.z], 0.135, [0, yaw, 0]);
      if (ahead < 0) {
        block(fixtures, 'light', [0.66, 0.1, 0.72], [pos.x, pos.y + 1.49, pos.z], 0.038, [0, yaw, 0]);
      } else {
        block(lensRays, direction < 0 ? 'cyan' : 'lavender', [0.66, 0.13, 0.72], [pos.x, pos.y + 1.5, pos.z], 0.045, [0, yaw, 0]);
      }
    }
  }
  group.add(fixtures.build({ body: plastic(0x75919c, 0.67), light: plastic(0xd2e0de, 0.63) }, { cast: false }));
  group.add(lensRays.build({ cyan: glow(AQUA, 0.75), lavender: glow(0xd68df4, 0.73) }, { cast: false }));
  return light;
}

export function decorateVisionTheater(ctx) {
  const { track, group, anim, view } = ctx;
  const s = track.sAtCp(VISOR_CP), i = track.indexAtCp(VISOR_CP);
  const half = Math.max(track.hwL[i], track.hwR[i]) + 1.02;
  const p = track.pointAt(s, 0, {});
  const gate = headset(half);
  const eyes = trackingEyes(half);
  gate.add(eyes);
  gate.position.set(p.x, p.y, p.z);
  gate.rotation.y = track.yawAt(s);
  group.add(gate);
  const bars = externalBattery(ctx, s, half);
  const display = scanTiles(ctx, s);
  let load = 0;
  anim.push((dt, time) => {
    const occupied = view.race.karts.some(k => k.s > s - 24 && k.s < s + 11 && Math.abs(k.y - p.y) < 3.2);
    load = damp(load, occupied ? 1 : 0, 4.5, dt);
    display.opacity = 0.69 + 0.24 * load + 0.06 * Math.sin(time * 2.25);
    eyes.material.opacity = 0.66 * smoothstep(0.14, 0.63, load);
    eyes.scale.y = 1 - 0.82 * Math.max(0, 1 - Math.abs(time % 4 - 2.65) / 0.12);
    for (let i = 0; i < bars.length; i++) {
      bars[i].material.color.setHex(i > 0 && load > (4 - i) * 0.23 ? 0x21314b : load > 0.69 ? 0xffb975 : AQUA);
    }
  });
}
