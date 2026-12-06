/* The antenna lab tests its reception on the inside line of the first tight bend. */
import {
  BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, PlaneGeometry,
} from 'three';
import { smoothstep } from '../core/util.js';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cyl, plastic, sphere, torus, tube } from './build.js';

export const antennaObstacle = {
  kind: 'timed', model: 'antennaClamp', at: 7.14, lat: 5.05, radius: 1.7,
  effect: 'bump', period: 4.35, duty: 0.29, phase: 0.65,
};

export const antennaBoost = { at: 7.37, lat: 3.82, w: 5.6, len: 8 };

const STEEL = plastic(0x8ba7b2, 0.4, 0.43);
const CASE = plastic(0x192a38, 0.56, 0.16);
const RUBBER = plastic(0xfa874e, 0.68);
const SEAM = plastic(0xb85534, 0.77);
const MOUNT = plastic(0xb3c5c8, 0.68);
const GREEN = 0x9af6b6;
const AMBER = 0xffc35c;
const RED = 0xff698f;
const SIGNAL_COLORS = [GREEN, AMBER, RED];
const FACE_YAW = Math.PI;
const FONT = 'Arial Black, Arial, sans-serif';
const PHONE_X = 5.95;

function block(builder, mat, dimensions, p, bevel = 0.08, r) {
  builder.add(mat, box(...dimensions, bevel, 1), { p, r });
}

function addFace(group, w, h, p, name, draw) {
  const texture = canvasTex(580, Math.round(580 * h / w), draw, { repeat: false });
  const panel = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: texture, toneMapped: false }));
  panel.name = name;
  panel.position.set(...p);
  panel.rotation.y = FACE_YAW;
  group.add(panel);
  return panel;
}

function handset() {
  const b = new ModelBuilder(), x = PHONE_X;
  block(b, 'steel', [3.76, 5.89, 0.75], [x, 3.28, 0.04], 0.28);
  block(b, 'rim', [3.59, 5.72, 0.23], [x, 3.28, -0.34], 0.25);
  block(b, 'steel', [0.97, 0.14, 0.11], [x, 5.73, -0.461], 0.055);
  b.add('rim', cyl(0.44, 0.44, 0.088, 28), { p: [x, 0.94, -0.481], r: [Math.PI / 2, 0, 0] });
  b.add('steel', torus(0.34, 0.039, 8, 26), { p: [x, 0.94, -0.534] });
  block(b, 'steel', [0.26, 0.24, 0.046], [x, 0.94, -0.538], 0.046);
  for (const y of [4.96, 4.38]) {
    b.add('steel', cyl(0.125, 0.125, 0.24, 14), { p: [x + 1.83, y, 0.06], r: [0, 0, Math.PI / 2] });
  }
  // The rim is an antenna. The grip contacts the dark insulating break near the bottom.
  block(b, 'rim', [0.095, 0.18, 0.71], [x - 1.84, 1.27, 0.014], 0.022);
  block(b, 'mount', [4.04, 0.33, 2.51], [x + 0.26, 0.19, 0.51], 0.16);
  block(b, 'mount', [0.51, 1.43, 0.67], [x, 0.82, 0.53], 0.14);
  const phone = b.build({ steel: STEEL, rim: CASE, mount: MOUNT }, { cast: false });
  addFace(phone, 3.26, 4.23, [x, 3.24, -0.478], 'Antenna lab phone display', (g, w, h) => {
    const gradient = g.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, '#25224c'); gradient.addColorStop(1, '#0d2839');
    g.fillStyle = gradient; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#51416d'; g.lineWidth = 8;
    g.beginPath(); g.roundRect(16, 19, w - 32, h - 38, 14); g.stroke();
    for (let i = 0; i < 4; i++) {
      g.strokeStyle = i % 2 ? '#665199' : '#374d6e';
      g.beginPath(); g.moveTo(44, h * (0.33 + i * 0.12)); g.lineTo(w - 44, h * (0.33 + i * 0.12)); g.stroke();
    }
    g.fillStyle = '#f4cda5'; g.fillRect(31, 40, 73, 14);
    g.fillStyle = '#adc6df'; g.fillRect(w - 101, 40, 66, 14);
    fitText(g, 'ANTENNA TEST', w * 0.5, h * 0.19, w * 0.88, h * 0.14, 78, FONT, { fill: '#f0f2ff' });
    fitText(g, 'HOLD IT WRONG', w * 0.5, h * 0.81, w * 0.88, h * 0.12, 70, FONT, { fill: '#ffd7aa' });
  });
  return phone;
}

function signalBars(phone) {
  return Array.from({ length: 5 }, (_, i) => {
    const x = PHONE_X + 1.04 - i * 0.52;
    const height = 0.33 + i * 0.28;
    const full = new Mesh(box(0.32, height, 0.085, 0.035, 1), new MeshBasicMaterial({ color: GREEN, toneMapped: false }));
    full.name = 'Signal bar';
    full.position.set(x, 2.43 + height / 2, -0.535);
    const socket = new Mesh(box(0.38, height + 0.055, 0.032, 0.03, 1), new MeshBasicMaterial({ color: 0x575570, toneMapped: false }));
    socket.position.set(x, 2.43 + height / 2, -0.496);
    phone.add(socket, full);
    return { full, height };
  });
}

function outageDisplay(phone) {
  return addFace(phone, 2.62, 0.65, [PHONE_X, 3.22, -0.592], 'No service warning', (g, w, h) => {
    g.fillStyle = '#351a34'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ff698f'; g.lineWidth = 9;
    g.strokeRect(8, 8, w - 16, h - 16);
    fitText(g, 'NO SERVICE', w * 0.5, h * 0.50, w * 0.9, h * 0.75, 84, FONT, { fill: '#ffd9e3' });
  });
}

function foamHand() {
  const b = new ModelBuilder();
  b.add('foam', sphere(1, 20, 14), { p: [0.25, 1.05, 0.13], s: [1.08, 0.87, 0.84] });
  // Four curled fingers show their rounded ends across the front of the palm.
  for (const [i, reach] of [0.99, 1.3, 1.38, 1.17].entries()) {
    const y = 0.58 + i * 0.365;
    b.add('fold', tube([[0.71, y, -0.18], [0.1, y + 0.045, -0.71], [-reach, y + 0.06, -0.62]], 0.18, 10, 9));
    b.add('foam', tube([
      [0.14, y, 0.43], [-0.64, y + 0.11, 0.46], [-reach, y + 0.105, 0.0], [-reach + 0.11, y + 0.10, -0.39], [-reach + 0.39, y + 0.085, -0.73],
    ], 0.24, 17, 12));
    b.add('foam', sphere(0.235, 12, 8), { p: [-reach + 0.39, y + 0.085, -0.73] });
  }
  b.add('foam', tube([[0.29, 0.75, -0.45], [0.87, 1.23, -0.60], [0.77, 1.78, -0.64], [0.17, 1.99, -0.69]], 0.34, 19, 12));
  b.add('foam', sphere(0.328, 14, 9), { p: [0.17, 1.99, -0.69] });
  b.add('steel', cyl(0.51, 0.69, 0.39, 22), { p: [0.30, 2.32, 0.19] });
  b.add('case', cyl(0.42, 0.44, 0.14, 22), { p: [0.30, 2.56, 0.19] });
  return b.build({ foam: RUBBER, fold: SEAM, steel: STEEL, case: CASE }, { cast: false });
}

function carrier() {
  const b = new ModelBuilder();
  block(b, 'mount', [0.64, 5.7, 0.98], [4.52, 3.17, 0.78], 0.16);
  block(b, 'mount', [4.71, 0.63, 1.01], [2.42, 5.87, 0.54], 0.17);
  block(b, 'case', [4.18, 0.16, 0.85], [2.31, 5.52, 0.54], 0.07);
  block(b, 'case', [0.55, 3.12, 0.15], [4.52, 2.17, 0.27], 0.1);
  b.add('fold', tube([[4.86, 5.76, 0.86], [5.16, 4.81, 1.09], [5.02, 3.29, 1.03], [4.57, 1.51, 0.96]], 0.084, 18, 9));
  return b.build({ mount: MOUNT, case: CASE, fold: SEAM }, { cast: false });
}

function seamGrip() {
  const b = new ModelBuilder();
  // A tandem jaw closes on the steel rim's insulating break, beyond the racing rail.
  block(b, 'steel', [0.57, 0.48, 0.43], [0.32, 0.32, 0.29], 0.13);
  b.add('foam', tube([[0.37, 0.14, 0.32], [0.11, 0.12, 0.15], [-0.08, -0.06, -0.38], [-0.12, -0.03, -0.53]], 0.13, 15, 9));
  b.add('foam', sphere(0.136, 12, 8), { p: [-0.12, -0.03, -0.53] });
  const probe = b.build({ steel: STEEL, foam: RUBBER }, { cast: false });
  probe.name = 'Antenna seam probe';
  return probe;
}

function laneTexture(state) {
  return canvasTex(192, 576, (g, width, height) => {
    g.scale(width / 256, height / 768);
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(16, 0, 224, 768);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 10;
    for (const x of [13, 243]) { g.beginPath(); g.moveTo(x, 768); g.lineTo(x, 2); g.stroke(); }
    if (state === 'open') {
      g.lineWidth = 5;
      for (const [rx, ry] of [[73, 49], [54, 36]]) {
        g.beginPath(); g.ellipse(128, 106, rx, ry, 0, 0, Math.PI * 2); g.stroke();
      }
    }
    g.fillStyle = '#ffffff';
    for (const y of [133, 305, 465, 623]) {
      if (state === 'open' && y === 133) continue;
      g.save(); g.translate(128, y);
      if (state === 'blocked') {
        g.lineWidth = 17;
        g.beginPath(); g.moveTo(-65, -34); g.lineTo(65, 34); g.moveTo(-65, 34); g.lineTo(65, -34); g.stroke();
      } else if (state === 'warning') {
        g.beginPath(); g.moveTo(-71, -9); g.lineTo(17, -9); g.lineTo(17, -31); g.lineTo(74, 0);
        g.lineTo(17, 31); g.lineTo(17, 9); g.lineTo(-71, 9); g.fill();
      } else {
        g.beginPath(); g.moveTo(0, -48); g.lineTo(74, 6); g.lineTo(54, 6); g.lineTo(0, -21);
        g.lineTo(-54, 6); g.lineTo(-74, 6); g.fill();
      }
      g.restore();
    }
  }, { repeat: false });
}

function trackMarking({ track, group }, stop, lat) {
  const start = stop - 25, finish = stop + 3.9;
  const vertices = [], uv = [], indices = [], p = {};
  const samples = 26, halfWidth = 2.9;
  for (let i = 0; i <= samples; i++) {
    const s = start + (finish - start) * i / samples;
    for (const u of [0, 1]) {
      track.pointAt(s, lat + (2 * u - 1) * halfWidth, p, 0.037);
      vertices.push(p.x, p.y, p.z); uv.push(1 - u, i / samples);
    }
    if (i) {
      const v = i * 2;
      indices.push(v - 2, v + 1, v - 1, v - 2, v, v + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  // Every map stays attached so the race's canvas cleanup can release all three from memory.
  const materials = ['open', 'warning', 'blocked'].map((state, i) => {
    geometry.addGroup(0, indices.length, i);
    return new MeshBasicMaterial({ map: laneTexture(state), transparent: true, depthWrite: false, toneMapped: false });
  });
  const marking = new Mesh(geometry, materials);
  marking.name = 'Switching antenna test lane';
  group.add(marking);
  return materials;
}

export function decorateAntennagate(ctx) {
  const { track, group, view, anim } = ctx;
  const obstacle = view.race.obstacles.find(o => o.model === antennaObstacle.model);
  if (!obstacle) return;

  const s = obstacle.a.s, { lat } = obstacle.a;
  const p = track.pointAt(s, lat, {});
  const rig = new Group();
  rig.name = 'Antennagate grip rig';
  rig.position.set(p.x, p.y, p.z);
  rig.rotation.y = track.yawAt(s);
  group.add(rig);
  const phone = handset(), bars = signalBars(phone), outage = outageDisplay(phone);
  const hand = foamHand(), probe = seamGrip();
  const indicator = new Mesh(sphere(0.203, 14, 10), new MeshBasicMaterial({ color: GREEN, toneMapped: false }));
  indicator.name = 'Antenna test warning lamp';
  indicator.position.set(4.51, 3.92, -0.27);
  const ram = new Mesh(cyl(0.21, 0.27, 1, 18), STEEL);
  ram.name = 'Telescoping grip actuator';
  rig.add(phone, carrier(), indicator, probe, hand, ram);
  const lanes = trackMarking(ctx, s, lat);

  const update = (time, dt) => {
    const phase = (obstacle.t / obstacle.period) % 1;
    const warning = obstacle.warn ? smoothstep(0.82, 1, phase) : 0;
    const activeLane = obstacle.active ? 2 : obstacle.warn ? 1 : 0;
    const color = SIGNAL_COLORS[activeLane];
    // The driveable pose always clears the lane. A blocked pose begins on the exact obstacle tick.
    const impact = Math.min(1, phase * obstacle.period / 0.26);
    const rebound = Math.sin(impact * Math.PI * 2) * (1 - impact) * 0.14;
    const height = obstacle.active ? 0.04 + rebound : 3.99 - 0.16 * warning;
    hand.position.y = height;
    probe.position.set(obstacle.active ? 4.37 : 4.68, obstacle.active ? 1.30 : 1.86 - warning * 0.16, 0.05);
    probe.rotation.z = obstacle.active ? 0 : 0.4 - warning * 0.16;
    const cuff = 2.63 + height;
    ram.position.set(0.3, (5.56 + cuff) * 0.5, 0.19);
    ram.scale.y = Math.max(0.001, 5.56 - cuff);
    ram.visible = cuff < 5.56;
    indicator.material.color.setHex(color);
    outage.visible = obstacle.active;
    lanes.forEach((lane, i) => { lane.visible = i === activeLane; });
    const lane = lanes[activeLane];
    lane.color.setHex(color);
    lane.opacity = obstacle.warn ? 0.59 + 0.27 * Math.sin(time * 23) ** 2 : 0.79;
    bars.forEach(({ full, height: extent }, index) => {
      const target = obstacle.active ? 0.02 : obstacle.warn && index >= Math.ceil(5 - warning * 4.5) ? 0.16 : 1;
      full.scale.y += (target - full.scale.y) * Math.min(1, dt * 19);
      full.position.y = 2.43 + extent * full.scale.y / 2;
      full.material.color.setHex(color);
    });
  };
  update(0, 1);
  anim.push((dt, time) => update(time, dt));
}
