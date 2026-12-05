import * as THREE from 'three';
import { mod, makeRng } from '../core/util.js';
import { Scenery, partsOf } from '../render/scenery.js';
import { canvasTex } from '../render/textures.js';
import { EDGE } from '../track/track.js';
import { ModelBuilder, box, cyl, plastic, tube } from './build.js';
import { campusBlock, roundTree } from './props.js';

const TAU = Math.PI * 2;
const SECTORS = 256;
const STEP = TAU / SECTORS;
const INNER = 145;
const OUTER = 216;
const STOREYS = [0.35, 6.05, 11.65, 17.2, 23.15];
const ROOF = STOREYS.at(-1);
const LOWER_CEILING_SLAB = 9.58;
const GALLERY_CEILING_SLAB = 21.41;
const SLABS = [0.16, 6.05, LOWER_CEILING_SLAB, 17.2, GALLERY_CEILING_SLAB, ROOF];
const WHITE = 0xf0f1ee;
const polar = (r, y, a) => [r * Math.sin(a), y, r * Math.cos(a)];

class Panels {
  constructor() {
    this.pos = [];
    this.colors = [];
    this.uv = [];
    this.index = [];
  }

  quad(a, b, c, d, tint = WHITE) {
    const offset = this.pos.length / 3;
    const colors = Array.isArray(tint) ? tint : [tint, tint, tint, tint];
    this.pos.push(...a, ...b, ...c, ...d);
    this.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (const color of colors) {
      const { r, g, b } = new THREE.Color(color);
      this.colors.push(r, g, b);
    }
    this.index.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
  }

  strip(r0, y0, r1, y1, a, b, tint) {
    this.quad(polar(r0, y0, a), polar(r0, y0, b), polar(r1, y1, b), polar(r1, y1, a), tint);
  }

  attach(group, material, { name = '', receive = false } = {}) {
    if (!this.index.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.index);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.receiveShadow = receive;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  }
}

function routeClearance(track) {
  const samples = Array.from({ length: SECTORS }, () => []);
  const cutouts = Array.from({ length: SECTORS }, () => [0, Infinity]);
  const gateCps = track.def.lapLines?.slice(0, 2) ?? [];
  for (let i = 0; i < track.N; i++) {
    const x = track.px[i];
    const z = track.pz[i];
    const radius = Math.hypot(x, z);
    const angle = mod(Math.atan2(x, z), TAU);
    const reach = Math.max(track.hwL[i], track.hwR[i]) + 3.35;
    const forward = track.ds + 2.0;
    const angularMargin = Math.ceil((reach + forward) / Math.max(1, radius) / STEP);
    const sector = Math.floor(angle / STEP);
    const gate = gateCps.some(cp => Math.abs(cp - track.cp[i]) < 0.46);
    const s = i * track.ds;
    const launch = track.ramps.some(ramp => s > ramp.s0 - 7 && s < ramp.s1 + 20);
    const headroom = gate ? 8.8 : launch ? 8.15 : 6.85;
    for (let delay = -angularMargin; delay <= angularMargin; delay++) {
      const j = mod(sector + delay, SECTORS);
      const normal = (j + 0.5) * STEP;
      const projected = x * Math.sin(normal) + z * Math.cos(normal);
      const transverse = x * Math.cos(normal) - z * Math.sin(normal);
      const lateralRadial = track.lx[i] * Math.sin(normal) + track.lz[i] * Math.cos(normal);
      const lateralTangent = track.lx[i] * Math.cos(normal) - track.lz[i] * Math.sin(normal);
      if (Math.abs(transverse) > Math.abs(lateralTangent) * reach + forward + radius * STEP * 0.57) continue;
      const radialReach = Math.abs(lateralRadial) * reach + forward + 0.55;
      const roadY = track.py[i];
      samples[j].push([projected - radialReach, projected + radialReach, roadY - 0.95, roadY + headroom, i, gate, launch]);
      if (roadY < ROOF + 0.5) continue;
      for (const [edge, shift] of [[track.edgeL[i], track.hwL[i]], [track.edgeR[i], -track.hwR[i]]]) {
        if (edge !== EDGE.VOID) continue;
        const change = shift * lateralRadial;
        const boundary = projected + change;
        if (change < 0) cutouts[j][0] = Math.max(cutouts[j][0], boundary + 0.25);
        else cutouts[j][1] = Math.min(cutouts[j][1], boundary - 0.25);
      }
    }
  }
  return {
    safe(sector, inner, outer, low, high, architecturalSlab = false) {
      const slot = mod(sector, SECTORS);
      const [cutIn, cutOut] = cutouts[slot];
      if (low >= ROOF - 0.45 && high <= ROOF + 0.65 && (inner < cutIn || outer > cutOut)) return false;
      return !samples[slot].some(
        ([left, right, floor, ceiling, i, gate, launch]) => {
          if (right < inner || left > outer) return false;
          if (!architecturalSlab) return ceiling >= low && floor <= high;
          // Keep the architectural soffit continuous. A tall camera clearance
          // envelope should only cut the walls and props. Actual stair openings,
          // launch arcs and gate signs still have a reserved opening in the slab.
          const roomTop = track.py[i] + (gate ? 7.15 : launch ? 5.3 : 4.65);
          return roomTop >= low && track.py[i] - 0.52 <= high;
        },
      );
    },
    deckCeiling(x, z, floor) {
      const sector = Math.floor(mod(Math.atan2(x, z), TAU) / STEP);
      let nearest = Infinity;
      for (const [, , , , i] of samples[sector]) {
        const y = track.py[i] - 0.68;
        if (!track.bridge[i] || y <= floor + 1.45 || y >= nearest) continue;
        const dx = x - track.px[i];
        const dz = z - track.pz[i];
        const forward = dx * track.tx[i] + dz * track.tz[i];
        if (Math.abs(forward) > track.ds * 0.63) continue;
        const lat = dx * track.lx[i] + dz * track.lz[i];
        if (lat < track.hwL[i] + 0.4 && lat > -track.hwR[i] - 0.4) nearest = y + lat * track.ly[i];
      }
      return nearest;
    },
  };
}

function addFloor(under, over, safe, top) {
  const base = top - 0.45;
  const mezzanine = top === 6.05 || top === 17.2;
  for (let j = 0; j < SECTORS; j++) {
    const a = j * STEP;
    const b = a + STEP;
    // The road steals space from a slab where the ramp goes through it, leaving
    // the rest of the slab in place as an atrium and as the camera's ceiling.
    let start = null;
    for (let r = INNER; r <= OUTER; r += 3) {
      const end = Math.min(r + 3, OUTER);
      const allowed = (!mezzanine || end <= INNER + 9 || r >= OUTER - 9) && safe(j, r, end, base, top, true);
      if (allowed) start ??= r;
      if (start === null || (allowed && end < OUTER)) continue;
      const boundary = allowed ? end : r;
      under.strip(start, base, boundary, base, a, b, 0xced2ce);
      over.strip(boundary, top, start, top, a, b, top === ROOF ? 0xa3aab0 : 0xe4e2da);
      if (start > INNER) over.strip(start, top, start, base, a, b, 0xa4acac);
      if (boundary < OUTER) over.strip(boundary, base, boundary, top, a, b, 0xa4acac);
      start = null;
    }
  }
}

function addFacade(rail, glass, safe) {
  for (const radius of [INNER, OUTER]) {
    const dir = radius === OUTER ? 1 : -1;
    for (let j = 0; j < SECTORS; j++) {
      const a = j * STEP;
      const b = a + STEP;
      for (let floor = 0; floor < STOREYS.length; floor++) {
        const y = STOREYS[floor];
        const overhang = floor === STOREYS.length - 1 ? 2.85 : 2.1;
        const tip = radius + dir * overhang;
        const root = radius - dir * 0.44;
        const inside = Math.min(root, tip);
        const outside = Math.max(root, tip);
        if (safe(j, inside, outside, y - 0.62, y + 0.22)) {
          const outline = [
            [inside, y - 0.45], [outside, y - 0.45],
            [outside, y + 0.12], [inside, y + 0.12],
          ];
          for (let k = 0; k < outline.length; k++) {
            const [r0, y0] = outline[k];
            const [r1, y1] = outline[(k + 1) % outline.length];
            rail.strip(r0, y0, r1, y1, a, b, k === 0 ? 0xc4cccf : WHITE);
          }
          const nose = tip + dir * 0.18;
          rail.strip(Math.min(tip, nose), y - 0.22, Math.max(tip, nose), y + 0.10, a, b, 0xf8f8f5);
        }
        if (floor === STOREYS.length - 1) continue;
        const low = y + 0.09;
        const high = STOREYS[floor + 1] - 0.43;
        if (!safe(j, radius - 0.1, radius + 0.1, low, high)) continue;
        const t = (j / SECTORS) * TAU;
        const sunny = Math.cos(t + 0.65) > 0;
        const lowTint = sunny ? 0x7191a2 : 0x45677a;
        const highTint = (j + floor) % 5 === 0 ? 0xc9e4ec : 0xa9c8da;
        glass.strip(radius, low, radius, high, a, b, [lowTint, lowTint, highTint, highTint]);

        // Paired silicone seams on the huge curved panes, with darker louvres at the foot.
        if (j % 2 === 0) {
          rail.strip(radius + dir * 0.06, low, radius + dir * 0.06, high, a, a + STEP * 0.035, 0x93a6ac);
        }
        if (floor < 2) {
          rail.strip(radius + dir * 0.08, low + 0.15, radius + dir * 0.08, low + 0.32, a, b, 0x7d9198);
        }
      }
    }
  }
}

function addSolar(group, safe) {
  const cells = new Panels();
  const frame = new Panels();
  for (let r = INNER + 3.2; r < OUTER - 2; r += 4.6) {
    const right = Math.min(r + 4.06, OUTER - 2.05);
    for (let j = 0; j < SECTORS; j += 2) {
      if (!safe(j, r, right, ROOF, ROOF + 0.65) || !safe(j + 1, r, right, ROOF, ROOF + 0.65)) continue;
      const a = j * STEP + STEP * 0.08;
      const b = (j + 2) * STEP - STEP * 0.08;
      frame.strip(right, ROOF + 0.17, r, ROOF + 0.14, a, b, 0x263747);
      const tint = [0xe4eefd, 0xf3f5ff, 0xc5d8f8][(j / 2 + Math.floor(r)) % 3];
      cells.strip(right - 0.08, ROOF + 0.186, r + 0.08, ROOF + 0.157, a + 0.0003, b - 0.0003, tint);
    }
  }

  const map = canvasTex(128, 64, (g, w, h) => {
    const glaze = g.createLinearGradient(0, 0, w, h);
    glaze.addColorStop(0, '#395972');
    glaze.addColorStop(0.55, '#1b2b49');
    glaze.addColorStop(1, '#293c5c');
    g.fillStyle = glaze;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#788ba6';
    g.lineWidth = 0.55;
    g.beginPath();
    for (let x = 0; x <= w; x += 16) {
      g.moveTo(x + 0.3, 0);
      g.lineTo(x + 0.3, h);
    }
    for (let y = 0; y <= h; y += 16) {
      g.moveTo(0, y + 0.3);
      g.lineTo(w, y + 0.3);
    }
    g.stroke();
  });
  const mat = new THREE.MeshStandardMaterial({
    map, vertexColors: true, metalness: 0.3, roughness: 0.37,
    emissive: 0x101a29, emissiveIntensity: 0.3,
  });
  frame.attach(group, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), { name: 'PV mounting rails' });
  cells.attach(group, mat, { name: 'Solar roof' });
}

function addColumns(group, safe) {
  const builder = new ModelBuilder();
  for (let j = 0; j < SECTORS; j += 4) {
    const angle = (j + 0.5) * STEP;
    for (const radius of [152, 208]) {
      for (const [y, top] of [[0.16, LOWER_CEILING_SLAB - 0.46], [LOWER_CEILING_SLAB, GALLERY_CEILING_SLAB - 0.46]]) {
        if (!safe(j, radius - 1.6, radius + 1.6, y, top)) continue;
        builder.add('stone', cyl(0.85, 1.05, top - y, 12), { p: polar(radius, (y + top) / 2, angle) });
        builder.add('trim', cyl(1.09, 1.09, 0.14, 12), { p: polar(radius, y + 0.07, angle) });
      }
    }
  }
  group.add(builder.build({
    stone: plastic(0xe9ebe7, 0.74), trim: plastic(0xb0b8b9, 0.5, 0.22),
  }, { cast: false }));
}

function addAtriumRibs(group, safe) {
  const beams = new Panels();
  const soffit = new Panels();
  const bays = [25, 73, 121, 173, 227];
  for (const center of bays) {
    for (const top of [LOWER_CEILING_SLAB, GALLERY_CEILING_SLAB]) {
      const y = top - 0.59;
      for (let j = center - 5; j <= center + 5; j++) {
        for (let radius = INNER + 6; radius < OUTER - 2.5; radius += 3) {
          if (!safe(j, radius, radius + 3, top - 0.45, top, true)) continue;
          const a = j * STEP;
          const b = a + STEP * 0.12;
          beams.strip(radius, y - 0.25, radius + 3, y - 0.25, a, b, 0xaab8bd);
          beams.quad(polar(radius, y - 0.25, a), polar(radius + 3, y - 0.25, a),
            polar(radius + 3, y + 0.2, a), polar(radius, y + 0.2, a), 0xc3cbcb);
          soffit.strip(radius, y - 0.015, radius + 3, y - 0.015, b, a + STEP, 0xdfe9ec);
        }
      }
    }
  }
  beams.attach(group, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide,
  }), { name: 'Atrium cross beams' });
  soffit.attach(group, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.48, emissive: 0x5a7580, emissiveIntensity: 0.45,
  }), { name: 'Atrium daylight panels' });
}

function addCeilingSpans(group, safe) {
  const recess = new Panels();
  const lamp = new Panels();
  const seams = new Panels();
  for (const top of [LOWER_CEILING_SLAB, GALLERY_CEILING_SLAB]) {
    const y = top - 0.45;
    for (let j = 0; j < SECTORS; j++) {
      const a = j * STEP;
      const isJoint = j % 4 === 0;
      for (let r = INNER; r < OUTER; r += 3) {
        const outer = Math.min(r + 3, OUTER);
        if (!safe(j, r, outer, y, top, true)) continue;
        if (isJoint) seams.strip(r, y - 0.012, outer, y - 0.012, a, a + STEP * 0.014, 0x9ca6a5);
        if (j % 4 !== 1 && j % 4 !== 2) continue;
        if ((r - INNER) % 18 < 5 || outer >= OUTER - 2.5) continue;
        const row = a + STEP * 0.7;
        recess.strip(r + 0.05, y - 0.033, outer - 0.05, y - 0.033, row, row + STEP * 0.07, 0x768185);
        lamp.strip(r + 0.14, y - 0.049, outer - 0.14, y - 0.049, row + STEP * 0.012, row + STEP * 0.058, 0xf4eee2);
      }
    }
  }
  const joinery = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 });
  recess.attach(group, joinery, { name: 'Recessed linear ceiling channels' });
  seams.attach(group, joinery, { name: 'Exposed precast slab joints' });
  lamp.attach(group, new THREE.MeshBasicMaterial({ vertexColors: true }), { name: 'Diffuse linear ceiling lights' });
}

function addPerimeterRooms(group, safe) {
  const trim = new Panels();
  const glass = new Panels();
  const pillars = new ModelBuilder();
  for (const radius of [INNER + 0.7, OUTER - 0.7]) {
    const garden = radius < (INNER + OUTER) / 2;
    for (const [lo, hi] of [[0.15, LOWER_CEILING_SLAB - 0.45], [LOWER_CEILING_SLAB, GALLERY_CEILING_SLAB - 0.45]]) {
      const rail = lo + (lo < 1 ? 1.43 : 2.97);
      const header = garden ? 0.59 : 1.37;
      for (let j = 0; j < SECTORS; j++) {
        const a = j * STEP;
        const b = (j + 1) * STEP;
        if (!safe(j, radius - 0.25, radius + 0.25, lo, hi)) continue;
        const isStoneBay = !garden && (j + 2) % 19 >= 15;
        if (isStoneBay) {
          trim.strip(radius, lo, radius, hi, a, b, (j + 2) % 19 === 16 ? 0xd6d5c9 : 0xe3e0d3);
          continue;
        }
        trim.strip(radius, lo, radius, rail, a, b, garden ? 0xd6ded8 : 0xe8e3d5);
        trim.strip(radius, hi - header, radius, hi, a, b, garden ? 0xdbe0d8 : 0xe4dfd1);
        glass.strip(radius, rail, radius, hi - header, a, b, [0x688d99, 0x688d99, 0xb9d5df, 0xb9d5df]);
        if (j % 2 === 0) {
          trim.strip(radius, rail, radius, hi - header, a, a + STEP * 0.07, 0x96abb1);
        }
        if (j % 6 === 1) {
          pillars.add('piers', box(0.72, hi - lo, 0.64, 0.13, 1), {
            p: polar(radius, (lo + hi) / 2, a), r: [0, a, 0],
          });
        }
      }
    }
  }
  group.add(pillars.build({ piers: plastic(0xf0e9db, 0.73) }, { cast: false }));
  trim.attach(group, new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: 0.82,
  }), { name: 'Continuous stone perimeter window surrounds' });
  glass.attach(group, new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.33,
    depthWrite: false, roughness: 0.41, forceSinglePass: true,
  }), { name: 'Interior perimeter glazing' });
}

function officeBank() {
  const furniture = new ModelBuilder();
  furniture.add('carpet', box(10.2, 0.18, 5.9, 0.08, 1), { p: [0, -0.05, 0.21] });
  furniture.add('desks', box(9.6, 0.17, 2.8, 0.08, 1), { p: [0, 1.19, 0] });
  furniture.add('divider', box(9.4, 0.55, 0.18, 0.06, 1), { p: [0, 1.52, -0.76] });
  for (const x of [-4.45, 4.45]) {
    furniture.add('desks', box(0.2, 1.11, 2.2, 0.06, 1), { p: [x, 0.56, 0] });
  }
  for (const x of [-3.1, 0, 3.1]) {
    furniture.add('metal', box(0.36, 0.55, 0.2, 0.055, 1), { p: [x, 1.46, -0.23] });
    furniture.add('metal', box(1.55, 0.92, 0.12, 0.04, 1), { p: [x, 1.99, -0.23] });
    furniture.add('screen', box(1.4, 0.79, 0.029, 0.011, 1), { p: [x, 2.025, -0.158] });
    furniture.add('window', box(0.82, 0.5, 0.021, 0.007, 1), { p: [x - 0.15, 2.01, -0.138] });
    furniture.add('desks', box(0.81, 0.038, 0.29, 0.012, 1), { p: [x, 1.291, 0.62] });
    furniture.add('seats', box(1.01, 0.2, 0.89, 0.09, 2), { p: [x, 0.64, 1.95] });
    furniture.add('seats', box(1.02, 0.86, 0.19, 0.08, 2), { p: [x, 1.08, 2.36], r: [0.075, 0, 0] });
    furniture.add('metal', cyl(0.09, 0.12, 0.54, 7), { p: [x, 0.34, 1.95] });
    furniture.add('metal', box(1.12, 0.12, 0.18, 0.05, 1), { p: [x, 0.16, 1.95] });
  }
  return furniture.build({
    desks: plastic(0xf4f1e9, 0.72), divider: plastic(0xaeb5ae, 0.89),
    seats: plastic(0x253848, 0.88), metal: plastic(0xa5b6b9, 0.44, 0.29),
    carpet: plastic(0x89959a, 0.95),
    screen: plastic(0x17263b, 0.31), window: plastic(0x81b5c4, 0.37),
  }, { cast: false });
}

function officeEnvelope(atrial = false) {
  const b = new ModelBuilder();
  const rear = -4.15;
  const h = atrial ? 7.7 : 6.55;
  const windowTop = atrial ? 5.8 : 4.08;
  const jamb = atrial ? 5.6 : 4.75;
  b.add('wall', box(13.2, h - windowTop, 0.62, 0.14, 1), {
    p: [0, (h + windowTop) / 2, rear],
  });
  for (const side of [-1, 1]) {
    const x = side * jamb;
    b.add('wall', box(1.05, windowTop + 0.18, 0.72, 0.16, 2), { p: [x, windowTop / 2, rear] });
    b.add('column', box(1.17, h + 0.14, 1.24, 0.27, 2), { p: [side * 6.18, h / 2, rear + 0.22] });
  }
  b.add('oak', box(jamb * 2 + 0.95, 0.34, 0.6, 0.14, 1), { p: [0, 0.77, rear] });
  b.add('wall', box(13.05, 0.7, 0.56, 0.17, 1), { p: [0, 0.34, rear] });
  b.add('glass', new THREE.BoxGeometry(jamb * 2, windowTop - 0.9, 0.068), {
    p: [0, (windowTop + 0.85) / 2, rear + 0.18],
  });
  for (const x of [-jamb / 2, 0, jamb / 2]) {
    b.add('frame', new THREE.BoxGeometry(0.1, windowTop - 0.8, 0.13), {
      p: [x, (windowTop + 0.85) / 2, rear + 0.23],
    });
  }
  if (!atrial) {
    // One glazed return on the back of each office cluster makes the pod apparent
    // from the next corner while keeping the view of the desks open to the road.
    b.add('wall', box(0.58, 1.05, 3.4, 0.23, 2), { p: [-5.72, 0.54, -2.4] });
    b.add('glass', new THREE.BoxGeometry(0.07, 3.02, 3.4), { p: [-5.72, 2.55, -2.4] });
  }
  const glazing = new THREE.MeshStandardMaterial({
    color: atrial ? 0x8cabb7 : 0x6c93a3, transparent: true, opacity: atrial ? 0.35 : 0.51,
    depthWrite: false, roughness: 0.34, metalness: 0.03,
  });
  return b.build({
    wall: plastic(atrial ? 0xf2eee4 : 0xe2d9c7, 0.88),
    column: plastic(0xdfdcd1, 0.76), oak: plastic(0xc7a77b, 0.67),
    glass: glazing, frame: plastic(0x77949b, 0.55, 0.21),
  }, { cast: false });
}

function addOfficeBanks(ctx, exhibits) {
  const { track } = ctx;
  const sc = new Scenery(ctx, 31);
  const positions = [];
  const officeWalls = [];
  const atriumWalls = [];
  // Keep display cases and their approach sightlines clear of the desk banks.
  const displaySpace = exhibits.map(({ at, side, offset, look = 26 }) => ({
    s: track.sAtCp(at), side, before: offset <= 5.2 ? 10 : look * 0.8, after: offset <= 5.2 ? 10 : 14,
  }));
  for (const [lo, hi] of [[0.65, 2.1], [10.6, 12.3]]) {
    let last = -Infinity;
    for (let i = 0; i < track.N; i += 4) {
      const s = i * track.ds;
      const roadY = track.py[i];
      if (s < last + 28 || roadY < lo || roadY > hi) continue;
      const r = Math.hypot(track.px[i], track.pz[i]);
      if (r < INNER + 7 || r > OUTER - 7) continue;
      const nearer = r < (INNER + OUTER) / 2 ? -1 : 1;
      const side = positions.length % 3 === 0 ? -nearer : nearer;
      for (const sign of [side, -side]) {
        if (displaySpace.some(exhibit => exhibit.side === sign && s >= exhibit.s - exhibit.before && s <= exhibit.s + exhibit.after)) continue;
        const width = sign > 0 ? track.hwL[i] : track.hwR[i];
        const across = sign * (width + 6.15);
        const p = track.pointAt(s, across, {});
        const radius = Math.hypot(p.x, p.z);
        if (radius < INNER + 4.3 || radius > OUTER - 4.3) continue;
        const nearLane = [-7, -3, 3, 7].some(offset => {
          const j = mod(i + offset, track.N);
          return Math.hypot(p.x - track.px[j], p.z - track.pz[j]) < Math.max(track.hwL[j], track.hwR[j]) + 4.3;
        });
        if (nearLane) continue;
        const yaw = Math.atan2(-sign * track.lx[i], -sign * track.lz[i]);
        const y = roadY > 5
          ? Math.max(roadY - 0.28, 11.15)
          : Math.max(roadY - 0.2, track.terrainHeight(p.x, p.z) + 0.065);
        const placement = { x: p.x, y, z: p.z, yaw };
        positions.push(placement);
        last = s;
        const behind = Math.hypot(p.x - Math.sin(yaw) * 4.6, p.z - Math.cos(yaw) * 4.6);
        if (behind > INNER + 2 && behind < OUTER - 2) {
          const beneath = (roadY > 5 ? GALLERY_CEILING_SLAB : LOWER_CEILING_SLAB) - 0.46 - y;
          if (positions.length % 4 === 0) atriumWalls.push({ ...placement, sy: beneath / 7.7 });
          else if (positions.length % 4 !== 2) officeWalls.push({ ...placement, sy: beneath / 6.55 });
        }
        break;
      }
    }
  }
  for (const mesh of sc.instances(partsOf(officeBank()), positions, { cast: false })) mesh.name = 'Open office desks and chairs';
  for (const mesh of sc.instances(partsOf(officeEnvelope()), officeWalls, { cast: false })) mesh.name = 'Glazed office walls and columns';
  for (const mesh of sc.instances(partsOf(officeEnvelope(true)), atriumWalls, { cast: false })) mesh.name = 'Double height commons windows';
}

function addStairEnclosures(group, track) {
  const walls = new Panels();
  const casing = new Panels();
  const satin = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.72 });
  const [first, second] = track.def.lapLines;
  for (const [from, to, limit] of [[first - 0.13, first + 1.9, 19.25], [second + 0.38, second + 2.0, ROOF + 0.24]]) {
    for (const side of [1, -1]) {
      const start = track.indexAtCp(from);
      const end = track.indexAtCp(to);
      let last;
      for (let i = start; i <= end; i++) {
        const lat = side * ((side > 0 ? track.hwL[i] : track.hwR[i]) + 3.2);
        const x = track.px[i] + track.lx[i] * lat;
        const z = track.pz[i] + track.lz[i] * lat;
        const floor = track.py[i] - 0.47;
        const ceil = Math.min(floor + 6.5, limit);
        const screen = [x, floor, z];
        const head = [x, ceil, z];
        const edge = [x, Math.min(ceil, floor + 0.77), z];
        const top = [x, floor + (ceil - floor) * 0.83, z];
        if (last) {
          walls.quad(last.screen, screen, head, last.head, 0xe5e3d9);
          casing.quad(last.screen, screen, edge, last.edge, 0xa4b1ae);
          casing.quad(last.top, top, head, last.head, 0xc4cbc4);
        }
        last = { screen, head, edge, top };
      }
    }
  }
  walls.attach(group, satin, { name: 'Stair enclosure walls' });
  const accents = casing.attach(group, satin, { name: 'Stair enclosure skirting' });
  if (accents) accents.material = accents.material.clone();
  if (accents) {
    accents.material.polygonOffset = true;
    accents.material.polygonOffsetFactor = -2;
    accents.material.polygonOffsetUnits = -1;
  }
}

function addWalkways(group, track) {
  const walks = new Panels();
  for (const [start, end] of [[4.0, 21.73], [24.35, 39.25]]) {
    const from = track.indexAtCp(start);
    const to = track.indexAtCp(end);
    for (const side of [1, -1]) {
      let last;
      for (let i = from; i <= to; i += 2) {
        const width = side > 0 ? track.hwL[i] : track.hwR[i];
        const pathPoint = (offset) => {
          const x = track.px[i] + track.lx[i] * side * (width + offset);
          const z = track.pz[i] + track.lz[i] * side * (width + offset);
          const y = start > 20
            ? Math.max(track.py[i] - 0.28, 11.15)
            : Math.max(track.py[i] - 0.2, track.terrainHeight(x, z) + 0.075);
          return [x, y, z];
        };
        const margin = Math.min(1, (i - from + 1) / 14, (to - i + 1) / 14);
        const near = pathPoint(0.13);
        let far = pathPoint(8.55 * margin);
        while ((Math.hypot(far[0], far[2]) < INNER || Math.hypot(far[0], far[2]) > OUTER)
                && Math.hypot(far[0] - near[0], far[2] - near[2]) > 0.2) {
          far = [near[0] + (far[0] - near[0]) * 0.8, far[1], near[2] + (far[2] - near[2]) * 0.8];
        }
        if (last) {
          const tint = start > 20 ? 0xd7d8d1 : 0xdbd4c3;
          walks.quad(last[0], near, far, last[1], tint);
        }
        last = [near, far];
      }
    }
  }
  walks.attach(group, new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: 0.79, metalness: 0.05,
  }), { name: 'Continuous interior concourse paving', receive: true });
}

function addBridgeDeck(group, track) {
  const deck = new Panels();
  const profile = (i) => {
    const at = (lat, depth) => [
      track.px[i] + track.lx[i] * lat,
      track.py[i] + track.ly[i] * lat - depth,
      track.pz[i] + track.lz[i] * lat,
    ];
    return [
      at(-track.hwR[i] - 0.05, 0.075), at(-track.hwR[i] + 0.12, 0.58),
      at(track.hwL[i] - 0.12, 0.58), at(track.hwL[i] + 0.05, 0.075),
    ];
  };
  let last;
  for (let i = 0; i <= track.N; i++) {
    const sample = i % track.N;
    const next = profile(sample);
    if (last && (track.bridge[sample] || track.bridge[mod(sample - 1, track.N)])) {
      deck.quad(last[0], next[0], next[1], last[1], 0xc1cbca);
      deck.quad(last[1], next[1], next[2], last[2], 0xced2ce);
      deck.quad(last[2], next[2], next[3], last[3], 0xc1cbca);
    }
    last = next;
  }
  deck.attach(group, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.72, metalness: 0.14, side: THREE.DoubleSide,
  }), { name: 'Service deck structure' });
}

function addEntryCommons(ctx) {
  const { track } = ctx;
  const sc = new Scenery(ctx);
  const i = track.indexAtCp(3.7);
  const yaw = track.yaw[i];
  const span = track.hwL[i] + track.hwR[i];
  const b = new ModelBuilder();
  b.add('stone', box(span + 5.7, 0.64, 3.75, 0.31, 2), { p: [0, 8.75, -0.15] });
  b.add('steel', box(span + 4.7, 0.22, 2.91, 0.1, 1), { p: [0, 8.35, -0.2] });
  b.add('light', box(span + 2.5, 0.086, 0.19, 0.025, 1), { p: [0, 8.22, -0.6] });
  for (const side of [-1, 1]) {
    const x = side * (span / 2 + 2.4);
    b.add('stone', box(0.57, 8.7, 2.65, 0.2, 2), { p: [x, 4.35, 0] });
    b.add('steel', box(0.3, 8.4, 0.21, 0.06, 1), { p: [x - side * 0.39, 4.2, -0.95] });
    b.add('light', box(0.15, 3.5, 0.11, 0.035, 1), { p: [x - side * 0.37, 3.45, -1.38] });
  }
  const model = b.build({
    stone: plastic(0xf2f0e7, 0.62), steel: plastic(0xa6b5bb, 0.47, 0.27),
    light: new THREE.MeshBasicMaterial({ color: 0xeaf6f2 }),
  }, { cast: false });
  model.name = 'Glazed entrance doorframe';
  sc.place(model, track.px[i], track.pz[i], { y: track.py[i] - 0.13, yaw, cast: false });
}

function addRing(ctx, exhibits) {
  const { group, track } = ctx;
  const { safe, deckCeiling } = routeClearance(track);
  const rail = new Panels();
  const glass = new Panels();
  const under = new Panels();
  const over = new Panels();

  for (const slab of SLABS) addFloor(under, over, safe, slab);
  addFacade(rail, glass, safe);

  const white = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.63, metalness: 0.1 });
  const concrete = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.9, emissive: 0x8f816e, emissiveIntensity: 0.42,
  });
  rail.attach(group, white, { name: 'Cantilevered white blades', receive: true });
  over.attach(group, white, { name: 'Ring floors and roof', receive: true });
  under.attach(group, concrete, { name: 'Polished concrete soffits' });
  const glazing = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.37,
    depthWrite: false, forceSinglePass: true, metalness: 0.06, roughness: 0.27,
  });
  glass.attach(group, glazing, { name: 'Continuous curved glazing' });
  addSolar(group, safe);
  addColumns(group, safe);
  addAtriumRibs(group, safe);
  addCeilingSpans(group, safe);
  addPerimeterRooms(group, safe);
  addOfficeBanks(ctx, exhibits);
  addWalkways(group, track);
  addStairEnclosures(group, track);
  addBridgeDeck(group, track);
  addEntryCommons(ctx);

  track.cameraCeiling = (x, z, floor) => {
    const radius = Math.hypot(x, z);
    const deck = deckCeiling(x, z, floor);
    if (radius < INNER || radius > OUTER) return deck;
    const sector = Math.floor(mod(Math.atan2(x, z), TAU) / STEP);
    const cell = INNER + 3 * Math.floor((radius - INNER) / 3);
    for (const top of SLABS) {
      const underside = top - 0.45;
      const outsideMezzanine = (top === 6.05 || top === 17.2) && cell >= INNER + 9 && cell < OUTER - 9;
      if (!outsideMezzanine && underside > floor + 1.45 && safe(sector, cell, Math.min(cell + 3, OUTER), underside, top, true)) return Math.min(deck, underside);
    }
    return deck;
  };
}

function addFootpaths(group, track) {
  const path = new Panels();
  const edge = new Panels();
  const point = (x, z) => [x, track.terrainHeight(x, z) + 0.055, z];
  const draw = (control, width) => {
    const curve = new THREE.CatmullRomCurve3(control.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const points = curve.getSpacedPoints(Math.ceil(curve.getLength() / 4));
    let prior;
    for (let i = 0; i < points.length; i++) {
      const { x, z } = points[i];
      const tangent = curve.getTangentAt(i / (points.length - 1));
      const across = (d) => point(x + tangent.z * d, z - tangent.x * d);
      const current = [across(-width / 2 - 0.12), across(-width / 2), across(width / 2), across(width / 2 + 0.12)];
      if (prior && track.roadDistance(x, z) > 3.5) {
        path.quad(prior[2], current[2], current[1], prior[1], 0xdad2bc);
        edge.quad(prior[1], current[1], current[0], prior[0], 0xbcb194);
        edge.quad(prior[3], current[3], current[2], prior[2], 0xbcb194);
      }
      prior = current;
    }
  };

  draw([[-58, 128], [-25, 98], [-8, 57], [13, 25], [43, 7], [96, -7], [138, -24]], 3.05);
  draw([[71, 120], [54, 90], [33, 76], [8, 57], [-38, 39], [-74, 11], [-96, -27], [-88, -69], [-68, -118]], 3.3);
  draw([[8, 57], [15, 92], [35, 114], [42, 133]], 2.65);
  draw([[-241, 116], [-244, 149], [-232, 193], [-204, 224], [-179, 239]], 3.9);
  const hardscape = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  path.attach(group, hardscape, { name: 'Courtyard footpaths', receive: true });
  edge.attach(group, hardscape, { name: 'Footpath edges' });
}

const POND_X = 33;
const POND_Z = -54;

function pondRadius(a) {
  return 1 + 0.07 * Math.sin(3 * a - 0.3) + 0.035 * Math.cos(5 * a + 0.4);
}

function addPond(group, track) {
  const rim = new Panels();
  const water = new Panels();
  const highlights = new Panels();
  let waterY = track.terrainHeight(POND_X, POND_Z) + 0.15;
  const at = (a, width = 1) => {
    const r = width * pondRadius(a);
    return [POND_X + 32 * r * Math.sin(a), POND_Z + 25 * r * Math.cos(a)];
  };
  for (let j = 0; j < 48; j++) {
    const [x, z] = at(j * TAU / 48);
    waterY = Math.max(waterY, track.terrainHeight(x, z) + 0.13);
  }
  const point = (a, width = 1, shore = false) => {
    const [x, z] = at(a, width);
    return [x, shore ? track.terrainHeight(x, z) + 0.08 : waterY, z];
  };

  for (let j = 0; j < 48; j++) {
    const a = j * TAU / 48;
    const b = (j + 1) * TAU / 48;
    rim.quad(point(b, 1.18, true), point(a, 1.18, true), point(a), point(b), 0xbab997);
    water.quad(point(b), point(a), [POND_X, waterY, POND_Z], [POND_X, waterY, POND_Z], [
      0x74b2aa, 0x6ba5a1, 0x359591, 0x359591,
    ]);
  }

  const rng = makeRng(71);
  for (let i = 0; i < 22; i++) {
    const x = POND_X + rng.range(-21, 18);
    const z = POND_Z + rng.range(-13, 13);
    const width = rng.range(0.9, 5.2);
    const depth = rng.range(0.11, 0.26);
    const y = waterY + 0.01;
    highlights.quad([x, y, z], [x - width / 2, y, z + depth], [x + width / 2, y, z + depth], [x + width, y, z], 0x9fd6c9);
  }
  rim.attach(group, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, side: THREE.DoubleSide }), { name: 'Pond shore' });
  water.attach(group, new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 0.25, roughness: 0.38, side: THREE.DoubleSide,
    emissive: 0x163e4a, emissiveIntensity: 0.38,
  }), { name: 'Reflecting pond' });
  highlights.attach(group, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide,
  }), { name: 'Pond highlights' });
}

function addRainbow(sc) {
  const stage = new ModelBuilder();
  const colors = [0x66b352, 0xf4ce53, 0xeb9151, 0xe55459, 0xa477b4, 0x529dd8];
  for (let index = 0; index < colors.length; index++) {
    const depth = -7.5 + index * 3;
    const points = [];
    for (let j = 0; j <= 24; j++) {
      const angle = Math.PI * j / 24;
      points.push([15 * Math.cos(angle), 0.52 + 13.3 * Math.sin(angle), depth]);
    }
    stage.add(String(index), tube(points, 0.78, 24, 10));
  }
  stage.add('pad', box(37.5, 0.42, 23.5, 0.2, 1), { p: [0, 0.13, 0] });
  stage.add('trim', box(40.5, 0.16, 26.5, 0.06, 1), { p: [0, -0.05, 0] });
  const materials = Object.fromEntries(colors.map((color, index) => [String(index), plastic(color, 0.57)]));
  materials.pad = plastic(0xe7e4d7, 0.76);
  materials.trim = plastic(0x8b9684, 0.77);
  const model = stage.build(materials);
  model.name = 'Courtyard Rainbow Stage';
  sc.place(model, -63, 59, { yaw: -0.56, lift: 0.15 });
}

function addTrees(sc) {
  const orchard = [];
  const track = sc.track;
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 7; col++) {
      const x = -111 + row * 11 + sc.rng.range(-0.9, 0.9);
      const z = -81 + col * 10 + sc.rng.range(-0.9, 0.9);
      if (Math.hypot(x, z) > 126 || (x > -91 && z > -52 && z < -18)) continue;
      orchard.push({ x, y: track.terrainHeight(x, z), z });
    }
  }

  const keepTrees = (x, z) => {
    const r = Math.hypot(x, z);
    if (r > 242) return (z < 225 || Math.abs(x) > 225) && !(x < -160 && x > -230 && z > 260);
    if (r > 126) return false;
    if (Math.hypot((x - POND_X) * 0.8, z - POND_Z) < 33) return false;
    if (Math.hypot(x + 63, z - 59) < 31 || (x < -44 && z < -10 && z > -87)) return false;
    return true;
  };
  const parkland = sc.scatter({ count: 175, min: 19, max: 150, minGap: 7, where: keepTrees });
  const olive = [];
  const oaks = [];
  parkland.forEach((p, index) => (index % 3 === 0 ? olive : oaks).push(p));

  sc.instances(partsOf(roundTree(8, { h: 6.3, leafA: 0x6c924a, leafB: 0x93b24e })), orchard, {
    yaw: 'random', scale: [0.82, 1.13], cast: false,
  });
  sc.instances(partsOf(roundTree(62, { h: 8.7, leafA: 0x51765a, leafB: 0x7ea85f })), olive, {
    yaw: 'random', scale: [0.88, 1.22], cast: false,
  });
  sc.instances(partsOf(roundTree(23, { h: 10.4, leafA: 0x4d763d, leafB: 0x76a853 })), oaks, {
    yaw: 'random', scale: [0.71, 1.38], cast: false,
  });
}

function addVisitorCenter(sc) {
  const x = 15;
  const z = 325;
  if (sc.track.roadDistance(x, z) < 33) return;
  const shell = new ModelBuilder();
  shell.add('stone', box(51, 0.72, 24.4, 0.25, 2), { p: [0, 0.04, 0] });
  shell.add('stone', box(12, 8.1, 14.3, 0.32, 2), { p: [15, 4.09, -2.8] });
  shell.add('stone', box(9.8, 8.1, 12.6, 0.32, 2), { p: [-15.4, 4.09, -3.55] });
  shell.add('roof', box(53.5, 0.52, 26.4, 0.24, 2), { p: [0, 8.22, 0] });
  shell.add('dark', box(50.8, 0.19, 24.9, 0.07, 1), { p: [0, 7.98, 0] });
  const glazing = new THREE.MeshStandardMaterial({
    color: 0x83adbc, transparent: true, opacity: 0.45, depthWrite: false,
    metalness: 0.14, roughness: 0.41,
  });
  shell.add('glass', new THREE.BoxGeometry(44.2, 7.5, 20.6), { p: [0, 4.12, 0] });
  for (let i = -4; i <= 4; i++) {
    shell.add('mullions', new THREE.BoxGeometry(0.075, 7.3, 0.12), { p: [i * 4.85, 4.1, 10.34] });
  }
  shell.add('furniture', box(16.6, 1.0, 4.4, 0.15, 2), { p: [0, 1.5, 3.9] });

  const model = shell.build({
    stone: plastic(0xe2ddd0, 0.8), roof: plastic(0xebedf0, 0.48, 0.28),
    glass: glazing, dark: plastic(0x48535a, 0.57),
    mullions: plastic(0xd4dde1, 0.65), furniture: plastic(0xb99e7d, 0.68),
  }, { cast: false });
  model.name = 'Visitor Pavilion';
  sc.place(model, x, z, { yaw: 2.88, cast: false });
}

function addNeighborhood(sc) {
  const rng = makeRng(521);
  const { group, track } = sc;
  const riseMat = plastic(0x839963, 1);
  const rise = (x, z, sizeX, peak, sizeZ) => {
    const base = track.terrainHeight(x, z) - 0.8;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 10, 0, TAU, 0, Math.PI / 2 + 0.08), riseMat);
    mesh.scale.set(sizeX, peak, sizeZ);
    mesh.position.set(x, base, z);
    group.add(mesh);
    return (dx, dz) => base + peak * Math.sqrt(Math.max(0, 1 - (dx / sizeX) ** 2 - (dz / sizeZ) ** 2));
  };
  const canopy = [];
  for (const [radius, angle] of [[289, 0.96], [297, 2.27], [320, 3.78], [301, 5.04], [309, 5.75]]) {
    const [cx, , cz] = polar(radius, 0, angle);
    if (track.roadDistance(cx, cz) < 38) continue;
    const land = rise(cx, cz, 49, 10, 43);
    for (let i = 0; i < 9; i++) {
      const dx = rng.range(-31, 31);
      const dz = rng.range(-27, 27);
      const x = cx + dx;
      const z = cz + dz;
      if (canopy.some(p => Math.hypot(x - p.x, z - p.z) < 9)) continue;
      canopy.push({ x, y: land(dx, dz) - 0.12, z });
    }
  }
  sc.instances(partsOf(roundTree(81, { h: 23.3, leafA: 0x497443, leafB: 0x8a9d53 })), canopy, {
    yaw: 'random', scale: [0.89, 1.22], cast: false,
  });

  const offices = [
    { angle: 1.19, radius: 353, w: 49, d: 24, floors: 3, color: 0xd6d4c2 },
    { angle: 2.95, radius: 324, w: 64, d: 26, floors: 3, color: 0xb5c0bd },
    { angle: 4.49, radius: 337, w: 52, d: 25, floors: 3, color: 0xd9d7ce },
  ];
  for (const [index, { angle, radius, ...design }] of offices.entries()) {
    const [x, , z] = polar(radius, 0, angle);
    if (track.roadDistance(x, z) < 26) continue;
    const office = campusBlock(index + 56, { ...design, accent: 0x738e91 });
    office.name = 'Low Silicon Valley research offices';
    const land = rise(x, z, 66, 11, 55);
    const foundation = new THREE.Mesh(box(design.w + 1.3, 3.4, design.d + 1.3, 0.12, 1), plastic(0x9aa5a2, 0.85));
    foundation.position.y = -1.74;
    office.add(foundation);
    sc.place(office, x, z, { y: land(0, 0) + 0.16, yaw: angle + Math.PI + 0.22, cast: false });
  }
}

function addFoothills(group) {
  const ground = new THREE.Mesh(new THREE.CircleGeometry(740, 128), plastic(0x859d60, 1));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -11;
  ground.name = 'Regional ground beyond the campus';
  group.add(ground);
  const hills = new Panels();
  const colorMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const palettes = [
    [0xa2ad98, 0x6b8773, 0x92aa93],
    [0x95a27f, 0x788d68, 0x959878],
    [0x84936c, 0x738862, 0x9e9b75],
  ];
  for (let layer = 0; layer < palettes.length; layer++) {
    const [bottom, face, ridge] = palettes[layer];
    const rng = makeRng(202 + layer * 31);
    const phase = rng.range(0, TAU);
    const near = 410 + 93 * (palettes.length - 1 - layer);
    const profile = (a) => {
      const folds = 0.46 + Math.cos(a * 3.0 + phase) * 0.22 + Math.sin(a * 6 - 0.75) * 0.14 + Math.sin(a * 13) * 0.025;
      const crest = near + 48 + Math.sin(a * 4 + phase) * 22;
      return [
        polar(near - 55 + 16 * Math.sin(a * 5 + phase), -4, a),
        polar(near + 6 + Math.sin(a * 9) * 10, 3 + folds * (17 + 7 * (2 - layer)), a),
        polar(crest, 17 + folds * (52 + 23 * (2 - layer)), a),
        polar(crest + 110, -5, a),
      ];
    };
    for (let i = 0; i < 192; i++) {
      const p = profile(i / 192 * TAU);
      const q = profile((i + 1) / 192 * TAU);
      hills.quad(p[0], q[0], q[1], p[1], [bottom, bottom, face, face]);
      hills.quad(p[1], q[1], q[2], p[2], [face, face, ridge, ridge]);
      hills.quad(p[2], q[2], q[3], p[3], [ridge, ridge, bottom, bottom]);
    }
  }
  hills.attach(group, colorMat, { name: 'Santa Clara foothills' });
}

export function decorateCampus(ctx, exhibits = []) {
  const sc = new Scenery(ctx, 17);
  addRing(ctx, exhibits);
  addFootpaths(ctx.group, ctx.track);
  addPond(ctx.group, ctx.track);
  addRainbow(sc);
  addTrees(sc);
  addVisitorCenter(sc);
  addNeighborhood(sc);
  addFoothills(ctx.group);
}
