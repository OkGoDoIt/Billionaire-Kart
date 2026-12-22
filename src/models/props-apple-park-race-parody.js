/* Oversized product demos with a driving line running through each one. */
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { Scenery } from '../render/scenery.js';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cyl, glow, plastic, torus, tube } from './build.js';

const ink = plastic(0x182132, 0.47);
const metal = plastic(0xb9cdca, 0.42, 0.3);
const paper = plastic(0xf8faf3, 0.68);
const coral = plastic(0xef5d71, 0.49);
const font = 'Arial Black, Arial, sans-serif';

function block(b, material, size, position, corners = 0.08, rotation) {
  b.add(material, box(...size, corners, 1), { p: position, r: rotation });
}

function panel(group, name, subtitle, {
  size: [width, height], position, color = '#64f0cc', bg = '#182132', artwork,
}) {
  const tex = canvasTex(1024, 288, (g, w, h) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = color;
    g.fillRect(0, 0, w, 13);
    if (artwork) artwork(g, w, h);
    const x = artwork ? 620 : w / 2;
    const maxW = artwork ? 735 : 962;
    fitText(g, name, x, subtitle ? 107 : 150, maxW, 142, 126, font);
    if (subtitle) fitText(g, subtitle, x, 219, maxW, 81, 82, font, { fill: color });
  }, { repeat: false });
  const sign = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: tex, toneMapped: false }));
  sign.name = name;
  sign.position.set(...position);
  sign.rotation.y = Math.PI;
  group.add(sign);
  return sign;
}

function place(ctx, cp, build) {
  const { track } = ctx, s = track.sAtCp(cp);
  const p = track.pointAt(s, 0, {}), edge = Math.max(track.hwL[track.indexAtCp(cp)], track.hwR[track.indexAtCp(cp)]);
  const prop = build(edge, s);
  new Scenery(ctx).place(prop, p.x, p.z, { y: p.y, yaw: track.yawAt(s), cast: false });
  return prop;
}

function aperture(b, x, y, z) {
  for (const [dx, dy] of [[-0.5, 0.47], [0.5, 0.47], [-0.5, -0.47], [0.5, -0.47]]) {
    block(b, 'light', [0.37, 0.09, 0.09], [x + dx * 0.74, y + dy, z]);
    block(b, 'light', [0.09, 0.37, 0.09], [x + dx, y + dy * 0.69, z]);
  }
}

export function unboxingGate(ctx, cp) {
  place(ctx, cp, edge => {
    const b = new ModelBuilder(), side = edge + 1.8, span = side * 2;
    for (const x of [-side, side]) {
      block(b, 'paper', [1.2, 2.51, 23.4], [x, 0.63, 7.9], 0.31);
      block(b, 'ink', [0.15, 0.24, 20.7], [x - Math.sign(x) * 0.57, 1.48, 7.9]);
      block(b, 'metal', [0.36, 5.32, 0.42], [x, 3.49, 0.15], 0.08, [-0.25, 0, 0]);
      block(b, 'metal', [0.36, 5.32, 0.42], [x, 3.49, 4.3], 0.08, [0.25, 0, 0]);
    }
    block(b, 'paper', [span + 1.21, 0.62, 11.3], [0, 7.99, 5.4], 0.29, [-0.36, 0, 0]);
    block(b, 'paper', [span + 1.12, 4.25, 2.2], [0, 7.55, 0], 0.42, [0.12, 0, 0]);
    block(b, 'ink', [span - 0.77, 3.55, 0.29], [0, 7.73, -1.13], 0.14);
    block(b, 'pull', [3.25, 0.48, 0.31], [0.8, 9.72, 0.42], 0.14);
    const adapterX = side + 3.8;
    block(b, 'ink', [6.34, 0.84, 6.1], [adapterX, 0.45, -6], 0.19);
    block(b, 'paper', [4.85, 4.72, 3.62], [adapterX, 3.13, -6], 0.52);
    block(b, 'ink', [1.62, 0.43, 0.18], [adapterX, 4.2, -7.81], 0.11);
    for (const x of [-0.67, 0.67]) {
      block(b, 'metal', [0.41, 1.59, 0.78], [adapterX + x, 6.19, -5.82], 0.06);
    }
    const group = b.build({ ink, metal, paper, pull: plastic(0x57b693) }, { cast: false });
    panel(group, 'UNBOX THIN AIR', 'CHARGER SOLD SEPARATELY', {
      size: [span - 0.85, 3.49], position: [0, 7.73, -1.305], color: '#b4ffbc',
      artwork(g) {
        const finish = g.createLinearGradient(100, 30, 259, 270);
        finish.addColorStop(0, '#f6a7df'); finish.addColorStop(0.6, '#7066bb'); finish.addColorStop(1, '#2b314e');
        g.fillStyle = finish;
        g.beginPath(); g.roundRect(67, 45, 151, 219, 29); g.fill();
        g.fillStyle = '#e2bafb'; g.beginPath(); g.roundRect(79, 55, 74, 70, 13); g.fill();
        g.fillStyle = '#202840';
        for (const [x, y] of [[99, 75], [131, 87], [101, 107]]) {
          g.beginPath(); g.arc(x, y, 12, 0, Math.PI * 2); g.fill();
        }
      },
    });
    panel(group, '$19', 'PLUG', { size: [4.31, 1.86], position: [adapterX, 2.66, -7.82], color: '#b4ffbc' });
    return group;
  });
}

export function miniPowerGate(ctx, cp) {
  const { THREE, track, view, anim } = ctx, s = track.sAtCp(cp);
  const boost = track.boosts.find(pad => pad.s0 === s);
  const offset = boost.lat;
  const center = boost.len / 2;
  const status = new MeshBasicMaterial({ color: 0x72d5b2, toneMapped: false });
  place(ctx, cp, edge => {
    const b = new ModelBuilder(), support = edge + 0.65;
    for (const x of [-support, support]) {
      block(b, 'dark', [0.75, 4.8, 1.0], [x, 2.34, 0]);
      block(b, 'metal', [1.2, 0.4, 1.8], [x, 0.26, 0]);
    }
    block(b, 'metal', [support * 2 + 2.15, 2.0, 8.8], [0, 5.75, 2.55], 0.48);
    block(b, 'dark', [support * 2 + 0.58, 0.25, 7.7], [0, 4.74, 2.55], 0.09);
    for (const x of [-8.4, -6.3]) {
      block(b, 'dark', [1.7, 0.43, 0.11], [x, 5.88, -1.87], 0.16);
      block(b, 'port', [1.17, 0.105, 0.04], [x, 5.88, -1.965], 0.032);
    }
    b.add('dark', cyl(0.13, 0.13, 0.08, 18), { p: [-5.35, 5.87, -1.88], r: [Math.PI / 2, 0, 0] });
    b.add('button', cyl(1.04, 1.04, 0.15, 36), { p: [offset, 4.56, center] });
    b.add('button', torus(1.24, 0.09, 6, 32), { p: [offset, 4.46, center], r: [Math.PI / 2, 0, 0] });
    const group = b.build({ metal, dark: ink, button: status, port: plastic(0x768590) }, { cast: false });
    panel(group, 'MAC MINI. MAX CRAWL.', 'THE BUTTON’S ON THE BOTTOM', {
      size: [12.35, 1.77], position: [2.96, 5.78, -1.87], color: '#8bffcc',
    });
    return group;
  });
  const paint = new PlaneGeometry(1, 1, 4, 4), p = {};
  const vertices = paint.attributes.position, uv = paint.attributes.uv;
  for (let i = 0; i < vertices.count; i++) {
    track.pointAt(s - 6 + (uv.getY(i) - 0.5) * 6.6, offset + (0.5 - uv.getX(i)) * 6.1, p, 0.035);
    vertices.setXYZ(i, p.x, p.y, p.z);
  }
  paint.computeBoundingSphere();
  const map = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#104b47';
    g.beginPath(); g.roundRect(9, 9, w - 18, h - 18, 31); g.fill();
    g.lineWidth = 14; g.lineCap = 'round'; g.strokeStyle = '#99ffd4';
    g.beginPath(); g.arc(128, 131, 59, -Math.PI / 2 + 0.63, Math.PI * 1.5 - 0.63); g.stroke();
    g.beginPath(); g.moveTo(128, 57); g.lineTo(128, 126); g.stroke();
  }, { repeat: false });
  ctx.group.add(new Mesh(paint, new MeshBasicMaterial({ map, transparent: true, toneMapped: false, side: THREE.DoubleSide })));
  anim.push((dt, time) => {
    const pressed = view.race.karts.some(kart => kart.lastBoostPad === boost);
    status.color.setHex(pressed ? 0xffffb4 : 0x77e6bd);
    status.color.multiplyScalar(pressed ? 1.36 : 0.86 + 0.1 * Math.sin(time * 4));
  });
}

export function faceScannerGate(ctx, cp) {
  place(ctx, cp, edge => {
    const b = new ModelBuilder(), side = edge + 0.83;
    for (const x of [-side, side]) {
      block(b, 'metal', [1.16, 5.15, 1.4], [x, 2.49, 0], 0.25);
      block(b, 'light', [0.19, 4.0, 0.25], [x * 0.974, 2.66, -0.72]);
    }
    block(b, 'metal', [side * 2 + 1.68, 3.3, 2.1], [0, 6.62, 0], 0.42);
    block(b, 'ink', [side * 2 - 0.65, 2.64, 0.26], [0, 6.61, -1.1], 0.24);
    block(b, 'ink', [9.8, 2.24, 2.0], [0, 8.78, 0.06], 0.88);
    for (const x of [-2.86, 0, 2.86]) {
      b.add('light', torus(0.58, 0.115, 7, 24), { p: [x, 8.8, -0.947] });
      b.add('lens', cyl(0.51, 0.51, 0.35, 22), { p: [x, 8.8, -0.96], r: [Math.PI / 2, 0, 0] });
    }
    aperture(b, -side + 1.68, 6.6, -1.28);
    aperture(b, side - 1.68, 6.6, -1.28);
    const group = b.build({ ink, metal, light: glow(0xf487b5, 0.85), lens: plastic(0x375884, 0.22, 0.4) }, { cast: false });
    panel(group, 'FACE ID FAILED', 'PLEASE REMOVE YOUR FACE', {
      size: [side * 1.45, 2.61], position: [0, 6.61, -1.246], color: '#ffa4cf',
    });
    return group;
  });
}

export function faceScannerCart() {
  const b = new ModelBuilder();
  for (const x of [-0.96, 0.96]) {
    for (const z of [-0.56, 0.56]) b.add('ink', cyl(0.3, 0.3, 0.22, 12), { p: [x, 0.29, z], r: [0, 0, Math.PI / 2] });
  }
  block(b, 'metal', [2.26, 0.39, 1.88], [0, 0.64, 0], 0.28);
  block(b, 'metal', [0.37, 1.28, 0.38], [0, 1.31, 0], 0.16);
  // The dark lenses and tall pink arms should read from both sides as the cart turns.
  for (const x of [-0.96, 0.96]) {
    block(b, 'coral', [1.84, 1.19, 0.48], [x, 2.23, 0], 0.25, [0, x * 0.19, 0.04 * x]);
    block(b, 'lens', [1.52, 0.84, 0.53], [x, 2.24, 0], 0.24, [0, x * 0.19, 0.04 * x]);
    block(b, 'coral', [2.22, 0.17, 0.2], [x * 1.88, 2.43, 0.76], 0.073, [0, x * 1.2, 0]);
  }
  block(b, 'coral', [0.46, 0.23, 0.31], [0, 2.42, -0.03], 0.105);
  const glasses = b.build({ ink, metal, coral, lens: plastic(0x212c4b, 0.18, 0.44) });
  glasses.rotation.y = Math.PI / 2;
  const cart = new Group();
  cart.add(glasses);
  return cart;
}

export function freeAlbumCart() {
  const stand = new ModelBuilder();
  block(stand, 'ink', [2.56, 0.63, 1.31], [0, 0.45, 0], 0.26);
  for (const x of [-0.95, 0.95]) {
    for (const z of [-0.43, 0.43]) stand.add('ink', cyl(0.28, 0.28, 0.24, 12), { p: [x, 0.29, z], r: [0, 0, Math.PI / 2] });
  }
  block(stand, 'coral', [2.92, 2.9, 0.38], [0, 2.21, 0], 0.14);
  stand.add('ink', cyl(1.14, 1.14, 0.4, 34), { p: [0, 2.21, 0], r: [Math.PI / 2, 0, 0] });
  for (const z of [-0.216, 0.216]) {
    stand.add('groove', torus(0.87, 0.028, 6, 29), { p: [0, 2.21, z] });
    stand.add('gold', cyl(0.46, 0.46, 0.03, 25), { p: [0, 2.21, z], r: [Math.PI / 2, 0, 0] });
  }
  const sleeve = stand.build({ ink, coral, groove: plastic(0xa171a9), gold: plastic(0xffc66f) }, { cast: false });
  panel(sleeve, 'U2', '', { size: [0.65, 0.28], position: [0, 2.21, -0.234], bg: '#7a2749', color: '#ffca94' });
  const cart = new Group();
  sleeve.rotation.y = Math.PI / 2;
  cart.add(sleeve);
  return cart;
}

export function keynoteFinish(ctx, cp) {
  const receipts = [];
  place(ctx, cp, edge => {
    const b = new ModelBuilder(), side = edge + 2.15;
    for (const x of [-side, side]) {
      block(b, 'case', [2.36, 6.7, 2.4], [x, 3.36, 0.87], 0.25);
      for (const y of [1.1, 2.48, 3.84]) {
        b.add('speaker', cyl(0.64, 0.64, 0.08, 20), { p: [x, y, -0.38], r: [Math.PI / 2, 0, 0] });
        b.add('cone', cyl(0.25, 0.25, 0.11, 18), { p: [x, y, -0.41], r: [Math.PI / 2, 0, 0] });
      }
      b.add('lead', tube([[x, 5, 1.79], [x, 2.53, 2.5], [x * 1.11, 0.58, 3.2], [x * 1.3, 0.12, 5.0]], 0.11, 11, 6));
      const printer = x + Math.sign(x) * 1.48;
      block(b, 'case', [2.65, 2.73, 2.17], [printer, 1.39, 2.10], 0.29);
      block(b, 'cone', [2.44, 0.38, 2.14], [printer, 2.8, 2.10], 0.17);
      block(b, 'case', [1.99, 0.12, 0.55], [printer, 3.02, 1.73], 0.05);
    }
    block(b, 'case', [side * 2 + 1.1, 4.8, 1.25], [0, 7.48, 0.35], 0.3);
    block(b, 'light', [side * 1.94, 0.17, 0.17], [0, 5.11, -0.3]);
    const group = b.build({ case: ink, speaker: plastic(0x465565), cone: plastic(0x6d738a), light: glow(0xc99bff, 0.92), lead: ink }, { cast: false });
    panel(group, 'FINISH', 'ONE MORE THING … LAP 4 SOLD SEPARATELY', {
      size: [side * 2 - 0.14, 4.65], position: [0, 7.49, -0.29], color: '#e0baff', bg: '#261a36',
    });
    for (const [sign, title, note] of [[-1, 'TOTAL DUE', 'THREE LAPS'], [1, 'REFUND STATUS', 'STILL PROCESSING']]) {
      const x = sign * (side + 1.48);
      const slip = panel(group, title, note, { size: [2.07, 2.85], position: [x, 3.7, 1.92], bg: '#665047', color: '#ffe6a4' });
      slip.visible = false;
      receipts.push({ slip, x });
    }
    return group;
  });
  let revealedAt = null;
  ctx.anim.push((dt, time) => {
    if (revealedAt == null && ctx.view.race.karts.some(kart => kart.finished)) revealedAt = time;
    if (revealedAt == null) return;
    for (const [index, { slip, x }] of receipts.entries()) {
      const height = Math.max(0, Math.min(1, (time - revealedAt - index * 0.21) / 0.96));
      slip.visible = height > 0;
      slip.scale.y = height;
      slip.position.set(x, 3.08 + height * 1.38, 1.77 - height * 0.1);
      slip.rotation.x = -0.21 * height;
    }
  });
}

/* Small one-off vinyl wraps tucked between the product demos, like circuit sponsors. */
const barrierNotes = [
  [1.35, -1, 'WELCOME TO THE WALLED GARDEN'],
  [2.85, 1, 'BADGE SOLD SEPARATELY'],
  [4.53, 1, 'OPEN PLAN. CLOSED PLATFORM.'],
  [5.32, -1, 'THE FREE ALBUM IS MANDATORY'],
  [6.48, 1, 'BUY NOW. LINE UP AGAIN TOMORROW.'],
  [7.47, -1, 'FIVE BARS IN THE PRESS PHOTO'],
  [8.68, 1, 'WHEELS AVAILABLE AS A SERVICE'],
  [9.60, -1, 'GENIUS BAR: WAIT TIME 3 LAPS'],
  [10.47, -1, 'TERMS CHANGED MID-DRIFT'],
  [11.73, -1, 'BATTERY PACK. PANTS REQUIRED.'],
  [12.60, 1, 'IT JUST WORKS. TERMS APPLY.'],
  [13.47, 1, 'GREEN BUBBLES REPORT TO HR'],
  [14.66, -1, 'RIGHT TO REPAIRABLE EXCUSES'],
  [15.50, 1, 'DESIGNED IN CALIFORNIA'],
  [16.42, 1, 'EU LEFT ON READ'],
  [17.23, -1, 'PIT CREW. NOW IN BETA.'],
  [18.43, 1, 'I FOUND THIS ON THE WEB'],
  [19.50, 1, 'COURAGE JUNCTION: POP. ONE PORT'],
  [20.63, -1, 'THIS WALL IS IN THE ECOSYSTEM'],
  [21.90, 1, 'LAP 2. NOW WITH STAIRS.'],
  [23.21, 1, 'THE STAIRS NOW SUPPORT STAIRS'],
  [24.87, -1, 'INNOVATION BY REMOVAL'],
  [25.70, -1, 'COMING LATER THIS YEAR'],
  [26.50, 1, 'HUMAN IN THE LOOP. SKIPPED.'],
  [27.46, -1, 'THE BATTERY WAS IMPLIED'],
  [28.33, 1, 'TYPE LIGHTLY. PAY HEAVILY.'],
  [29.40, 1, '2X FASTER THAN AN HOUR AGO'],
  [30.24, -1, 'FOLD NEATLY ALONG THE INVOICE'],
  [31.95, 1, 'PUSH BUTTON. UNDER THE BUTTON.'],
  [32.60, -1, 'CRACKED? THAT’LL BE $549'],
  [33.36, 1, 'REPAIR ESTIMATE SOLD SEPARATELY'],
  [34.88, -1, 'STAGE MANAGER NEEDS A STAGE'],
  [35.50, -1, 'SIGN IN WITH APPLE. AGAIN.'],
  [36.02, 1, 'MEMORY PRICED BY THE GRAM'],
  [37.48, -1, 'ARRIVED AT THE WRONG DESTINATION'],
  [38.38, 1, 'ALL RIGHTS RESERVED FOR US'],
  [39.90, 1, 'ROOF ACCESS: PRO TIER ONLY'],
  [40.90, -1, 'THE SUN IS FREE. THE PANELS ARE NOT.'],
  [41.63, -1, 'EMERGENCY EXIT PRO'],
  [43.71, 1, 'RESERVED PARKING. CAR PENDING.'],
  [44.56, -1, 'NEVER MISS A NOTIFICATION ABOUT CLOSING THE RING'],
  [46.30, 1, 'ROLLING OUT NOW'],
  [47.80, -1, 'WIRELESS. SEE WIRE.'],
  [49.54, 1, 'BLINK TO ACCEPT ALL TERMS'],
  [51.84, 1, 'CABLES ASSEMBLE'],
  [52.50, -1, 'SOS VIA SATELLITE. EVENTUALLY.'],
  [53.12, -1, 'WHERE IT IS. WHO YOU ARE. $29.'],
  [54.38, 1, 'PLEASE WAIT WHILE WE INNOVATE'],
  [55.34, -1, 'END OF FREE TRIAL'],
  [57.60, 1, 'ONE MORE THING: THE DRIVE BACK'],
  [59.80, -1, 'UPDATE AVAILABLE. IT INSTALLED AT NOON.'],
  [61.50, 1, 'THANKS FOR VISITING. BUY AGAIN.'],
];

export function appleParkBarrierNotes({ THREE, track, group }) {
  const artworkHeight = 80, artworkWidth = 1024;
  const background = ['#204151', '#42314f', '#18394a'];
  const accent = ['#85f5d8', '#edb0ff', '#ffdc7f'];
  const tex = canvasTex(artworkWidth, artworkHeight * barrierNotes.length, g => {
    barrierNotes.forEach(([cp, , copy], index) => {
      const y = index * artworkHeight, floor = cp < 22 ? 0 : cp < 39 ? 1 : 2;
      g.fillStyle = background[floor];
      g.fillRect(0, y, artworkWidth, artworkHeight);
      g.fillStyle = accent[floor];
      g.fillRect(0, y + 5, 15, artworkHeight - 10);
      g.fillRect(artworkWidth - 15, y + 5, 15, artworkHeight - 10);
      fitText(g, copy, artworkWidth / 2, y + artworkHeight / 2, artworkWidth - 70, 57, 53, font, { fill: accent[floor] });
    });
  }, { repeat: false });
  const coords = [], uvs = [], indices = [], p = {};
  const segments = 7, width = 14;
  barrierNotes.forEach(([cp, side], index) => {
    const s = track.sAtCp(cp), start = coords.length / 3;
    for (let j = 0; j <= segments; j++) {
      const fraction = j / segments;
      const along = s + side * (fraction - 0.5) * width;
      const i = Math.round(along / track.ds);
      const edge = side > 0 ? track.hwL[i] : track.hwR[i];
      for (const [alt, v] of [[0.15, index + 0.97], [1, index + 0.03]]) {
        track.pointAt(along, (edge - 0.055) * side, p, alt);
        coords.push(p.x, p.y, p.z);
        uvs.push(fraction, 1 - v / barrierNotes.length);
      }
      if (j) {
        const vertex = start + j * 2;
        indices.push(vertex - 2, vertex + 1, vertex - 1, vertex - 2, vertex, vertex + 1);
      }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  const mat = new MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false });
  // the notes face the road; from behind, through the glass, they are plain, never mirrored lettering
  mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.009, 0.041, 0.069);'); };
  const wraps = new Mesh(geo, mat);
  wraps.name = 'Apple Park barrier wraps';
  group.add(wraps);
}
