/* Two roof installations run along the sampled track, so the fabric and the
   ducts continue to follow the drivable surface through a cambered turn. */
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from 'three';
import { ModelBuilder, box, cyl, glow, lathe, plastic, torus, tube } from './build.js';
import { canvasTex, fitText } from '../render/textures.js';

const ROOF = 23.15;
const THERMAL_DUCT = 50.35;
const POCKET_ENTRY = 53.57;
const POCKET_EXIT = 54.42;
const FONT = '"Arial Black", Fredoka, Arial, sans-serif';
const horizontal = [Math.PI / 2, 0, 0];

const shellMaterials = {
  enamel: plastic(0x202c43, 0.33, 0.32),
  graphite: plastic(0x101820, 0.67),
  aluminum: plastic(0x556e80, 0.56, 0.37),
  brass: plastic(0xbf6b35, 0.52, 0.33),
  amber: glow(0xe46526, 1.04),
  cyan: glow(0x5feade, 0.91),
  concrete: plastic(0x768699, 0.82),
  plum: plastic(0x30285d, 0.44, 0.17),
  peach: plastic(0xe8a585, 0.44, 0.14),
  lens: plastic(0x19243c, 0.28, 0.42),
  binding: plastic(0x558acd, 0.91),
};

function block(builder, material, dimensions, position, bevel = 0.12, rotation) {
  builder.add(material, box(...dimensions, bevel, 1), { p: position, r: rotation });
}

function build(builder, options) {
  return builder.build(shellMaterials, { cast: false, ...options });
}

function asArray({ x, y, z }) { return [x, y, z]; }

/** One curved strip or shell with UVs measured along the sampled road. */
function strip(rows, columns, point, repeatU = 1, repeatV = 1) {
  const positions = [], uvs = [], ids = [];
  for (let row = 0; row <= rows; row++) {
    for (let col = 0; col <= columns; col++) {
      const u = col / columns, v = row / rows;
      positions.push(...asArray(point(u, v)));
      uvs.push(u * repeatU, v * repeatV);
      if (row && col) {
        const hi = row * (columns + 1) + col, lo = hi - columns - 1;
        ids.push(lo - 1, hi, hi - 1, lo - 1, lo, hi);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(ids);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function place(ctx, prop, s, lat, { lift = 0, ground, look = 0 } = {}) {
  const { track, group } = ctx;
  const p = track.pointAt(s, lat, {}, lift);
  prop.position.set(p.x, ground == null ? p.y : ground + lift, p.z);
  if (look) {
    const target = track.pointAt(s - look, 0, {});
    prop.rotation.y = Math.atan2(target.x - p.x, target.z - p.z);
  } else {
    prop.rotation.y = track.yawAt(s);
  }
  group.add(prop);
  return prop;
}

function sign(title, subtitle, width, height, background, headline, caption) {
  const map = canvasTex(1024, Math.round(1024 * height / width), (g, w, h) => {
    g.fillStyle = background;
    g.fillRect(0, 0, w, h);
    g.fillStyle = headline;
    g.fillRect(0, 0, w, h * 0.055);
    fitText(g, title, w / 2, h * (subtitle ? 0.35 : 0.53), w * 0.94, h * 0.53, h * 0.53, FONT, { fill: headline });
    if (subtitle) fitText(g, subtitle, w / 2, h * 0.77, w * 0.94, h * 0.39, h * 0.34, FONT, { fill: caption });
  }, { repeat: false });
  const face = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map, toneMapped: false }));
  face.name = title;
  return face;
}

/* The round aluminum desktop blooms into an entire rooftop cooling plant.
   Its airflow metaphor ends in an actual drive-through, one-sided duct. */
function thermalTower(radius, height) {
  const b = new ModelBuilder();
  block(b, 'concrete', [radius * 2.5, 0.8, radius * 2.5], [0, 0.4, 0], 0.35);
  b.add('aluminum', cyl(radius * 0.92, radius * 1.04, 0.8, 32), { p: [0, 1.16, 0] });
  b.add('enamel', lathe([
    [0, 1.34], [radius * 0.82, 1.34], [radius * 0.94, 1.67], [radius, 2.23],
    [radius, height - 0.9], [radius * 0.96, height - 0.2], [radius * 0.89, height],
    [radius * 0.71, height], [radius * 0.68, height - 0.43],
    [radius * 0.67, height - 1.15], [0, height - 1.15],
  ], 40));
  b.add('brass', torus(radius * 0.87, 0.16, 8, 40), { p: [0, height + 0.01, 0], r: horizontal });
  b.add('amber', torus(radius * 0.69, 0.108, 6, 32), { p: [0, height - 0.27, 0], r: horizontal });
  b.add('graphite', cyl(radius * 0.65, radius * 0.65, 0.16, 32), { p: [0, height - 0.47, 0] });
  for (let blade = 0; blade < 8; blade++) {
    const angle = blade * Math.PI / 4;
    block(b, 'aluminum', [radius * 0.16, 0.18, radius * 0.55],
      [Math.sin(angle) * radius * 0.33, height - 0.36, Math.cos(angle) * radius * 0.33],
      0.08, [0, angle + 0.48, 0]);
  }
  const portsHeight = height * 0.35;
  block(b, 'graphite', [radius * 0.9, height * 0.42, 0.65], [0, portsHeight, radius * 0.96], 0.29);
  for (let row = 0; row < 5; row++) {
    for (const x of [-0.72, 0.72]) {
      const p = [x * radius * 0.47, portsHeight + (row - 2) * height * 0.062, radius * 1.01 + 0.23];
      block(b, 'aluminum', [radius * 0.31, height * 0.039, 0.16], p, 0.065);
      block(b, 'graphite', [radius * 0.24, height * 0.021, 0.14], [p[0], p[1], p[2] + 0.091], 0.046);
    }
  }
  block(b, 'amber', [0.28, 0.11, 0.13], [0, portsHeight - height * 0.18, radius * 1.01 + 0.26]);
  for (const angle of [-1.1, 1.1]) {
    const x = Math.sin(angle) * (radius + 0.023), z = Math.cos(angle) * (radius + 0.023);
    block(b, 'aluminum', [0.12, height * 0.7, 0.11], [x, height * 0.53, z], 0.05, [0, angle, 0]);
  }
  return build(b);
}

function installThermalCorner(ctx) {
  const { track, group, anim } = ctx;
  const s = track.sAtCp(THERMAL_DUCT);
  const nearWide = track.hwR[track.indexAtCp(THERMAL_DUCT)];
  const towerLat = -nearWide - 6.8;
  place(ctx, thermalTower(4.5, 14.0), s + 2, towerLat, { ground: ROOF, look: 31 });
  place(ctx, thermalTower(3.45, 10.0), s + 22, -nearWide - 9.7, { ground: ROOF, look: 36 });
  place(ctx, thermalTower(2.65, 6.9), s - 26, -nearWide - 4.6, { ground: ROOF, look: 28 });

  // A large L-shaped exhaust makes the joke in the road: it turns at right
  // angles and has an open bottom over the fast lane, clear of all karts.
  const vent = new ModelBuilder();
  const center = -nearWide * 0.54;
  const ductWidth = nearWide * 1.06;
  block(vent, 'enamel', [ductWidth, 2.65, 9.85], [0, 8.47, 0], 0.63);
  block(vent, 'brass', [ductWidth + 0.21, 0.45, 9.76], [0, 7.31, 0.02], 0.19);
  block(vent, 'graphite', [ductWidth - 0.65, 1.87, 0.32], [0, 8.46, -4.98], 0.17);
  for (let i = -3; i <= 3; i++) {
    block(vent, 'aluminum', [0.37, 1.74, 0.52], [i * ductWidth / 8.8, 8.46, -5.08], 0.12, [0, 0, i * 0.055]);
  }
  for (const z of [-3.25, -1.6, 0, 1.6, 3.25]) {
    block(vent, 'cyan', [ductWidth * 0.79, 0.14, 0.19], [0, 7.03, z]);
  }
  block(vent, 'brass', [1.72, 2.78, 1.35], [-ductWidth / 2 - 0.59, 8.46, 1.6], 0.27);
  block(vent, 'brass', [12.68, 2.92, 0.33], [-0.15, 10.67, -5.46], 0.13);
  const canopy = place(ctx, build(vent), s, center);
  canopy.name = 'Exhaust canopy';
  const elbow = new ModelBuilder();
  const ductPath = [
    [s + 2, towerLat, ROOF + 13.4],
    [s + 1.8, towerLat + 1.9, ROOF + 13.1],
    [s + 1.45, -nearWide - 1.65, ROOF + 11.9],
    [s + 1.4, center - ductWidth / 2, ROOF + 10.94],
  ].map(([along, lat, y]) => {
    const coord = track.pointAt(along, lat, {});
    return [coord.x, y, coord.z];
  });
  elbow.add('aluminum', tube(ductPath, 1.36, 13, 12));
  group.add(build(elbow));

  const label = sign('THERMAL CORNER', 'PLEASE STOP COOKING', 12.5, 2.76, '#211914', '#fff2d3', '#f7ab71');
  label.position.set(-0.15, 10.67, -5.64);
  label.rotation.y = Math.PI;
  canopy.add(label);

  const gridTexture = canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#174947';
    g.fillRect(0, 0, w, h);
    for (const inset of [2, 8, w - 13, w - 7]) {
      g.fillStyle = inset === 2 || inset === w - 7 ? '#97ece2' : '#3f9d98';
      g.fillRect(inset, 0, 4, h);
    }
    for (let i = 0; i < 4; i++) {
      const y = h * (i + 0.5) / 4;
      g.fillStyle = '#0f3438';
      g.fillRect(15, y - 15, w - 30, 16);
      g.fillStyle = i % 2 ? '#2a8481' : '#54b9af';
      g.fillRect(15, y - 17, w - 30, 4);
    }
  });
  const from = s - 24, to = s + 10;
  const floor = strip(18, 2, (u, v) => {
    const merge = 0.78 + 0.22 * Math.sin(Math.PI * v);
    const lat = center + (u * 2 - 1) * 3.35 * merge;
    return track.pointAt(from + (to - from) * v, lat, {}, 0.037);
  }, 1, 5);
  group.add(new Mesh(floor, new MeshBasicMaterial({ map: gridTexture, side: DoubleSide, toneMapped: false })));

  const streams = new MeshBasicMaterial({ color: 0x9affee, transparent: true, opacity: 0.14, depthWrite: false, side: DoubleSide });
  for (const [laneOffset, timing] of [[-1.8, 0], [0, 1.3], [1.7, 3.1]]) {
    const ribbon = strip(19, 2, (u, v) => {
      const along = s - 3.8 + (v * 16 + timing);
      const lift = 0.37 + 5.77 * (1 - v) ** 2.6;
      const lat = center + laneOffset + Math.sin(v * 6 + laneOffset) * 0.22 + (u - 0.5) * (0.12 + 0.3 * Math.sin(v * Math.PI));
      return track.pointAt(along, lat, {}, lift);
    });
    group.add(new Mesh(ribbon, streams));
  }

  const rotor = new ModelBuilder();
  rotor.add('graphite', cyl(0.32, 0.32, 0.12, 16), { r: horizontal });
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3;
    block(rotor, 'cyan', [0.32, 0.62, 0.105], [Math.sin(angle) * 0.55, Math.cos(angle) * 0.55, 0],
      0.055, [0, 0, -angle + 0.29]);
  }
  const fan = build(rotor);
  fan.position.set(ductWidth * 0.32, 8.5, -5.37);
  canopy.add(fan);
  anim.push((dt, time) => {
    fan.rotation.z = time * 9.5;
    gridTexture.offset.y = time * 0.74;
    streams.opacity = 0.12 + 0.055 * Math.sin(time * 6);
  });
}

function knitSurface() {
  const map = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#213469';
    g.fillRect(0, 0, w, h);
    const stitchW = w / 8, stitchH = h / 8;
    for (let ix = 0; ix < 8; ix++) {
      const x = (ix + 0.5) * stitchW;
      for (let iy = -1; iy <= 8; iy++) {
        const y = (iy + (ix % 2) * 0.5) * stitchH;
        g.strokeStyle = '#375fa1';
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(x - 11, y - 11);
        g.bezierCurveTo(x - 9, y + 2, x - 1, y + 8, x, y + 15);
        g.bezierCurveTo(x + 1, y + 8, x + 9, y + 2, x + 11, y - 11);
        g.stroke();
        g.strokeStyle = ix % 2 ? '#54a1d5' : '#6197d8';
        g.lineWidth = 2.4;
        g.beginPath();
        g.moveTo(x - 10, y - 12);
        g.quadraticCurveTo(x - 7, y + 1, x - 1, y + 10);
        g.moveTo(x + 10, y - 12);
        g.quadraticCurveTo(x + 7, y + 1, x + 1, y + 10);
        g.stroke();
      }
    }
  });
  return new MeshStandardMaterial({ map, side: DoubleSide, color: 0xc3ddf8, roughness: 0.99, metalness: 0, emissive: 0x1a3265, emissiveIntensity: 0.38 });
}

function phoneInPocket(cloth) {
  const b = new ModelBuilder();
  // The glass and lenses peek from the elastic lip. The cloth cover is cut
  // lower than the phone, as if the racer pulled it half way out.
  block(b, 'peach', [4.8, 9.4, 0.75], [0, 5.15, 0], 0.41, [0, 0, -0.085]);
  block(b, 'plum', [4.55, 9.05, 0.18], [0, 5.15, 0.38], 0.35, [0, 0, -0.085]);
  block(b, 'peach', [1.94, 1.85, 0.4], [-1.06, 8.32, 0.53], 0.26, [0, 0, -0.085]);
  for (const [x, y] of [[-1.51, 8.75], [-1.42, 7.94], [-0.67, 8.33]]) {
    b.add('plum', cyl(0.31, 0.31, 0.27, 18), { p: [x, y, 0.79], r: horizontal });
    b.add('lens', cyl(0.23, 0.23, 0.13, 18), { p: [x, y, 0.92], r: horizontal });
  }
  const phone = build(b);
  const sleeve = new ModelBuilder();
  block(sleeve, 'cloth', [5.42, 6.14, 1.35], [-0.19, 3.62, 0.35], 0.54, [0, 0, -0.06]);
  sleeve.add('cloth', torus(1.58, 0.16, 8, 28), { p: [0, 9.35, -0.34], s: [0.87, 1.48, 1] });
  phone.add(sleeve.build({ cloth }, { cast: false }));
  return phone;
}

function installPocket(ctx) {
  const { track, group } = ctx;
  const start = track.sAtCp(POCKET_ENTRY), end = track.sAtCp(POCKET_EXIT);
  const length = end - start, cloth = knitSurface();
  const clothPoint = (u, v, inset = 0) => {
    const s = start + length * v;
    const i = Math.round(s / track.ds);
    const angle = Math.PI * u;
    const side = Math.cos(angle);
    const edge = side > 0 ? track.hwL[i] : track.hwR[i];
    const drape = Math.sin(Math.PI * v);
    const rib = Math.cos(u * Math.PI * 30) * (0.13 + 0.03 * drape);
    const lat = side * (edge + 2.4 + 0.7 * drape + 0.45 * Math.sin(v * 3.7));
    const rise = Math.pow(Math.sin(angle), 0.64);
    const headroom = 9.9 + 1.5 * drape + 0.35 * Math.sin(v * Math.PI * 4);
    const height = 0.4 + rise * (headroom + rib - 0.38 * inset);
    return track.pointAt(s, lat + side * inset * 0.3, {}, height);
  };
  const fabric = new Mesh(strip(27, 48, clothPoint, 8, 11), cloth);
  fabric.name = 'Knitted Pocket canopy';
  fabric.castShadow = ctx.gfx?.q.shadow > 0;
  group.add(fabric);

  const seams = new ModelBuilder();
  // The mouth of the pocket is a soft, thick seam, not a paper sign frame.
  for (const [v, radius] of [[0, 0.45], [0.062, 0.12], [0.116, 0.18], [0.93, 0.17], [1, 0.36]]) {
    const points = [];
    for (let i = 0; i <= 28; i++) points.push(asArray(clothPoint(i / 28, v, 0.05)));
    seams.add(v === 0 || v === 0.116 || v === 1 ? 'binding' : 'cloth', tube(points, radius, 44, 8));
  }
  for (const u of [0, 1]) {
    const points = [];
    for (let i = 0; i <= 20; i++) points.push(asArray(clothPoint(u, i / 20)));
    seams.add('cloth', tube(points, 0.36, 34, 8));
  }
  group.add(seams.build({ cloth, binding: shellMaterials.binding }, { cast: false }));

  const entryIndex = track.indexAtCp(POCKET_ENTRY);
  const address = place(ctx, new Group(), start - 2.5, -track.hwR[entryIndex] * 0.56, { lift: 7.40, look: 34 });
  const tag = new ModelBuilder();
  block(tag, 'peach', [6.66, 3.3, 0.37], [0, 0.01, 0], 0.24, [0, 0, -0.07]);
  tag.add('peach', torus(0.31, 0.09, 8, 20), { p: [-1.79, 1.79, 0.09] });
  const rig = build(tag);
  const label = sign('$230', 'PHONE POCKET', 6.24, 2.98, '#d88976', '#281c31', '#3d2748');
  label.position.set(0.02, 0, 0.22);
  label.rotation.z = -0.07;
  rig.add(label);
  address.add(rig);
  const cordSource = clothPoint(0.72, 0);
  const cordEnd = address.position;
  const cordX = cordEnd.x - 1.79 * Math.cos(address.rotation.y);
  const cordZ = cordEnd.z + 1.79 * Math.sin(address.rotation.y);
  const cord = new ModelBuilder();
  cord.add('cloth', tube([[cordSource.x, cordSource.y, cordSource.z], [cordX + 0.47, cordEnd.y + 2.36, cordZ + 0.2], [cordX, cordEnd.y + 1.79, cordZ]], 0.16, 10, 8));
  group.add(cord.build({ cloth }, { cast: false }));

  const phoneS = start - 2.15, phoneI = Math.round(phoneS / track.ds);
  const phoneLat = track.hwL[phoneI] + 5.3;
  const phone = phoneInPocket(cloth);
  place(ctx, phone, phoneS, phoneLat, { ground: ROOF, look: 42 });
  phone.rotation.z = 0.12;

  // A single long strap is held taut by two roof eyelets. The fabric canopy
  // remains open below this loop and connects visually to the pocket mouth.
  const strap = new ModelBuilder();
  const leftAnchor = clothPoint(0.19, 0.38), rightAnchor = clothPoint(0.81, 0.55);
  leftAnchor.y += 0.93;
  rightAnchor.y += 0.93;
  const points = [
    leftAnchor,
    track.pointAt(start + length * 0.4, 6.4, {}, 14.6),
    track.pointAt(start + length * 0.46, 0.1, {}, 17.4),
    track.pointAt(start + length * 0.52, -5.6, {}, 14.8),
    rightAnchor,
  ].map(asArray);
  strap.add('binding', tube(points, 0.66, 38, 10));
  group.add(strap.build({ binding: shellMaterials.binding }, { cast: false }));
}

export function decorateRoofHeadliners(ctx) {
  installThermalCorner(ctx);
  installPocket(ctx);
}
