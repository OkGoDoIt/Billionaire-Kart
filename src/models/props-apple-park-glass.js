/* A display setting turned into a physical driving surface. */
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { lerp } from '../core/util.js';
import { canvasTex, fitText } from '../render/textures.js';
import { Scenery } from '../render/scenery.js';
import { ModelBuilder, box, cyl, glow, plastic } from './build.js';

export const liquidGlassLane = { from: 32.54, to: 33.22, lat: 5.35, w: 6.7, surface: 'polished' };

const FONT = 'Arial Black, Arial, sans-serif';

function surface({ track, group }) {
  const { from, to, lat, w } = liquidGlassLane;
  const start = track.sAtCp(from), finish = track.sAtCp(to) + track.ds, length = finish - start;
  const vertices = [], uvs = [], indices = [];
  const sections = Math.ceil(length / 1.5);
  const p = {};
  for (let j = 0; j <= sections; j++) {
    const s = lerp(start, finish, j / sections);
    for (const u of [0, 1]) {
      track.pointAt(s, lat + (u - 0.5) * w, p, 0.047);
      vertices.push(p.x, p.y, p.z);
      uvs.push(1 - u, j / sections * 4);
    }
    if (j) {
      const i = j * 2;
      indices.push(i - 2, i + 1, i - 1, i - 2, i, i + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  const map = canvasTex(256, 480, (g, width, height) => {
    const sheen = g.createLinearGradient(0, 0, width, height);
    sheen.addColorStop(0, '#4ed7fa');
    sheen.addColorStop(0.41, '#5b89dd');
    sheen.addColorStop(0.71, '#bf8bfa');
    sheen.addColorStop(1, '#4ed7fa');
    g.globalAlpha = 0.65; g.fillStyle = sheen; g.fillRect(0, 0, width, height);
    g.globalAlpha = 0.85; g.strokeStyle = '#d6f5ff'; g.lineWidth = 6;
    g.beginPath(); g.roundRect(5, 5, width - 10, height - 10, 23); g.stroke();
    g.globalAlpha = 0.64; g.strokeStyle = '#b3d8fb'; g.lineWidth = 3;
    g.beginPath(); g.roundRect(21, 24, width - 42, height - 48, 20); g.stroke();
    g.globalAlpha = 0.4; g.strokeStyle = '#e6f8ff'; g.lineWidth = 13;
    for (const y of [80, 191, 302, 413]) {
      g.beginPath(); g.moveTo(45, y - 32); g.lineTo(210, y + 32); g.stroke();
    }
  });
  const glaze = new Mesh(geo, new MeshBasicMaterial({
    map, transparent: true, side: DoubleSide, depthWrite: false, toneMapped: false,
  }));
  glaze.name = 'Liquid Glass polished lane';
  group.add(glaze);
}

function label(text, detail, tint) {
  const canvas = canvasTex(896, 256, (g, w, h) => {
    g.fillStyle = '#17213b'; g.fillRect(0, 0, w, h);
    g.fillStyle = tint; g.fillRect(0, 0, w, 14);
    fitText(g, text, w / 2, 98, w * 0.95, 113, 111, FONT);
    fitText(g, detail, w / 2, 197, w * 0.94, 72, 69, FONT, { fill: tint });
  }, { repeat: false });
  const panel = new Mesh(new PlaneGeometry(8.7, 2.03), new MeshBasicMaterial({ map: canvas, toneMapped: false }));
  panel.name = text;
  panel.rotation.y = Math.PI;
  return panel;
}

function controls(ctx) {
  const { track } = ctx, cp = 32.39, s = track.sAtCp(cp);
  const p = track.pointAt(s, 0, {});
  const i = track.indexAtCp(cp);
  const b = new ModelBuilder();
  for (const side of [-1, 1]) {
    const edge = (side > 0 ? track.hwL[i] : track.hwR[i]) + 0.78;
    b.add('post', box(0.64, 5.83, 1.08, 0.24, 1), { p: [side * edge, 2.82, 0.3] });
    b.add('body', box(9.04, 2.28, 0.65, 0.46, 2), { p: [side * 5.25, 5.2, 0] });
    b.add(side > 0 ? 'blue' : 'violet', box(8.77, 0.16, 0.38, 0.07, 2), { p: [side * 5.25, 4.09, -0.18] });
  }
  // An oversized two-position switch is recognizable from the previous bend.
  b.add('body', box(10.14, 0.85, 1.18, 0.38, 3), { p: [0, 6.64, 0.03] });
  b.add('blue', box(4.96, 0.5, 0.43, 0.22, 3), { p: [2.52, 6.65, -0.59] });
  b.add('violet', box(4.96, 0.5, 0.43, 0.22, 3), { p: [-2.52, 6.65, -0.59] });
  b.add('knob', cyl(0.4, 0.4, 0.18, 32), { p: [4.61, 6.66, -0.82], r: [Math.PI / 2, 0, 0] });
  const group = b.build({
    post: plastic(0x7f9cab, 0.42, 0.34), body: plastic(0x263b5b, 0.32, 0.51),
    blue: glow(0x78dcff, 0.8), violet: glow(0xa57eff, 0.68), knob: plastic(0xe3edfb),
  }, { cast: false });
  const polished = label('LIQUID GLASS', 'SLICK INSIDE LINE', '#a1e7ff');
  polished.position.set(5.25, 5.19, -0.34);
  const matte = label('REDUCE TRANSPARENCY', 'MATTE ITEM LINE', '#dcc6ff');
  matte.position.set(-5.25, 5.19, -0.34);
  group.add(polished, matte);
  new Scenery(ctx).place(group, p.x, p.z, { y: p.y, yaw: track.yawAt(s), cast: false });
}

export function liquidGlassDemo(ctx) {
  surface(ctx);
  controls(ctx);
}
