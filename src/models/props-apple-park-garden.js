/* The ground-floor messaging exhibit has its own two racing lines. */
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { clamp, lerp } from '../core/util.js';
import { canvasTex, fitText } from '../render/textures.js';
import { Scenery } from '../render/scenery.js';
import { ModelBuilder, box, cyl, glow, plastic, sphere } from './build.js';

const ENTRANCE = 12.53, EXIT = 13.43;
const BLUE = '#328cfa', GREEN = '#92cb4a';
const FONT = 'Arial Black, Arial, sans-serif';

// The median pinches the Blue side into the inside of the curve.
const MEDIAN_STATIONS = 26;
export const gardenMedian = Array.from({ length: MEDIAN_STATIONS }, (_, index) => {
  const fraction = index / (MEDIAN_STATIONS - 1);
  return { at: lerp(ENTRANCE, EXIT, fraction), lat: -1.85 * Math.sin(Math.PI * fraction), radius: 0.91 };
});

function banner(text, detail, color, width, height) {
  const map = canvasTex(960, 265, (g, w, h) => {
    g.fillStyle = '#122a34'; g.fillRect(0, 0, w, h);
    g.fillStyle = color; g.fillRect(0, 0, w, 22);
    const bubble = (x, y, flip) => {
      g.fillStyle = color;
      g.beginPath(); g.roundRect(x, y, 126, 83, 21); g.fill();
      const start = flip ? x + 100 : x + 28;
      g.beginPath(); g.moveTo(start, y + 72); g.lineTo(start + (flip ? 21 : -21), y + 101);
      g.lineTo(start + (flip ? -34 : 34), y + 72); g.fill();
      g.fillStyle = '#0e2a33';
      for (const dx of [31, 64, 96]) { g.beginPath(); g.arc(x + dx, y + 42, 7, 0, Math.PI * 2); g.fill(); }
    };
    bubble(49, 80, false);
    fitText(g, text, 554, 96, 722, 106, 108, FONT);
    fitText(g, detail, 554, 193, 722, 80, 69, FONT, { fill: color });
  }, { repeat: false });
  const sign = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map, toneMapped: false }));
  sign.rotation.y = Math.PI;
  sign.name = text;
  return sign;
}

function entry(ctx, side) {
  const { track } = ctx, blue = side < 0, s = track.sAtCp(12.45);
  const i = track.indexAtCp(12.45), edge = side > 0 ? track.hwL[i] : track.hwR[i];
  const loc = track.pointAt(s, 0, {});
  const b = new ModelBuilder(), wallX = side * (edge + 0.64);
  const span = edge + 0.28;
  b.add('white', box(0.78, 5.76, 1.18, 0.18, 1), { p: [wallX, 2.79, 0] });
  b.add('white', box(span, 0.45, 1.1, 0.18, 1), { p: [wallX - side * span / 2, 5.55, 0] });
  b.add('trim', box(0.19, 4.52, 0.14, 0.06, 1), { p: [wallX, 2.96, -0.65] });
  b.add('frame', box(8.1, 1.78, 0.29, 0.12, 1), { p: [side * (edge - 4.25), 5.02, -0.62] });
  const group = b.build({
    white: plastic(0xe6eee8), frame: plastic(0x16333b), trim: glow(blue ? 0x398afa : 0x9ce560, 0.75),
  }, { cast: false });
  const label = banner(blue ? 'BLUE BUBBLES' : 'GREEN BUBBLES', blue ? 'PRIVATE BOOST LANE' : 'GUEST ITEM PICKUP', blue ? '#5db5ff' : '#bce879', 8.04, 1.74);
  label.position.set(side * (edge - 4.25), 5.02, -0.78);
  group.add(label);
  new Scenery(ctx).place(group, loc.x, loc.z, { y: loc.y, yaw: track.yawAt(s), cast: false });
}

function lanePaint({ track, group }, side) {
  const start = track.sAtCp(12.31), finish = track.sAtCp(13.52), samples = 52;
  const vertices = [], uv = [], indices = [], p = {};
  for (let j = 0; j <= samples; j++) {
    const fraction = j / samples, s = lerp(start, finish, fraction);
    const k = clamp((fraction - 0.16) / 0.14, 0, 1);
    const center = side < 0 ? -5.8 : 5.0;
    const half = lerp(2.6, side < 0 ? 3.45 : 4.6, k);
    for (const u of [0, 1]) {
      track.pointAt(s, center + (u * 2 - 1) * half, p, 0.04);
      vertices.push(p.x, p.y, p.z);
      uv.push(u, (s - start) / 11.25);
    }
    if (j) {
      const a = j * 2;
      indices.push(a - 2, a - 1, a + 1, a - 2, a + 1, a);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  const map = canvasTex(256, 384, (g, w, h) => {
    const color = side < 0 ? BLUE : GREEN;
    g.fillStyle = color;
    g.globalAlpha = 0.43; g.fillRect(12, 0, w - 24, h);
    g.globalAlpha = 0.95; g.fillRect(9, 0, 8, h); g.fillRect(w - 17, 0, 8, h);
    g.fillStyle = '#fffef3'; g.globalAlpha = 0.5;
    g.beginPath(); g.roundRect(91, 142, 74, 53, 14); g.fill();
    g.beginPath(); g.moveTo(106, 185); g.lineTo(99, 209); g.lineTo(131, 186); g.fill();
    g.fillStyle = color; g.globalAlpha = 0.7;
    for (const x of [109, 128, 147]) { g.beginPath(); g.arc(x, 169, 4.5, 0, Math.PI * 2); g.fill(); }
  });
  group.add(new Mesh(geo, new MeshBasicMaterial({ map, transparent: true, toneMapped: false, side: DoubleSide, depthWrite: false })));
}

function divider({ track, group }) {
  const b = new ModelBuilder();
  for (const [index, point] of gardenMedian.entries()) {
    const s = track.sAtCp(point.at);
    const p = track.pointAt(s, point.lat, {});
    const next = gardenMedian[Math.min(index + 1, gardenMedian.length - 1)];
    const previous = gardenMedian[Math.max(index - 1, 0)];
    const a = track.pointAt(track.sAtCp(previous.at), previous.lat, {});
    const z = track.pointAt(track.sAtCp(next.at), next.lat, {});
    const yaw = Math.atan2(z.x - a.x, z.z - a.z);
    const step = Math.hypot(z.x - a.x, z.z - a.z) / (index === 0 || index === gardenMedian.length - 1 ? 1 : 2);
    const segment = step + 0.17;
    const offset = (lateral, lift) => [p.x + Math.cos(yaw) * lateral, p.y + lift, p.z - Math.sin(yaw) * lateral];
    b.add('case', box(1.64, 0.70, segment, 0.15, 1), { p: offset(0, 0.29), r: [0, yaw, 0] });
    b.add('soil', box(1.24, 0.15, segment, 0.07, 1), { p: offset(0, 0.66), r: [0, yaw, 0] });
    for (const side of [-1, 1]) {
      b.add(side < 0 ? 'blue' : 'green', box(0.06, 0.16, segment * 0.97, 0.027, 1), { p: offset(side * 0.82, 0.48), r: [0, yaw, 0] });
    }
    if (index > 0 && index < gardenMedian.length - 1) {
      const size = 0.6 + 0.08 * Math.sin(index * 1.9);
      b.add(index % 3 ? 'leaf' : 'young', sphere(size, 10, 7), { p: offset(Math.sin(index * 2) * 0.16, 0.91), s: [1.02, 0.68, 1.64] });
    } else {
      b.add('case', cyl(0.63, 0.71, 1.42, 18), { p: offset(0, 0.71) });
      b.add('lamp', cyl(0.5, 0.51, 0.13, 18), { p: offset(0, 1.46) });
    }
  }
  group.add(b.build({
    case: plastic(0x35565b, 0.57), soil: plastic(0x293c30), leaf: plastic(0x3a8055),
    young: plastic(0x76aa57), blue: glow(0x4c98ff, 1.1), green: glow(0xb0e367, 0.95),
    lamp: glow(0xe7f9c7, 0.7),
  }, { cast: false }));
}

export function messagingGarden(ctx) {
  for (const side of [-1, 1]) {
    entry(ctx, side);
    lanePaint(ctx, side);
  }
  divider(ctx);
}
