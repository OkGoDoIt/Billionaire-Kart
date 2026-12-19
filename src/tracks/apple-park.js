/* Three trips around the same campus, from visitor plaza to solar roof. The
   service road beyond the rooftop finish brings karts down to the grid. */
import { Group } from 'three';
import { fbm, smoothstep } from '../core/util.js';
import { Scenery, partsOf } from '../render/scenery.js';
import { chevronBoard, cone3d, CROWD_TINTS, gantry, spectator } from '../models/props.js';
import { ModelBuilder, box, cyl, glow, loft, plastic, tube } from '../models/build.js';
import { canvasTex, fitText } from '../render/textures.js';
import { joinSolids } from '../render/solids.js';
import { appleParkCable, decorateGags } from '../models/props-apple-park-gags.js';
import { decorateCampus } from '../models/props-apple-park.js';
import { appleParkLab, decorateTitanTest, siriPatrol, titanPassPad } from '../models/props-apple-park-labs.js';
import { appleParkDetail, floppyForklift, velvetCaster } from '../models/props-apple-park-details.js';
import { keynoteFoldable } from '../models/props-apple-park-keynote.js';
import { appleParkBarrierNotes, unboxingGate, miniPowerGate, faceScannerGate, faceScannerCart, freeAlbumCart, keynoteFinish } from '../models/props-apple-park-race-parody.js';
import { appleParkPlazaParody, decorateSnowLeopardExit, snowLeopardFreeItems, snowLeopardUpgrade } from '../models/props-apple-park-plaza-parody.js';
import { appleParkGalleryParody, appleParkMapsRoad, galleryCrumb } from '../models/props-apple-park-gallery-parody.js';
import { appleParkRoofParody } from '../models/props-apple-park-roof-parody.js';
import { appleParkRoofEggs } from '../models/props-apple-park-roof-eggs.js';
import { antennaBoost, antennaObstacle, decorateAntennagate } from '../models/props-apple-park-antennagate.js';
import { appleParkBillboard } from '../models/props-apple-park-billboards.js';
import { gardenMedian, messagingGarden } from '../models/props-apple-park-garden.js';
import { liquidGlassDemo, liquidGlassLane } from '../models/props-apple-park-glass.js';
import { decorateRoofHeadliners } from '../models/props-apple-park-roof-headliners.js';
import { decorateSideload, sideloadBoost, sideloadMedian } from '../models/props-apple-park-sideload.js';
import { decorateVisionTheater } from '../models/props-apple-park-vision-theater.js';

function orbit(degrees, radius, y, w = 18) {
  const angle = degrees * Math.PI / 180;
  return { p: [radius * Math.sin(angle), y, radius * Math.cos(angle)], w };
}

const PATH = [
  { p: [-90, 0.36, 267], w: 21 },                   // 0  Visitor Plaza
  { p: [-23, 0.35, 267], w: 21 },
  { p: [49, 0.68, 256], w: 20 },
  { ...orbit(27, 238, 1.45, 20), wl: 19 },          // 3 orchard service lane
  orbit(35, 203, 1.86, 20),
  orbit(51, 179, 1.65),                            // 5  curved glass lobby
  orbit(73, 181, 1.2),
  orbit(88, 192, 1.42),
  orbit(101, 171, 1.1),                           // 8  store chicane
  orbit(117, 174, 1.18),
  orbit(139, 190, 1.4),
  orbit(161, 185, 1.48),
  orbit(180, 170, 1.06, 22),
  orbit(203, 163, 1.14, 24),
  orbit(217, 195, 1.4, 20),                       // 14 antitrust switchback
  orbit(228, 195, 1.38),
  orbit(245, 167, 1.55),
  orbit(265, 187, 1.65, 19),                       // 17 Caffè entrance sweeper
  orbit(286, 173, 1.8, 21),
  orbit(307, 191, 1.48, 19),                       // 19 garden-side drift
  orbit(326, 161, 1.67, 18),
  orbit(347, 169, 2.1, 19),                       // 21 start of the stairwell
  orbit(366, 180, 3.5, 20),                       // 22 lap 2 line
  orbit(381, 185, 8.7, 20),
  orbit(400, 192, 11.6, 19),                      // 24 level 2 gallery
  orbit(419, 177, 11.5),
  orbit(433, 158, 11.1),
  orbit(447, 159, 11.4),
  orbit(463, 195, 11.7),
  orbit(479, 196, 11.5, 25),
  orbit(503, 177, 11.05, 26),                     // 30 two lanes through the foldable demo
  orbit(530, 164, 11.17),
  orbit(550, 173, 11.45),
  orbit(570, 198, 11.75),
  orbit(585, 185, 11.6, 19),
  orbit(604, 174, 11.12, 21),
  orbit(628, 194, 11.05, 20),                      // 36 Design Gallery left-right-left
  orbit(646, 164, 11.4, 19),
  orbit(665, 190, 11.55, 18),
  orbit(683, 179, 12.2, 19),                      // 39 lap 3 line, roof access
  orbit(699, 166, 16.2, 19),
  orbit(718, 164, 22.0, 20),                      // 41 emergency exit into daylight
  orbit(738, 175, 26, 20),
  { ...orbit(752, 178, 26.6, 21), bank: 2 },          // 43 set up wide before the solar-bank apex
  { ...orbit(772, 198, 25.9, 22), bank: 2.8 },
  { ...orbit(793, 170, 25.45, 20), bank: 0.8 },       // 45 unwind before the exposed edge and watch rings
  orbit(814, 164, 25.5),                          // 46 inner solar rim
  orbit(834, 180, 26.8),
  { ...orbit(848, 200, 26.6), wr: 10.65 },          // 48 recovery apron on the mouse landing side
  orbit(863, 196, 25.65),
  orbit(878, 163, 25.25, 18),                     // 50 rooftop trick line
  orbit(897, 158, 25.8, 18),
  { ...orbit(925, 189, 26.4, 21), bank: 3.5 },        // 52 brake into the left turn before the fabric tunnel
  { ...orbit(941, 172, 26.0, 20), bank: 0.6 },
  { ...orbit(959, 174, 25.65, 20), bank: 0.65 },      // 54 straighten through the pocket
  { ...orbit(980, 193.5, 25.5, 22), bank: 3.6 },      // 55 choose a late apex to square up the finish boost
  { ...orbit(1003, 175.5, 25.9, 19), bank: 0.6 },     // 56 rooftop finish
  orbit(1020, 182, 25.5, 19),
  orbit(1035, 208, 23.5, 17),
  orbit(1035.5, 255, 17.0, 17),                   // service descent, after the finish
  { p: [-215, 12.3, 212], w: 18 },
  { p: [-224, 7.2, 248], w: 19 },
  { p: [-196, 2.4, 268], w: 20 },
  { p: [-143, 0.36, 267], w: 21 },
];

const STAIR_LINE = 22, ROOF_LINE = 39, FINISH_LINE = 56, CHECKOUT = 9.85, SPLIT_VIEW = 29.74;
const UNBOXING = 2.31, MINI_POWER = 31.96, FACE_SCANNER = 48.96;
const PIT_ITEMS = { at: 46.7, lats: [2.65, 5.15, 7.65] };
const EXHIBITS = [
  { gag: 'jobs', at: 3.35, side: -1, offset: 15.5, look: 70, scale: 1.35, floor: 0.1 },
  { gag: 'gatekeeper', at: 9.73, side: -1, offset: 6.5, look: 32, floor: 0.35 },
  { gag: 'bubbles', at: 13.55, side: 1, offset: 6.75, look: 34, floor: 0.35 },
  { gag: 'euro', at: 16.1, side: -1, offset: 6.6, look: 34, floor: 0.35 },
  { gag: 'pizza', at: 18.73, side: -1, offset: 8.2, look: 32, floor: 0.35 },
  { gag: 'accessories', at: 19.31, side: 1, offset: 6.6, look: 34, floor: 0.35 },
  { gag: 'ive', at: 24.78, side: -1, offset: 6.3, look: 35, scale: 1.08, floor: 11.65 },
  { gag: 'air', at: 27.42, side: -1, offset: 6.9, look: 34, floor: 11.65 },
  { gag: 'repair', at: 33.54, side: -1, offset: 6.8, look: 47, floor: 11.65 },
  { gag: 'ram', at: 35.75, side: -1, offset: 5.9, look: 32, floor: 11.65 },
  { gag: 'dongles', at: 51.1, side: -1, offset: 6.0, look: 35, scale: 1.13, floor: 23.15 },
];
const LABS = [
  { gag: 'siri', at: 17.62, side: -1, offset: 6.0, look: 31, floor: 0.35 },
  { gag: 'talent', at: 26.12, side: -1, offset: 6.3, look: 30, floor: 11.65 },
  { gag: 'lawsuit', at: 38.05, side: 1, offset: 6.5, look: 34, floor: 11.65 },
  { gag: 'titan', at: 43.88, side: 1, offset: 8.2, look: 37, scale: 1.22, floor: 23.15 },
  { gag: 'cube', at: 52.9, side: -1, offset: 7.7, look: 39, scale: 1.12, floor: 23.15 },
];
const DETAILS = [
  { gag: 'cloth', at: 5.58, side: 1, offset: 4.55, look: 17, floor: 0.36 },
  { gag: 'mouse', at: 12.04, side: -1, offset: 4.4, look: 20, floor: 0.36 },
  { gag: 'stylus', at: 28.64, side: 1, offset: 4.45, look: 21, floor: 11.15 },
  { gag: 'shuffle', at: 34.2, side: -1, offset: 5.2, look: 20, floor: 11.15 },
];
const PLAZA_PARODY = [
  { gag: 'camp', at: 0.78, side: 1, offset: 11, look: 35, scale: 1.12, floor: 0 },
  { gag: 'u2', at: 5.11, side: -1, offset: 8.6, look: 37, scale: 1.05, floor: 0.36 },
  { gag: 'flavors', at: 6.27, side: 1, offset: 9.2, look: 34, scale: 1.05, floor: 0.36 },
  { gag: 'airpower', at: 10.72, side: 1, offset: 9, look: 36, scale: 1.1, floor: 0.36 },
  { gag: 'bigBrother', at: 12.99, side: -1, offset: 8.2, look: 35, scale: 1.04, floor: 0.36 },
  { gag: 'ipod', at: 15.35, side: -1, offset: 8.4, look: 35, scale: 1.05, floor: 0.36 },
  { gag: 'snowLeopard', at: 20.41, side: 1, offset: 6.5, look: 37, scale: 1.13 },
];
const GALLERY_PARODY = [
  { gag: 'pippin', at: 6.76, side: -1, offset: 7.8, look: 29, floor: 0.36 },
  { gag: 'thunderbolt', at: 25.55, side: 1, offset: 6.3, look: 30, floor: 11.15 },
  { gag: 'puck', at: 27.20, side: 1, offset: 6.3, look: 34, floor: 11.15 },
  { gag: 'butterfly', at: 27.9, side: 1, offset: 6.5, look: 27, floor: 11.15 },
  { gag: 'bend', at: 30.5, side: 1, offset: 6.2, look: 27, floor: 11.15 },
  { gag: 'beachball', at: 32.95, side: 1, offset: 6.7, look: 27, floor: 11.15 },
  { gag: 'thermal', at: 34.65, side: 1, offset: 6.7, look: 27, floor: 11.15 },
  { gag: 'lisa', at: 36.45, side: -1, offset: 7.5, look: 33, floor: 11.15 },
  { gag: 'maps', at: 37.43, side: -1, offset: 6.25, look: 45, floor: 11.15 },
  { gag: 'escape', at: 38.55, side: 1, offset: 6.6, look: 27, floor: 11.15 },
];
const ROOF_PARODY = [
  { gag: 'imacSolar', at: 42.86, side: -1, offset: 6.8, look: 35, floor: 23.15 },
  { gag: 'findMyKart', at: 46.06, side: -1, offset: 6.55, look: 39, floor: 23.15 },
  { gag: 'watchRings', at: 45.35, side: 0, offset: 0, look: 14 },
  { gag: 'satellite', at: 51.72, side: 1, offset: 6.6, look: 36, floor: 23.15 },
  { gag: 'darkSky', at: 52.98, side: 1, offset: 6.8, look: 38, floor: 23.15 },
  { gag: 'ipodWeatherPole', at: 54.82, side: 1, offset: 7.25, look: 40, floor: 23.15 },
];
const ROOF_EGGS = [
  { gag: 'batteryCage', at: 51.5, side: -1, offset: 7.0, look: 41, floor: 23.15 },
  { gag: 'powerButton', at: 52.3, side: -1, offset: 6.4, look: 36, floor: 23.15 },
  { gag: 'trashCanPro', at: 42.15, side: 1, offset: 7.05, look: 38, floor: 23.15 },
];
const CLEAR_FURNITURE = [SPLIT_VIEW, MINI_POWER].flatMap(at => [-1, 1].map(side => ({ at, side })));
const BILLBOARDS = [
  { gag: 'hoverRing', at: 1.6, side: 1, offset: 11.5, look: 44, floor: 0 },
  { gag: 'chandelier', at: 5.9, side: -1, offset: 8.3, look: 36, floor: 0.36 },
  { gag: 'pawnGold', at: 14.2, side: -1, offset: 4.8, look: 36, floor: 0.36 },
  { gag: 'standTruck', at: 19.73, side: 1, offset: 12.7, look: 36, floor: 0.36 },
  { gag: 'wheels', at: 48.6, side: 1, offset: 9.2, look: 38, floor: 23.15 },
  { gag: 'aiPitCrew', at: 46.7, side: 1, offset: 9, look: 38, floor: 23.15 },
];

function gate(ctx, at, name, accent, { lights = false, doors = false } = {}) {
  const { track, view } = ctx;
  const s = track.sAtCp(at), i = track.indexAtCp(at);
  const p = track.pointAt(s, 0, {});
  const sc = new Scenery(ctx);
  const span = track.hwL[i] + track.hwR[i] + 1.5;
  if (lights) {
    const arch = gantry(span, name, { color: 0x103741, color2: accent });
    sc.place(arch, p.x, p.z, { y: p.y, yaw: track.yawAt(s) });
    view.startLights = arch.userData.lights;
    return;
  }
  const b = new ModelBuilder();
  b.add('trim', box(span + 3.6, 0.36, 1.1, 0.16, 1), { p: [0, 5.5, 0] });
  for (const side of [-1, 1]) {
    const x = side * (span / 2 + 0.8);
    b.add('post', box(0.55, 5.8, 1.1, 0.21, 1), { p: [x, 2.9, 0] });
    b.add('accent', box(0.61, 3.1, 0.44, 0.15, 1), { p: [x, 3.3, -0.54] });
    if (doors) {
      b.add('post', box(0.45, 5.35, 4.1, 0.13, 1), { p: [x + side * 0.64, 2.7, 1.75], r: [0, side * 0.24, 0] });
      b.add('trim', box(0.54, 0.17, 2.4, 0.07, 1), { p: [x + side * 0.65, 2.45, 1.82], r: [0, side * 0.24, 0] });
    }
  }
  const arch = b.build({ trim: plastic(0xf5faf4), post: plastic(0x244449), accent: plastic(accent) });
  const tex = canvasTex(1024, 160, g => {
    g.fillStyle = '#122f35'; g.fillRect(0, 0, 1024, 160);
    g.fillStyle = '#' + accent.toString(16).padStart(6, '0');
    g.fillRect(0, 0, 38, 160); g.fillRect(986, 0, 38, 160);
    fitText(g, name, 512, 79, 895, 122, 118, 'system-ui, sans-serif');
  }, { repeat: false });
  const label = new ctx.THREE.Mesh(new ctx.THREE.PlaneGeometry(13.76, 2.15),
    new ctx.THREE.MeshBasicMaterial({ map: tex }));
  // Face the road behind this gate, where the driver sees it.
  label.rotation.y = Math.PI;
  label.position.set(0, 5.85, -0.62);
  arch.add(label);
  sc.place(arch, p.x, p.z, { y: p.y, yaw: track.yawAt(s) });
}

function stairRails(ctx, from, to, tint) {
  const { track, THREE, group } = ctx;
  const a = track.sAtCp(from), b = track.sAtCp(to);
  const count = Math.floor((b - a) / 2.8);
  const stairs = new THREE.InstancedMesh(
    new THREE.BoxGeometry(2.2, 0.33, 2.46),
    new THREE.MeshStandardMaterial({ color: tint, roughness: 0.7 }), count * 2,
  );
  const step = new THREE.Object3D();
  for (let k = 0; k < count; k++) {
    const s = a + k * (b - a) / count;
    const i = Math.round(s / track.ds);
    for (const [j, lat] of [[0, track.hwL[i] + 1.9], [1, -track.hwR[i] - 1.9]]) {
      track.pointAt(s, lat, step.position, 0.12);
      step.rotation.y = track.yawAt(s);
      step.updateMatrix();
      stairs.setMatrixAt(k * 2 + j, step.matrix);
    }
  }
  stairs.receiveShadow = true;
  group.add(stairs);
}

function terraceGround(x, z) {
  const radius = Math.hypot(x, z);
  const undulation = (fbm(x * 0.008, z * 0.008, 3, 27) - 0.5);
  return undulation * (0.9 + smoothstep(225, 430, radius) * 18) - 0.48;
}

function plazaGallery(ctx, sc) {
  const b = new ModelBuilder(), people = [];
  for (const [x, z, count] of [[-58, 236, 11], [-17, 233, 11], [19, 231, 10]]) {
    const y = ctx.track.terrainHeight(x, z);
    b.add('stone', box(count * 2.5 + 5, 0.55, 9.5, 0.24, 1), { p: [x, y + 0.08, z] });
    for (const side of [-1, 1]) {
      b.add('caps', box(1.1, 0.66, 9, 0.3, 1), { p: [x + side * (count * 1.25 + 1.6), y + 0.34, z] });
    }
    for (let i = 0; i < count; i++) {
      const ox = (i - (count - 1) / 2) * 2.5 + sc.rng.range(-0.45, 0.45);
      people.push({ x: x + ox, y: y + 0.35, z: z + sc.rng.range(-3.6, 3.65), yaw: sc.rng.range(-0.52, 0.52) });
    }
  }
  ctx.group.add(b.build({ stone: plastic(0xe0e0d2, 0.76), caps: plastic(0x8fa19c, 0.67) }, { cast: false, receive: true }));
  sc.instances(partsOf(spectator()), people, { scale: [1.25, 1.65], tints: CROWD_TINTS, cast: false });
}

function solarCableCrossing(ctx, sc) {
  const { THREE, track } = ctx, [ramp] = track.ramps;
  const s = ramp.s1 + 1.8, p = track.pointAt(s, ramp.lat, {});
  const b = new ModelBuilder();
  // The raised lane clears these rooftop feeder conduits. The lane alongside
  // remains level, with curbs separating the cables from the safe line.
  for (const z of [-0.65, 0, 0.65]) {
    b.add('cable', box(5.7, 0.28, 0.35, 0.12, 1), { p: [0, 0.15, z] });
  }
  for (const x of [-3.1, 2.99]) {
    b.add('case', box(0.64, 0.36, 2.36, 0.1, 1), { p: [x, 0.19, 0] });
    b.add('marker', box(0.65, 0.07, 1.1, 0.025, 1), { p: [x, 0.38, 0] });
  }
  for (const x of [-2, 0, 2]) b.add('case', box(0.16, 0.31, 1.86, 0.045, 1), { p: [x, 0.155, 0] });
  const crossing = b.build({ cable: plastic(0x274c5b), case: plastic(0x3a5660), marker: plastic(0xfaca60) });
  sc.place(crossing, p.x, p.z, { y: p.y, yaw: track.yawAt(s), cast: false });

  const takeoff = track.pointAt(ramp.s0, ramp.lat, {});
  const mouse = new ModelBuilder();
  mouse.add('shell', loft([
    { z: -0.45, w: 0.025, h: 0.02, y: 0.02 },
    { z: 0.56, w: 2.72, h: 0.12, y: 0.03 },
    { z: 3.47, w: 3.2, h: 0.28, y: 0.17 },
    { z: 6.45, w: 3.35, h: 0.38, y: 0.51 },
    { z: 9.55, w: 3.16, h: 0.58, y: 1.08 },
    { z: 10.5, w: 1.93, h: 0.5, y: 1.03 },
    { z: 11.05, w: 0.025, h: 0.03, y: 0.51 },
  ], 24, 3));
  for (const x of [-3.02, 3.02]) {
    mouse.add('feet', box(0.31, 0.18, 2.89, 0.075, 1), { p: [x, 1.01, 6.63], r: [-0.25, 0, 0] });
  }
  mouse.add('port', box(0.95, 0.37, 0.58, 0.16, 2), { p: [0.02, 1.45, 9.96] });
  mouse.add('shell', box(0.67, 0.42, 1.0, 0.16, 2), { p: [0.02, 1.47, 10.38] });
  mouse.add('lamp', box(0.18, 0.07, 0.64, 0.027, 1), { p: [-2.99, 0.48, 3.96] });
  mouse.add('lead', tube([[0.02, 1.46, 10.65], [0, 0.77, 11.58], [-1.7, 0.26, 11.78], [-3.32, 0.22, 12.67], [-3.82, 0.23, 13.5]], 0.128, 20, 8));
  const underside = mouse.build({ shell: plastic(0xeef1eb, 0.36, 0.2), feet: plastic(0x515b58), port: plastic(0x263e46), lamp: glow(0xff8b80, 1.15), lead: plastic(0x373c43) });
  sc.place(underside, takeoff.x, takeoff.z, { y: takeoff.y - 0.2, yaw: track.yawAt(ramp.s0 + 3.6), cast: false });

  const deck = new THREE.PlaneGeometry(1, 1, 6, 24);
  const vertices = deck.attributes.position, uv = deck.attributes.uv, vertex = {};
  for (let i = 0; i < vertices.count; i++) {
    const across = uv.getX(i), fraction = uv.getY(i), s = Math.min(ramp.s1 - 0.0001, ramp.s0 + fraction * ramp.len);
    const lat = ramp.lat + (1 - 2 * across) * ramp.half;
    track.pointAt(s, lat, vertex, track._rampHeight(s, lat, null) + 0.034);
    vertices.setXYZ(i, vertex.x, vertex.y, vertex.z);
  }
  deck.computeVertexNormals();
  const surface = canvasTex(512, 884, (g, w, h) => {
    g.fillStyle = '#e8eeea'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#9eb2b5';
    for (const x of [14, w - 25]) { g.beginPath(); g.roundRect(x, 11, 11, h - 22, 5); g.fill(); }
    g.fillStyle = '#2b4345';
    for (const x of [29, w - 53]) { g.beginPath(); g.roundRect(x, 125, 24, h - 244, 12); g.fill(); }
    g.fillStyle = '#526763'; g.beginPath(); g.ellipse(w / 2, h * 0.56, 61, 50, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#171d24'; g.beginPath(); g.arc(w / 2, h * 0.56, 25, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#db7772'; g.beginPath(); g.arc(w / 2, h * 0.56, 10, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#3590bd'; g.lineWidth = 25; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const position of [0.24, 0.8]) {
      const y = h * position;
      g.beginPath(); g.moveTo(w * 0.24, y + 0.04 * h); g.lineTo(w * 0.5, y - 0.035 * h); g.lineTo(w * 0.76, y + 0.04 * h); g.stroke();
    }
  }, { repeat: false });
  const drivingSurface = new THREE.Mesh(deck, new THREE.MeshStandardMaterial({ map: surface, roughness: 0.7, side: THREE.DoubleSide }));
  ctx.group.add(drivingSurface);

  const inverterS = ramp.s1 + 18, i = Math.round(inverterS / track.ds);
  const bay = track.pointAt(inverterS, -track.hwR[i] - 4.65, {});
  const approach = track.pointAt(ramp.s0 - 21, ramp.lat, {});
  const cabinet = new ModelBuilder();
  cabinet.add('frame', box(8.2, 0.43, 3.0, 0.13, 1), { p: [0, 0.21, 0] });
  for (const x of [-2.6, 0, 2.6]) {
    cabinet.add('case', box(2.42, 6.12, 2.52, 0.23, 1), { p: [x, 3.37, 0] });
    cabinet.add('frame', box(1.54, 2.82, 0.13, 0.08, 1), { p: [x, 2.23, 1.285] });
    for (let y = 1.15; y < 3.36; y += 0.3) {
      cabinet.add('case', new THREE.BoxGeometry(1.42, 0.066, 0.19), { p: [x, y, 1.39] });
    }
    cabinet.add('lamp', box(0.56, 0.09, 0.08, 0.026, 1), { p: [x - 0.44, 4.36, 1.28] });
  }
  const equipment = cabinet.build({ frame: plastic(0x52656a), case: plastic(0xdce4dc, 0.57, 0.13), lamp: glow(0x91ffd5, 0.8) });
  const tex = canvasTex(768, 132, g => {
    g.fillStyle = '#253734'; g.fillRect(0, 0, 768, 132);
    fitText(g, 'MOUSE CHARGING', 384, 64, 721, 101, 98, 'Arial Black, Arial, sans-serif', { fill: '#a7f9d9' });
  }, { repeat: false });
  const label = new THREE.Mesh(new THREE.PlaneGeometry(7.21, 1.24), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  label.position.set(0, 5.7, 1.32); equipment.add(label);
  sc.place(equipment, bay.x, bay.z, { y: 23.15, yaw: Math.atan2(approach.x - bay.x, approach.z - bay.z), cast: false });
}

/** The pit bay offers items while the other lane lines up the charging mouse. */
function solarPitLanes({ track, group, THREE }, sc) {
  const [ramp] = track.ramps;
  const lanes = [
    { display: PIT_ITEMS.lats[1] - 0.72, title: 'FREE ITEMS', color: '#8df9d5',
      arrows: [[46.24, PIT_ITEMS.lats[1]], [46.51, PIT_ITEMS.lats[1]]] },
    { display: ramp.lat, title: 'MOUSE JUMP', color: '#ffce70',
      arrows: [[46.26, ramp.lat], [46.55, ramp.lat], [46.83, ramp.lat], [47.98, -3.10, 0.22]] },
  ];
  const s = track.sAtCp(46.53), i = Math.round(s / track.ds);
  const p = track.pointAt(s, 0, {}), post = track.hwR[i] + 0.85, foot = 23.15 - p.y, height = 6.83;
  const gantry = new ModelBuilder();
  gantry.add('post', box(0.64, 7.64 - foot, 0.74, 0.13, 1), { p: [post, (7.64 + foot) / 2, -0.24] });
  gantry.add('post', box(1.14, 0.29, 1.22, 0.08, 1), { p: [post, foot + 0.15, -0.24] });
  gantry.add('post', box(post + 8.4, 0.22, 0.54, 0.07, 1), { p: [(post - 8.4) / 2, 7.38, -0.24] });
  for (const { display } of lanes) gantry.add('case', box(8.19, 2.28, 0.25, 0.09, 1), { p: [-display, height, -0.1] });
  const boards = gantry.build({ post: plastic(0xb4c7ca, 0.62), case: plastic(0x123147, 0.68) });

  for (const { display, title, color, arrows } of lanes) {
    const sign = canvasTex(768, 224, (g, w, h) => {
      g.fillStyle = '#12253c'; g.fillRect(0, 0, w, h);
      g.fillStyle = color; g.fillRect(0, 0, w, 10);
      fitText(g, title, w * 0.50, h * 0.36, w * 0.94, h * 0.58, 130, 'Arial Black, Arial, sans-serif', { fill: '#fff9ed' });
      g.fillStyle = color;
      g.beginPath(); g.moveTo(w * 0.44, h * 0.66); g.lineTo(w * 0.56, h * 0.66); g.lineTo(w * 0.50, h * 0.89); g.fill();
    }, { repeat: false });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(8.02, 2.13), new THREE.MeshBasicMaterial({ map: sign, toneMapped: false }));
    board.position.set(-display, height, 0.036);
    board.name = title;
    boards.add(board);

    const paint = canvasTex(192, 256, (g, w, h) => {
      g.fillStyle = '#162639'; g.beginPath(); g.roundRect(10, 8, w - 20, h - 16, 12); g.fill();
      g.fillStyle = color;
      for (const y of [74, 162]) {
        g.beginPath(); g.moveTo(29, y + 43); g.lineTo(96, y - 10); g.lineTo(163, y + 43);
        g.lineTo(163, y + 67); g.lineTo(96, y + 17); g.lineTo(29, y + 67); g.closePath(); g.fill();
      }
    }, { repeat: false });
    const mat = new THREE.MeshBasicMaterial({ map: paint, alphaTest: 0.45, toneMapped: false, side: THREE.DoubleSide });
    for (const [cp, lat, inward = 0] of arrows) {
      const d = track.sAtCp(cp), geometry = new THREE.PlaneGeometry(1, 1, 3, 4);
      const { position, uv } = geometry.attributes, point = {};
      for (let j = 0; j < position.count; j++) {
        const advance = (uv.getY(j) - 0.5) * 4.55;
        track.pointAt(d + advance, lat + (0.5 - uv.getX(j)) * 2.9 + advance * inward, point, 0.037);
        position.setXYZ(j, point.x, point.y, point.z);
      }
      geometry.computeBoundingSphere();
      group.add(new THREE.Mesh(geometry, mat));
    }
  }
  sc.place(boards, p.x, p.z, { y: p.y, yaw: track.yawAt(s) + Math.PI, cast: false });
}

function foldableGate(ctx, sc) {
  const { track } = ctx, s = track.sAtCp(SPLIT_VIEW), p = track.pointAt(s, 0, {});
  const phone = keynoteFoldable();
  sc.place(phone, p.x, p.z, { y: p.y, yaw: track.yawAt(s), cast: false });
  ctx.anim.push((dt, time) => phone.userData.animate(time));
}

function chapterTurnBoards({ track }, sc) {
  const warm = chevronBoard(0xa86e39), studio = chevronBoard(0x436781), solar = chevronBoard(0xc25637);
  for (const [cp, turn, board] of [
    [17.01, 1, warm], [18.96, 1, warm],
    [36.05, 1, studio], [37.03, -1, studio], [37.99, 1, studio],
    [43.96, 1, solar], [54.79, 1, solar],
  ]) {
    const s = track.sAtCp(cp), i = track.indexAtCp(cp), side = -turn;
    // The board faces the approach, so one end swings toward the road.
    const lateral = side * ((side > 0 ? track.hwL[i] : track.hwR[i]) + 2.9);
    const p = track.pointAt(s, lateral, {}), approach = track.pointAt(s - 27, 0, {});
    const sign = sc.place(board.clone(), p.x, p.z, {
      y: p.y + 0.22, yaw: Math.atan2(approach.x - p.x, approach.z - p.z), scale: 1.17, cast: false,
    });
    if (turn > 0) sign.scale.x *= -1;
  }
}

const invisibleObstacle = () => new Group();

function checkout(ctx, sc) {
  const { THREE, track, view } = ctx;
  const s = track.sAtCp(CHECKOUT), p = track.pointAt(s, 0, {});
  const limits = track.indexAtCp(CHECKOUT), right = -track.hwR[limits] - 0.65, left = track.hwL[limits] + 0.65;
  const frame = new ModelBuilder();
  frame.add('metal', box(left - right + 1.1, 0.52, 2.0, 0.22, 1), { p: [(left + right) / 2, 5.13, 0] });
  for (const x of [left, right]) {
    frame.add('metal', box(0.64, 5.38, 1.77, 0.26, 1), { p: [x, 2.54, 0] });
    frame.add(x === right ? 'toll' : 'free', box(0.2, 3.6, 0.15, 0.04, 1), { p: [x, 2.4, -0.9] });
  }
  frame.add('metal', box(0.84, 1.13, 2.48, 0.22, 2), { p: [0, 0.57, -0.8] });
  frame.add('free', box(0.085, 0.27, 1.91, 0.031, 1), { p: [0.432, 0.79, -0.85] });
  frame.add('toll', box(0.085, 0.27, 1.91, 0.031, 1), { p: [-0.432, 0.79, -0.85] });
  const portal = frame.build({ metal: plastic(0x536267, 0.51, 0.27), toll: glow(0xff577d, 1.08), free: glow(0x50ddc4, 0.72) });
  const sign = (x, main, sub, color) => {
    const tex = canvasTex(896, 256, g => {
      g.fillStyle = '#10242b'; g.fillRect(0, 0, 896, 256);
      g.fillStyle = color; g.fillRect(0, 0, 896, 13);
      fitText(g, main, 448, 93, 837, 126, 118, 'Arial Black, Arial, sans-serif');
      fitText(g, sub, 448, 195, 833, 77, 78, 'Arial Black, Arial, sans-serif', { fill: color });
    }, { repeat: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(8.25, 2.36), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    m.position.set(x, 5.05, -1.02); m.rotation.y = Math.PI;
    portal.add(m);
  };
  sign(4.62, 'IN-APP', 'ALWAYS OPEN', '#72efd8');
  sign(-4.62, 'OUTSIDE CHECKOUT', '27% EXIT TOLL', '#ff9ab8');
  const arm = new ModelBuilder();
  arm.add('white', box(7.55, 0.28, 0.24, 0.055, 1), { p: [3.68, 0, 0] });
  for (let i = 0; i < 7; i++) arm.add('stripe', box(0.44, 0.24, 0.25, 0.04, 1), { p: [0.49 + i * 1.04, 0, 0] });
  const armModel = arm.build({ white: plastic(0xffeee9, 0.66), stripe: plastic(0xff4f78, 0.66) });
  armModel.position.set(right + 0.09, 1.45, -0.88);
  portal.add(armModel);
  const lamps = new ModelBuilder();
  lamps.add('signal', cyl(0.36, 0.36, 0.2, 14), { p: [right + 0.18, 3.74, -0.97], r: [Math.PI / 2, 0, 0] });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xff527a, emissive: 0xff527a, emissiveIntensity: 0.9 });
  portal.add(lamps.build({ signal: lamp }));
  sc.place(portal, p.x, p.z, { y: p.y, yaw: track.yawAt(s), cast: false });

  const barrier = view.race.obstacles.find(o => o.model === 'checkout');
  ctx.anim.push((dt, time) => {
    const target = barrier.active ? 0 : barrier.warn ? 0.93 : 1.4;
    armModel.rotation.z += (target - armModel.rotation.z) * (1 - Math.exp(-16 * dt));
    lamp.emissive.setHex(barrier.active || barrier.warn ? 0xff527a : 0x64f4d3);
    lamp.emissiveIntensity = barrier.warn ? 0.65 + Math.sin(time * 25) * 0.4 : 0.9;
  });
}

export default {
  id: 'apple-park',
  name: 'Apple Park',
  tagline: 'Three floors. Three different invoices.',
  width: 18,
  lapLines: [STAIR_LINE, ROOF_LINE, FINISH_LINE],
  lapNames: ['Visitor Floor', 'Design Gallery', 'Solar Roof'],
  lapNotes: [
    '<b>Level 2.</b> Take the stairs to the Design Gallery.',
    '<b>Final lap.</b> Take the emergency exit to the solar roof.',
  ],
  sky: 'day',
  skyOverrides: { sunDir: [-0.5, 0.56, 0.65], sunIntensity: 2.2, hemiSky: 0xf8f2e2, hemiGround: 0xc9bda5, envIntensity: 0.57 },
  offroad: 'grass',
  defaults: { edge: 'wall', shoulder: 0, outer: 7 },
  autoBank: 1.4,
  maxBank: 6,
  bridgeDeck: false,
  bridgePillars: false,
  bridgeWallDrop: 0.6,
  path: PATH,
  bridges: [{ from: 21.45, to: 62.6 }],
  sides: [
    { from: 62.9, to: 3.65, edge: 'open', shoulder: 2.1, outer: 9, hoarding: false },
    { from: 44.9, to: 46.8, side: 'L', edge: 'void' },
    { from: 49.9, to: 51.65, side: 'L', edge: 'void' },
  ],
  zones: [
    { from: 3.12, to: 4.65, skin: 'stone' },
    { from: 4.65, to: 7.27, skin: 'visitor-limestone' },
    { from: 7.27, to: 16.62, skin: 'terrazzo' },
    { from: 16.62, to: 20.91, skin: 'caffe-porcelain' },
    { from: 20.91, to: 21.9, skin: 'visitor-limestone' },
    { from: 21.9, to: 24.25, skin: 'metal' },
    { from: 24.25, to: 28.88, skin: 'prototype-concrete' },
    { from: 28.88, to: 32.54, skin: 'keynote-graphite' },
    { from: 32.54, to: 39.55, skin: 'prototype-concrete' },
    { from: 39.55, to: 42.12, skin: 'metal' },
  ],
  ramps: [
    { at: 47.04, lat: -4.3, w: 5.8, len: 10, lift: 1.9, customMesh: true },
  ],
  laneSurfaces: [liquidGlassLane],
  // Keep rival karts in a reachable lane as they approach a divider.
  aiSplits: [
    { from: CHECKOUT - 0.07, to: CHECKOUT + 0.06 },
    { from: gardenMedian[0].at - 0.08, to: gardenMedian.at(-1).at + 0.08 },
    { from: SPLIT_VIEW - 0.18, to: SPLIT_VIEW + 0.10 },
  ],
  routeCues: [
    { pad: 13.17, sound: 'messageSent' },
    { at: 13.06, lateral: [2.2, 10.5], sound: 'messageFiltered' },
    { pad: MINI_POWER, sound: 'miniStartup' },
    { pad: 33.24, sound: 'glassSlide' },
    { coins: [45.22, 45.52], count: 3, sound: 'ringsClosed' },
    { pad: 50.6, sound: 'thermalBurst' },
    { obstacle: 'siriPatrol', sound: 'assistantError' },
    { obstacle: 'freeAlbumCart', sound: 'albumPlayback' },
  ],
  boosts: [
    { at: UNBOXING, lat: 4.2, w: 5.6, len: 8 },
    sideloadBoost,
    antennaBoost,
    { at: 10.06, lat: -4.3, w: 5.1, len: 10 },
    { at: 13.17, lat: -6.46, w: 5.3, len: 9 },
    { at: 16.53, lat: -4.6, w: 4.8, len: 10 },
    snowLeopardUpgrade,
    { at: 23.25, lat: 0, w: 7.5, len: 9 },
    { at: 28.15, lat: -4.8, w: 4.7, len: 9 },
    { at: 29.84, lat: -5.5, w: 7, len: 13 },
    { at: MINI_POWER, lat: 2.7, w: 5.65, len: 9 },
    { at: 33.24, lat: 4.45, w: 6.8, len: 8 },
    { at: 35.35, lat: 3.9, w: 4.5, len: 9 },
    { at: 41.75, lat: 0.0, w: 7, len: 11 },
    titanPassPad,
    { at: 47.69, lat: -4.3, w: 5.4, len: 11 },
    { at: 50.6, lat: -4, w: 4.5, len: 8 },
    { at: 52.64, lat: 4.0, w: 4.6, len: 9 },
    { at: 55.45, lat: 0, w: 5.8, len: 10 },
  ],
  itemRows: [
    { at: 2.61, lats: [-7.7, -4.4, -1.1, 2.2, 5.5] }, { at: 7.7 },
    { at: 13.06, lats: [3.1, 6.4, 8.8] }, { at: 18.66, lats: [-6.9, -4.1, -1.3] }, snowLeopardFreeItems,
    { at: 25.2 }, { at: 29.85, lats: [4.6, 7.55] }, { at: 32.85, lats: [-7.5, -4.5, -1.5] }, { at: 37.3 },
    { at: 43.05 }, PIT_ITEMS, { at: 50.3 }, { at: 54.25 },
  ],
  coins: [
    { from: 1.03, to: 1.65, n: 6, lat: [3.6, -2.5] },
    { from: 6.65, to: 7.19, n: 5, lat: [-3, -4.6] },
    { from: 10.64, to: 10.95, n: 4, lat: [4, 1.5] },
    { from: 11.33, to: 11.69, n: 4, lat: [-4, 1] },
    { from: 15.52, to: 16.3, n: 6, lat: [-2.5, -4.6] },
    { from: 19.75, to: 20.5, n: 5, lat: [0, 3] },
    { from: 24.6, to: 25.1, n: 5, lat: [-3.7, 3.2] },
    { from: 26.75, to: 27.35, n: 6, lat: -3.8 },
    { from: 29.4, to: 29.64, n: 3, lat: [2.8, 4.9] },
    { from: 29.4, to: 29.64, n: 3, lat: [-2.8, -5.25] },
    { from: 31.64, to: 32.1, n: 5, lat: [4.6, 2.1] },
    { from: 34.56, to: 35.18, n: 6, lat: [0, 3.9] },
    { from: 37.65, to: 38.08, n: 5, lat: [-4, 1.9] },
    { from: 42.37, to: 42.93, n: 6, lat: [0, 4.2] },
    { from: 43.76, to: 44.18, n: 4, lat: [3.5, 4.7] },
    { from: 45.22, to: 45.52, n: 3, lat: 0 },
    { from: 45.62, to: 46.16, n: 6, lat: -4.7 },
    { from: 47.26, to: 47.58, n: 4, lat: -4.3, air: 1.95 },
    { from: 51.3, to: 51.98, n: 6, lat: [2.0, 3.4] },
    { from: 54.85, to: 55.22, n: 5, lat: [-4, -2.1] },
  ],
  obstacles: [
    ...sideloadMedian.map(point => ({ ...point, kind: 'static', model: 'divider', effect: 'bump' })),
    antennaObstacle,
    { kind: 'patrol', model: 'freeAlbumCart', at: 5.25, lats: [-5.15, 3.65], speed: 4.85, radius: 1.35, effect: 'bump' },
    { kind: 'static', model: 'caster', at: 8.46, lat: -5.7, radius: 1.08, effect: 'bump' },
    { kind: 'static', model: 'caster', at: 8.82, lat: 5.6, radius: 1.08, effect: 'bump' },
    { kind: 'timed', model: 'checkout', at: CHECKOUT, lat: -4.9, radius: 2.95, effect: 'bump', period: 3.6, duty: 0.43, phase: 1.7 },
    { kind: 'static', model: 'divider', at: CHECKOUT - 0.014, lat: 0, radius: 0.58, effect: 'bump' },
    ...gardenMedian.map(point => ({ ...point, kind: 'static', model: 'divider', effect: 'bump' })),
    { kind: 'patrol', model: 'siriPatrol', at: 17.58, to: 17.69, lats: [-5.35, 1.75], speed: 4.3, radius: 1.3, effect: 'bump' },
    { kind: 'patrol', model: 'galleryCrumb', at: 27.9, lats: [-3.5, 2.7], speed: 3.65, radius: 1.05, effect: 'bump' },
    ...[-0.060, -0.039, -0.018, 0.003, 0.024, 0.045].map(offset => ({
      kind: 'static', model: 'divider', at: SPLIT_VIEW + offset, lat: 0, radius: 1.19, effect: 'bump',
    })),
    { kind: 'patrol', model: 'floppyForklift', at: 36.2, lats: [-5.3, 2.2], speed: 3.5, radius: 1.45, effect: 'bump' },
    { kind: 'patrol', model: 'faceScannerCart', at: 49.08, lats: [-4.3, 4.3], speed: 5.0, radius: 1.7, effect: 'bump' },
    { kind: 'static', model: 'cable', at: 50.7, lat: 5.8, radius: 1.7, effect: 'bump' },
  ],
  // The checkout portal draws its moving arm and signal together in decorate.
  models: {
    cable: appleParkCable, floppyForklift, faceScannerCart, freeAlbumCart, galleryCrumb, siriPatrol,
    caster: velvetCaster, antennaClamp: invisibleObstacle, checkout: invisibleObstacle, divider: invisibleObstacle,
  },
  terrain: { fn: terraceGround, margin: 138, cell: 4, blend: 18 },
  look: {
    batchRaceMeshes: true,
    road: { base: 0x677a83, line: 0xf1f9f7, center: false, variants: {
      'visitor-limestone': { skin: 'terrazzo', terrazzo: { base: '#c8b49a', light: '#e5d5b9', dark: '#b29d83', seam: '#b5a189', edge: '#fff3dd' } },
      'caffe-porcelain': { skin: 'terrazzo', terrazzo: { base: '#c6a67f', light: '#dbc39d', dark: '#a98e6b', seam: '#a98b6d', edge: '#fff1cc' } },
      'prototype-concrete': { skin: 'terrazzo', terrazzo: { base: '#a8abae', light: '#c5c7bd', dark: '#858f99', seam: '#939799', edge: '#f6f0df' } },
      'keynote-graphite': { skin: 'terrazzo', terrazzo: { base: '#53515c', light: '#736a81', dark: '#42424d', seam: '#6a6373', edge: '#e8b6fc' } },
    } },
    kerb: [0x01575b, 0xeaf9eb], shoulder: 0xbdd4a1,
    terrain: { low: 0x82ad50, high: 0x3e753a, dry: 0xb6ab66, rock: 0x90916f, dirt: 0xbab176 },
    wall: 0xdbe7e4, wallStripe: 0x1b8283, rail: 0x8ff2cb, deck: 0xbdd2d4,
    wallSkins: {
      'visitor-limestone': { wall: 0xf0dfc8, stripe: 0x9e6947 },
      'caffe-porcelain': { wall: 0xf7e0b1, stripe: 0x9b6435 },
      'prototype-concrete': { wall: 0xe7e2d6, stripe: 0x5e7684 },
      'keynote-graphite': { wall: 0x665b71, stripe: 0x9f65c7 },
    },
    ads: ['EACH LAP SOLD SEPARATELY', 'GRASS MAX', 'RACE THINKING'],
  },
  introOnly: true,
  intro: [
    { pos: [378, 270, 362], look: [7, 0, 12], pos1: [295, 223, 339], look1: [1, 8, 8], fov: 49, dur: 3.2 },
    { pos: [115, 43, 187], look: [-20, 23, 107], pos1: [142, 40, 154], look1: [32, 24, 106], fov: 46, dur: 2.1 },
    { pos: [-145, 9, 279], look: [17, 5, 253], pos1: [-123, 4.9, 270], look1: [-54, 2.9, 265], fov: 52, dur: 2.1 },
  ],
  *decorate(ctx) {
    const sc = new Scenery(ctx);
    const trackName = ctx.track.name.toUpperCase();
    yield* decorateCampus(ctx, [...EXHIBITS, ...LABS, ...DETAILS, ...PLAZA_PARODY, ...GALLERY_PARODY, ...BILLBOARDS, ...CLEAR_FURNITURE]);
    yield;
    decorateVisionTheater(ctx);
    decorateAntennagate(ctx);
    yield;
    plazaGallery(ctx, sc);
    solarCableCrossing(ctx, sc);
    yield;
    solarPitLanes(ctx, sc);
    checkout(ctx, sc);
    yield;
    foldableGate(ctx, sc);
    unboxingGate(ctx, UNBOXING);
    yield;
    decorateSideload(ctx);
    decorateSnowLeopardExit(ctx);
    miniPowerGate(ctx, MINI_POWER);
    faceScannerGate(ctx, FACE_SCANNER);
    yield;
    appleParkBarrierNotes(ctx);
    appleParkMapsRoad(ctx);
    chapterTurnBoards(ctx, sc);
    yield;
    messagingGarden(ctx);
    liquidGlassDemo(ctx);
    yield;
    decorateRoofHeadliners(ctx);
    decorateTitanTest(ctx);
    yield;
    gate(ctx, 0, trackName, 0x5ff0b5, { lights: true });
    gate(ctx, STAIR_LINE, '2   DESIGN GALLERY', 0x57e9c4);
    gate(ctx, ROOF_LINE, '3   ROOF ACCESS', 0xffc152);
    gate(ctx, 40.84, 'EMERGENCY EXIT', 0xffb364, { doors: true });
    yield;
    keynoteFinish(ctx, FINISH_LINE);
    stairRails(ctx, 22.0, 24.0, 0xbcc9c4);
    stairRails(ctx, 39.55, 42.05, 0xa4adac);
    yield;
    decorateGags(ctx, EXHIBITS);
    yield;
    decorateGags(ctx, LABS, appleParkLab);
    yield;
    decorateGags(ctx, DETAILS, appleParkDetail);
    yield;
    decorateGags(ctx, PLAZA_PARODY, appleParkPlazaParody);
    yield;
    decorateGags(ctx, GALLERY_PARODY, appleParkGalleryParody);
    yield;
    decorateGags(ctx, ROOF_PARODY, appleParkRoofParody);
    yield;
    decorateGags(ctx, ROOF_EGGS, appleParkRoofEggs);
    yield;
    decorateGags(ctx, BILLBOARDS, id => appleParkBillboard(id, trackName));
    const cones = sc.along({ from: 1.23, to: 3.68, side: -1, offset: 2.8, spacing: 13 });
    sc.instances(partsOf(cone3d()), cones, { scale: 1.18 });
    yield;
    joinSolids(ctx.group);   // sixty exhibits in up to ten colors each: draw each one at once
  },
};
