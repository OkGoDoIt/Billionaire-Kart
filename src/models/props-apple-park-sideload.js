/* An alternative way into the ring. The planted splitter makes the inside
   paving a line to commit to, with an ordinary track pad as the reward. */
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from 'three';
import { lerp } from '../core/util.js';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cyl, glow, plastic, sphere } from './build.js';

const COMMIT = 2.78, MERGE = 3.29;
const MEDIAN_STATIONS = 14;
export const sideloadMedian = Array.from({ length: MEDIAN_STATIONS }, (_, index) => {
  const u = index / (MEDIAN_STATIONS - 1);
  return { at: lerp(COMMIT, MERGE, u), lat: 8.7 + 2.2 * Math.sin(Math.PI * u), radius: 0.93 };
});
export const sideloadBoost = { at: 3.03, lat: 14.2, w: 4.5, len: 10 };

const navy = plastic(0x153a73, 0.54);
const silver = plastic(0xa9b3b4, 0.45, 0.15);
const limestone = plastic(0xdad6c6, 0.73);
const amber = glow(0xffc044, 0.67);
const INK = '#10254c';
const FONT = 'Arial Black, Arial, sans-serif';

function pavers({ track, group }) {
  const start = track.sAtCp(2.46), finish = track.sAtCp(3.47);
  const stations = [
    [2.46, 6.9], [2.59, 9.8], [COMMIT, 13.25], [2.99, 14.2],
    [3.15, 14.05], [MERGE, 12.25], [3.47, 9.2],
  ].map(([cp, lat]) => [track.sAtCp(cp), lat]);
  const steps = Math.ceil((finish - start) / 0.75);
  const vertices = [], uv = [], indices = [], p = {};
  let next = 1;
  for (let j = 0; j <= steps; j++) {
    const s = lerp(start, finish, j / steps);
    while (next + 1 < stations.length && s > stations[next][0]) next++;
    const [a, al] = stations[next - 1], [b, bl] = stations[next];
    const center = lerp(al, bl, (s - a) / (b - a));
    const half = Math.min(3.36, 1.6 + Math.min(j / steps, 1 - j / steps) * 15);
    const i = Math.min(track.N - 1, Math.round(s / track.ds));
    const outer = Math.min(track.hwL[i] - 0.12, center + half);
    for (const u of [0, 1]) {
      track.pointAt(s, lerp(outer, center - half, u), p, 0.021);
      vertices.push(p.x, p.y, p.z);
      uv.push(u, (s - start) / 9.5);
    }
    if (j) {
      const low = j * 2;
      indices.push(low - 2, low + 1, low - 1, low - 2, low, low + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const map = canvasTex(320, 640, (g, w, h) => {
    g.fillStyle = '#7186a0'; g.fillRect(0, 0, w, h);
    const stones = ['#798ea9', '#758aa5', '#7b8fa9', '#8194ad'];
    const bw = 64, bh = 80;
    for (let y = 0; y < h; y += bh) for (let col = -1; col * bw < w; col++) {
      const row = y / bh;
      const offset = row % 2 ? bw / 2 : 0;
      g.fillStyle = stones[(row * 3 + col + 4) % stones.length];
      g.fillRect(col * bw + offset + 1, y + 1, bw - 2, bh - 2);
    }
    g.fillStyle = '#ffe6a0';
    for (const x of [10, w - 16]) {
      for (let y = 12; y < h; y += 80) g.fillRect(x, y, 6, 54);
    }
    g.lineJoin = 'round';
    g.strokeStyle = '#fff3c5';
    g.lineWidth = 9;
    g.beginPath(); g.moveTo(w * 0.34, h * 0.67); g.lineTo(w / 2, h * 0.55); g.lineTo(w * 0.66, h * 0.67); g.stroke();
  }, { aniso: 12 });
  const mesh = new Mesh(geo, new MeshStandardMaterial({ map, side: DoubleSide, roughness: 0.9 }));
  mesh.name = 'Sideload service paving';
  mesh.receiveShadow = true;
  group.add(mesh);
}

function island({ track, group }) {
  const s = sideloadMedian.map(point => track.sAtCp(point.at));
  const locations = sideloadMedian.map(({ lat }, i) => track.pointAt(s[i], lat, {}));
  const b = new ModelBuilder();
  for (const [i, p] of locations.entries()) {
    const a = locations[Math.max(0, i - 1)], z = locations[Math.min(locations.length - 1, i + 1)];
    const yaw = Math.atan2(z.x - a.x, z.z - a.z);
    const sep = Math.hypot(z.x - a.x, z.z - a.z) / (i > 0 && i < locations.length - 1 ? 2 : 1);
    const cap = i === 0 || i === locations.length - 1;
    b.add('stone', box(cap ? 1.64 : 1.82, 0.63, sep + 0.28, 0.17, 1), { p: [p.x, p.y + 0.28, p.z], r: [0, yaw, 0] });
    b.add('trim', box(1.21, 0.10, sep + 0.15, 0.046, 1), { p: [p.x, p.y + 0.61, p.z], r: [0, yaw, 0] });
    if (cap) {
      b.add('navy', cyl(0.48, 0.56, 0.83, 14), { p: [p.x, p.y + 0.73, p.z] });
      b.add('amber', cyl(0.39, 0.4, 0.15, 14), { p: [p.x, p.y + 1.12, p.z] });
    } else {
      b.add(i % 3 ? 'leaf' : 'tip', sphere(0.69, 10, 7), {
        p: [p.x, p.y + 0.84 + (i % 3) * 0.06, p.z], r: [0, yaw, 0], s: [1.2, 0.65, 1.7],
      });
    }
  }
  const foliage = b.build({
    navy, stone: limestone, amber, trim: plastic(0x887c51), leaf: plastic(0x587342), tip: plastic(0x789659),
  }, { cast: false, receive: true });
  foliage.name = 'Planted sideload splitter';
  group.add(foliage);
}

function label() {
  const map = canvasTex(768, 256, (g, w, h) => {
    g.fillStyle = INK; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffcb56'; g.fillRect(0, 0, w, 15);
    g.strokeStyle = '#ffdb78'; g.lineWidth = 10; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(84, 64); g.lineTo(84, 133); g.moveTo(52, 106); g.lineTo(84, 138); g.lineTo(116, 106); g.stroke();
    g.beginPath(); g.moveTo(48, 160); g.lineTo(48, 182); g.lineTo(120, 182); g.lineTo(120, 160); g.stroke();
    fitText(g, 'SIDELOAD', 448, 100, 570, 117, 111, FONT, { fill: '#fff6d8' });
    fitText(g, 'EU SERVICE LANE', 448, 184, 563, 60, 61, FONT, { fill: '#ffce64' });
  }, { repeat: false });
  const sign = new Mesh(new PlaneGeometry(9.1, 2.47), new MeshBasicMaterial({ map, toneMapped: false }));
  sign.name = 'SIDELOAD / EU SERVICE LANE';
  sign.position.set(0, 5.58, -0.76);
  sign.rotation.y = Math.PI;
  return sign;
}

function entryPortal({ track, group }) {
  const cp = COMMIT;
  const distance = track.sAtCp(cp);
  const i = track.indexAtCp(cp);
  const left = track.hwL[i] + 0.85;
  const right = sideloadMedian[0].lat;
  const center = (left + right) / 2;
  const width = left - right;
  const p = track.pointAt(distance, center, {});
  const b = new ModelBuilder();
  for (const side of [-1, 1]) {
    const x = side * width / 2;
    b.add('stone', box(0.93, 5.91, 1.37, 0.19, 1), { p: [x, 2.79, 0] });
    b.add('navy', box(0.42, 4.29, 0.09, 0.044, 1), { p: [x, 2.76, -0.70] });
    for (const y of [0.64, 4.61]) b.add('amber', box(0.49, 0.26, 0.13, 0.051, 1), { p: [x, y, -0.77] });
  }
  b.add('navy', box(width + 1, 2.56, 1.43, 0.28, 1), { p: [0, 5.58, 0] });
  b.add('amber', box(width - 0.3, 0.16, 0.52, 0.076, 1), { p: [0, 4.27, -0.20] });
  b.add('silver', box(width + 1.58, 0.42, 4.32, 0.19, 1), { p: [0, 7.03, 1.21] });
  const gateway = b.build({ navy, amber, silver, stone: limestone }, { cast: false });
  gateway.position.set(p.x, p.y, p.z);
  gateway.rotation.y = track.yawAt(distance);
  const outerFoot = track.pointAt(distance, left, {});
  track.addCollider(outerFoot.x, outerFoot.z, 0.78);
  gateway.add(label());
  group.add(gateway);
}

export function decorateSideload(ctx) {
  pavers(ctx);
  island(ctx);
  entryPortal(ctx);
}
