/* Silicon Valley Circuit: the opener. A sunny campus loop with a hill climb,
   a crest jump, and a fast run home past the grandstands. */
import { t as translate } from '../i18n/index.js';
import { fbm, smoothstep } from '../core/util.js';

import { Scenery, partsOf } from '../render/scenery.js';
import { joinSolids, matte, plant } from '../render/solids.js';
import { loadTexture, whenFontsArrive } from '../render/textures.js';
import * as P from '../models/props.js';
import * as S from '../models/props-silicon-valley.js';

const POND = { x: -40, z: 102, r: 46 };
const RING = { x: -40, z: 102, r: 72, band: 15 };
const ROCKET = { x: 286, z: 96 };
const DEPOT = { x: 271, z: -40, level: 7.7 };
/* The bay the Golden Gate crosses (#168): a strait running south from the infield to a
   basin outside the loop. The terrain fn floods everything within the strait's reach
   (the scatter water check keeps scenery out of it). Axis: a two-segment polyline. */
const BAY_AXIS = [[186, -140], [200, -45], [212, 20]];
const BAY_FLOOR = -5.5, BAY_R = 40, BAY_SLOPE = 30;
function bayDist(x, z) {
  let d = Infinity;
  for (let k = 0; k < BAY_AXIS.length - 1; k++) {
    const [ax, az] = BAY_AXIS[k], [bx, bz] = BAY_AXIS[k + 1];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    d = Math.min(d, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return d;
}
/* The two islands. The Founder's Fountain sits on the run home between x = -52 and -12 at lat 11.4; the VC office
   island splits Sand Hill Road at the start/finish (the Peninsula Run fork, #135) between z = 46 and 72 at lat 13.5.
   Posts: control-point params of their collision circles, every 2.5 m. */
const ISLAND_LAT = 11.4, ISLAND_R = 2.4, VC_LAT = 13.5;
/* The due-diligence gauntlet: a cone row along the island's edge (at-param, lat 18.5) guarding the inside lane.
   The lane's line runs at lat ~22; dive at the island and due diligence bumps you. (Cones on the lane's outer
   edge sat exactly on the entry overshoot arc and wedged karts — traced in the fork audit.) */
const GAUNTLET = [[0.55, 18.5], [0.68, 18.5], [0.81, 18.5], [0.94, 18.5]];
const xToCp = x => x < -82 ? 15 + (x + 112) / 30 : x < -58 ? 16 + (x + 82) / 24 : x < -18 ? 17 + (x + 58) / 40 : 18 + (x + 18) / 18;
const zToCp = z => (z - 24) / 50;                 // Sand Hill: cp 0 is at z = 24, cp 1 at z = 74
const FOUNTAIN = { x0: -52, x1: -12, posts: [] }, VC = { z0: 46, z1: 72, posts: [] };
for (let x = FOUNTAIN.x0; x <= FOUNTAIN.x1 + 0.01; x += 2.5) FOUNTAIN.posts.push(xToCp(x));
for (let z = VC.z0; z <= VC.z1 + 0.01; z += 2.5) VC.posts.push(zToCp(z));
/** The race leader's lap (1 = the first lap): the LP lane opens when the leader starts lap 2. */
/* The centerpiece: the PIVOT TO AI tower in the infield beyond the grandstands, facing the start straight. */
const PIVOT = { x: 125, z: 72, yaw: -2.03, w: 36, h: 36, legs: 16 };

/* Billboards: [cp, side, metres beyond the road edge, text, background, ink]. */
const BOARDS = [
  [20.22, -1, 13, 'EVERY RIDE LOSES MONEY. VOLUME!', '#1a1d29', '#ffd23c'],
  [2.72, 1, 13, 'HIRING: 10X ENGINEER, 0.1X SALARY', '#ffffff', '#1f6bff'],   // across the road from the firms' row: on its side it stood behind the fish board (#376)
  [4.7, 1, 11, 'UNLIMITED PTO (DO NOT TAKE IT)', '#2ee6a6', '#1a1d29'],   // past the valuation ticker, which stood in front of it at 4.4 (#376)
  [5.2, 1, 12, 'A BETTER WORLD (FOR SHAREHOLDERS)', '#7b5cff', '#ffffff'],
  [6.0, -1, 12, 'RETURN TO OFFICE. OR ELSE.', '#ffd23c', '#1a1d29'],
  [7.5, -1, 12, 'FREE KOMBUCHA. NO RAISES.', '#ff8a3c', '#1a1d29'],
  [13.3, 1, 15, 'MOVE FAST. BREAK LAWS.', '#1a1d29', '#ffffff'],
  [14.35, -1, 20, 'PRE-REVENUE. POST-SHAME.', '#0ea5e9', '#ffffff'],   // set back to the right of the HQ's flip sign up the exit line (#397)
];
const STANDS = ['SEATS PAID IN EQUITY', 'INTERN SECTION (UNPAID)', "VC BOX: LET'S CIRCLE BACK", 'LAID OFF? FREE SEATS!'];
const PLACARDS = ['SHIP IT!', 'IS IT AGI YET?', "MOM, I'M A UNICORN", 'WHERE IS MY EQUITY', 'PIVOT!', '996 OR BUST', 'NO REVENUE, NO PROBLEM', 'I FUNDED THIS'];
/* The Quad's arcades run along both sides of the road between these checkpoints. */
const QUAD = [14.72, 16.12];
// the venture firms' emblems, a 2x2 sheet (generated art, assets/tracks/silicon-valley/prompts.md); see firmDraw
const EMBLEMS = typeof Image !== 'undefined' ? Object.assign(new Image(), { src: 'assets/tracks/silicon-valley/vc-emblems.webp' }) : { complete: false, naturalWidth: 0, addEventListener() {} };

export default {
  id: 'silicon-valley',
  name: 'Silicon Valley Circuit',
  tagline: 'Move fast. Break things. Pivot to AI.',
  lapNotes: ['<b>Lap 2.</b> Pivot complete. You are now an AI company.', '<b>Final lap.</b> Market correction: layoffs, a down round, and one last pivot — to KARTS.'],
  // the opening shot: rising past the grandstands toward the pivot tower
  intro: [{ pos: [274, 9, -10], look: [250, 8, 42], pos1: [264, 14, 10], look1: [248, 8, 50], fov: 47, dur: 2.6 },   // Peninsula Run hero: the grid under the gantry, the VC office island splitting Sand Hill, Term Sheet Towers behind
    { pos: [-6, 21, -10], look: [PIVOT.x, 30, PIVOT.z], pos1: [38, 23, 2], look1: [PIVOT.x, 32, PIVOT.z], fov: 45, dur: 3 }],
  laps: 3,
  width: 17,
  sky: 'day',
  backdrop: { img: 'assets/backdrops/silicon-valley.webp', top: 27, bottom: -9, rot: 0.14 },
  offroad: 'grass',
  defaults: { edge: 'open', shoulder: 3.5, outer: 11 },
  /* Peninsula Run layout (#135, owner-approved Nov 14): Sand Hill Road is the start/finish
     sector, Stanford (Palm Drive, the Oval, the Quad) is the middle, and the Golden Gate
     deck crossing is the late-lap climax. The loop is the pilot v2 loop rotated so the
     line sits on Sand Hill: new cp N = old cp (N + 4) mod 23. */
  path: [
    { p: [245, 6.6, 24], wl: 27 },// 0 start/finish on Sand Hill Road: the VC fork — the office island splits the road (inside lane on the left)
    { p: [241, 5.2, 74], wl: 27 },// 1
    { p: [236, 4.5, 116] },      // 2 the dip at the foot of the climb
    { p: [168, 13, 178] },       // 3 Partner Summit: the climb's crest
    { p: [84, 12.5, 150], w: 15 },// 4 esses at the top
    { p: [22, 15.5, 196], w: 15 },// 5
    { p: [-62, 15, 214] },       // 6 crest
    { p: [-140, 8.5, 180], w: 19 },// 7 downhill sweeper
    { p: [-198, 2.5, 116] },     // 8 the foot of the hill, sweeping onto Palm Drive
    { p: [-208, 0.4, 56], w: 18 },// 9 Palm Drive
    { p: [-208, 0, -22], w: 18 },// 10 the end of Palm Drive: the chapel dead ahead
    { p: [-203, 0, -50] },       // 11 the Oval hairpin, round the lawn (moved out/up #215 item 1: AI ran wide onto the grass at the entry)
    { p: [-174, 0, -68] },       // 12
    { p: [-148, 0, -56] },       // 13
    { p: [-138, 0, -24] },       // 14 back north, and left into the Quad
    { p: [-112, 0, 0], w: 14 },  // 15 the Quad arcade: 14 m between the arches
    { p: [-82, 0, 0], w: 14 },   // 16
    { p: [-58, 0, 0] },          // 17 the Founder's Fountain: the island is off-road dressing now (the split moved to Sand Hill, #135)
    { p: [-18, 0, 0] },          // 18
    { p: [0, 0, 0] },            // 19 the old line: the run east to the bridge
    { p: [95, 1.5, 0] },         // 20 the shore run lifts: the climb to the deck starts here (Peninsula Run climax profile)
    { p: [162, 6, -40], w: 19 }, // 21 the bridge approach: swings south off the shore, climbing onto the deck
    { p: [246, 8, -26], w: 19 }, // 22 far shore: the Golden Gate deck ends in a big sweeper back to the line
  ],
  sides: [
    { from: 15.8, to: 20.6, side: 'L', edge: 'wall' },   // pit wall along the grandstand side
    { from: 14.95, to: 15.8, edge: 'wall', wallHeight: 1.1 }, // the Quad arcade: walls right under the arches
    { from: 5.6, to: 6.4, edge: 'wall' },               // crest and jump are fenced in; past the jump the downhill shoulder opens (the pilot's cut-1 corridor — open grass, see the design doc's 'As built')
    { from: 8.45, to: 10.4, shoulder: 1.6, outer: 3.2 }, // Palm Drive: the palms stand close, behind a low wall
    { from: 20.45, to: 22.12, edge: 'wall', wallHeight: 0.85 }, // the bridge guardrails: low enough to see the bay over
  ],
  bridges: [
    { from: 20.45, to: 22.12 },                            // the Golden Gate span: terrain/water stay below the deck
  ],
  zones: [
    { from: 14.83, to: 16.1, skin: 'cobble' },  // sandstone arcade
    { from: 20.53, to: 22.09, skin: 'metal' },  // suspension deck
  ],
  ramps: [
    { at: 6.25, lat: -3.6, w: 7.2, len: 10, lift: 2.1 },
    { at: 22.17, len: 7, lift: 1.2 },   // the climax's air crest: a kick as the deck exit drops away — a short hop landing mid-sweeper, before the boost pad (lift 1.8 at 22.55 flew karts over the line into the fork entry). It ends behind the back row's chase camera (#376: at 22.32 its blue deck filled the bottom of the last-place grid view)
  ],
  boosts: [
    { at: 19.55, lat: 0, w: 5 },
    { at: 22.45, lat: 0, w: 5 },
    { at: 0.78, lat: 21.5, w: 4.5 },                     // the fork's inside lane: a pad mid-gauntlet — the lane's reward (the LP lane's pads set the precedent; an entry pad wedged karts on the island tip)
    { at: 1.55, lat: 3, w: 4.5 },                        // the meadow cut's feeder: cross it and you carry boost into the grass gate

    { at: 2.2, lat: -4, w: 4.5 },
    { at: 6.52, lat: 4, w: 4.5 },                        // the downhill shoulder's feeder pad, just past the crest jump's landing
    { at: 12.3, lat: 3, w: 4.5 },                        // the Oval: a pad on the outside line round the hairpin (lat 5 -> 3, #215 item 1)
    { at: 17.55, lat: 5, w: 4.5 },                       // past the fountain plaza, on the run to the bridge
  ],
  itemRows: [{ at: 20.5 }, { at: 0.55 }, { at: 3.6 }, { at: 7.6 }, { at: 9.35 }, { at: 17.25, n: 3 }],
  coins: [
    { from: 19.2, to: 19.5, n: 4, lat: 4.5 }, { from: 21.15, to: 21.85, n: 5, lat: 0 },
    { from: 0.15, to: 0.85, n: 5, lat: [-3, 3] },        // Sand Hill's main lane
    { from: 0.3, to: 0.85, n: 6, lat: 22.5 },            // the fork's inside lane: a coin line through the gauntlet
    { from: 4.2, to: 4.9, n: 5, lat: [-4, 4] }, { from: 6.37, to: 6.56, n: 3, lat: -3.6, air: 2.6 },
    { from: 8.6, to: 9.1, n: 4, lat: -4 },
    { from: 11.3, to: 12.7, n: 6, lat: -5 },             // the Oval: coins on the inside line
    { from: 17.15, to: 18.05, n: 6, lat: 5.5 },          // past the fountain plaza
  ],
  // The two islands are rows of round static obstacles (the same collision in the browser and the simulator),
  // drawn in decorate(): the fountain's bollard ring keeps karts out of the plaza, and the VC office island
  // splits Sand Hill at the line. The gauntlet cones are real obstacles too — bump one and due diligence costs time.
  obstacles: [
    ...FOUNTAIN.posts.map(at => ({ kind: 'static', model: 'hidden', at, lat: ISLAND_LAT, radius: ISLAND_R, effect: 'bump' })),
    ...VC.posts.map(at => ({ kind: 'static', model: 'hidden', at, lat: VC_LAT, radius: ISLAND_R, effect: 'bump' })),
    ...GAUNTLET.map(([at, lat]) => ({ kind: 'static', model: 'cone', at, lat, radius: 0.9, effect: 'bump' })),
  ],
  models: { hidden: () => S.nothing(), cone: () => S.joined(P.cone3d()) },
  shortcuts: [
    // Peninsula Run (#135): the VC fork at the start/finish. Inside the office island is the shorter way round,
    // but it runs the due-diligence cone gauntlet; outside is clean and carries the item row. The two sides are
    // balanced to <=0.3 s by the lone-rival audit (the item 4 harness method) — see the PR body for the numbers.
    { name: 'the VC fork', from: 22.55, to: 1.5, path: [[253.2, 21.8], [260.6, 32.5], [264.8, 49.7], [263.8, 66.4], [260.7, 79.9], [253.7, 91.3]], skill: 0.3 },
    // The meadow cut (#135's retained grass cut): across the climb's meadow, inside the summit bend — grass runs
    // at ~58% speed, so only boost makes it pay (boost: true — the AI needs a boost in hand or running).
    // Lone-rival audit (segment cp 1.45 -> 3.7): unboosted 6.73 s vs road 5.58 (loses 1.15, doc band ok);
    // AI single-boost 5.82 vs 5.85 (break-even — the AI will not chain boosts, so the doc's +0.5..1.5 s boosted
    // band is not met on AI timing; a player chaining boost3/golden through it gains — boosted grass speed is
    // 43.5 m/s in the trace. Measured shortfall, recorded in the design doc's 'As built', not asserted away.)
    { name: 'the meadow cut', from: 1.85, to: 2.95, path: [[238, 112], [228, 140], [210, 162], [192, 178]], skill: 0.35, boost: true },
  ],
  terrain: {
    cell: 3, margin: 150, blend: 30, water: -1.4,
    fn(x, z) {
      // rolling golden-state hills, a pond in the infield, and higher ground out at the rim
      let h = (fbm(x * 0.0065, z * 0.0065, 4, 7) - 0.42) * 30;
      h += (fbm(x * 0.021, z * 0.021, 3, 19) - 0.5) * 5;
      const d = Math.hypot(x - 0, z - 90);
      h += smoothstep(250, 430, d) * 34;
      const pd = Math.hypot(x - POND.x, z - POND.z);
      const pond = 1 - smoothstep(POND.r * 0.45, POND.r * 1.25, pd);
      h = Math.max(h, 1.2 + (fbm(x * 0.03, z * 0.03, 2, 3) - 0.5) * 1.5); // keep the land above the water table
      h = h * (1 - pond) + (-4.2) * pond;
      // The Farm (#135): level ground for Palm Drive, the Oval, the Quad, and the chapel, a little above the road
      // (#242: the plateau runs to z = -178 so it passes under the chapel's whole nave; at -150 the nave's back end sank into the rising hill)
      const cdx = Math.max(-250 - x, 0, x + 100), cdz = Math.max(-178 - z, 0, z - 60), campus = 1 - smoothstep(0, 34, Math.hypot(cdx, cdz));
      h = h * (1 - campus) + 0.45 * campus;
      const ring = 1 - smoothstep(10, 24, Math.abs(pd - RING.r + RING.band / 2));
      h = h * (1 - ring) + 2.2 * ring;
      const pad = 1 - smoothstep(16, 34, Math.hypot(x - ROCKET.x, z - ROCKET.z));
      h = h * (1 - pad) + 13 * pad;
      // the bay (#168): the strait the bridge crosses, flooded last so nothing refills it
      const bay = 1 - smoothstep(BAY_R, BAY_R + BAY_SLOPE, bayDist(x, z));
      h = h * (1 - bay) + BAY_FLOOR * bay;
      const bank = smoothstep(14, 23, Math.hypot(x - DEPOT.x, z - DEPOT.z));
      return DEPOT.level * (1 - bank) + h * bank;
    },
  },
  look: {
    batchRaceMeshes: true,   // the item boxes as one mesh, and the player's kart as few, like the rivals'
    road: { base: 0x5d6373, line: 0xffffff, center: 0xffd23c },
    kerb: [0xe23b3b, 0xf7f7f2],
    shoulder: 0xd2bb86,
    terrain: { low: 0x58ad45, high: 0x8fd25a, dry: 0xc9c45e, rock: 0x9c9388, sand: 0xe9d7a2, dirt: 0xbf9f6e },
  },
  POND,

  /** Dress the course. ctx: { THREE, track, group, gfx, anim, view } */
  decorate(ctx) {
    const { THREE, track, anim, view } = ctx, sc = new Scenery(ctx), rng = sc.rng;

    const atlas = S.makeAtlas(ctx.group), bake = S.makeBaker(ctx.group, sc.shadows, { sun: ctx.gfx.sun });
    const taken = [];                                                   // footprints of the gags: [x, z, r]; trees and campus blocks keep out
    const free = (x, z) => !taken.some(([tx, tz, r]) => (tx - x) ** 2 + (tz - z) ** 2 < r * r);
    /** Local frame of a placement: u to its right, v forward (toward the road for things facing it), y up. */
    const local = (p, u, v, y) => [p.x + Math.cos(p.yaw) * u + Math.sin(p.yaw) * v, y, p.z - Math.sin(p.yaw) * u + Math.cos(p.yaw) * v];
    const signs = new Map();
    /** One atlas region per distinct sign, however many times it is placed. */
    const sign = (key, w, h, draw) => { if (!signs.has(key)) signs.set(key, atlas.add(w, h, draw)); return signs.get(key); };
    const board = (text, opts = {}, w = 768, h = 256) => sign(text + JSON.stringify(opts) + w, w, h, S.signDraw(text, opts));
    /** Two legs for a free-standing sign w wide whose top is `top` metres up. Each post is planted at its
        own (x, z) in the rendered terrain (#242: posts used to hang from the sign's centre height, so on a
        slope one post hovered and the other drowned). `base` (x, z) => y overrides the ground for signs
        that stand on something else: a roof, or the scooter heap. */
    const legs = (p, w, top, color = 0x3a414c, base = null) => { for (const u of [-w * 0.32, w * 0.32]) { const [x, , z] = local(p, u, -0.4, 0); const g = (base ? base(x, z) : track.terrainHeight(x, z)) - 0.35; const q = S.post(Math.max(0.6, p.y + top - 0.3 - g), 0.3, color); sc.place(q, x, z, { y: g }); bake.add(q, false); } };

    // start/finish gantry and grandstands along the main straight
    // The VC fork widens the left side. Centre the structure across both lanes,
    // otherwise its left support and footing sit on the playable asphalt.
    const span = track.hwL[0] + track.hwR[0];
    const mid = (track.hwL[0] - track.hwR[0]) / 2;
    const g0 = sc.beside(0, 1, -span / 2);
    g0.roadY += track.ly[0] * mid;
    const gantry = P.gantry(span + 1.5, 'START-UP LINE', { gridOffset: -mid });
    sc.place(gantry, g0.x, g0.z, { yaw: g0.along, y: g0.roadY });
    view.startLights = gantry.userData.lights;
    for (const o of view.startLights) o.castShadow = false;   // the box they hang on casts the same shadow
    // The same line is a startup's entire funding history, with a literal bridge before the exit.
    anim.push(() => {
      const title = view.showLap <= 1 ? 'START-UP LINE' : view.finalLap ? 'EXIT STRATEGY' : 'BRIDGE ROUND';
      gantry.userData.setTitle(title);
    });
    gantry.updateMatrixWorld(true);
    for (const child of [...gantry.children]) if (!view.startLights.includes(child)) bake.add(child);
    // a concrete footing under each gantry tower (#242): the Peninsula Run rotation moved the
    // line onto the Sand Hill hillside, where the ground falls ~2 m from the road on the downhill
    // side — the rigid gantry, seated at the road's centre height, left that tower standing on air
    for (const sx of [-1, 1]) {
      const [tx, , tz] = local({ ...g0, yaw: g0.along }, sx * ((span + 1.5) / 2 + 1.4), 0, 0);
      const drop = g0.roadY - track.terrainHeight(tx, tz);
      if (drop > 0.05) {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(2.8, drop + 0.4, 2.8), new THREE.MeshStandardMaterial({ color: 0xb9bcc4, roughness: 0.85 }));
        foot.position.set(tx, g0.roadY - (drop + 0.4) / 2 + 0.02, tz); foot.rotation.y = g0.along; ctx.group.add(foot); bake.add(foot);
      }
    }
    const stand = P.grandstand({ w: 30, rows: 6, color: 0x2f6bff }), stand2 = P.grandstand({ w: 30, rows: 6, color: 0xe23b3b });
    const seats = [];
    const M = new THREE.Matrix4(), V = new THREE.Vector3();
    let nStand = 0;
    const putStand = (proto, p) => {
      // seat on the lowest corner of the base box in the rendered terrain: centre-seated stands
      // hovered a front corner over the infield slope (#242)
      const gy = Math.min(...[[-15.4, 1.3], [15.4, 1.3], [-15.4, -8.3], [15.4, -8.3]].map(([u, v]) => { const [x, , z] = local(p, u, v, 0); return track.terrainHeight(x, z); })) - 0.1;
      const g = proto.group.clone(); sc.place(g, p.x, p.z, { yaw: p.yaw, y: gy });
      g.updateMatrixWorld(true); M.copy(g.matrixWorld);
      for (const s of proto.seats) if (rng() < 0.82) { V.set(s[0], s[1], s[2]).applyMatrix4(M); seats.push({ x: V.x, y: V.y, z: V.z, yaw: p.yaw + rng.range(-0.4, 0.4) }); }
      bake.add(g);
      taken.push([p.x, p.z, 22]);   // no oak grows up through the stand or its placards
      // a banner under the roof, and the front row holding up placards
      const k = nStand++;
      atlas.place(board(STANDS[k % STANDS.length], { bg: k % 2 ? '#ffd23c' : '#ffffff', fg: '#1a1d29', size: 120, lines: 1 }, 1024, 96), local(p, 0, 2.34, gy + 7.38), p.yaw, 28, 2.6);   // just under the yellow trim and 4 cm off it: flush with its face, the two flickered
      [-10, 0.5, 10.5].forEach((u, j) => {
        const text = PLACARDS[(k * 3 + j) % PLACARDS.length], at = local(p, u + rng.range(-1.5, 1.5), 0.4, gy + 3.9), yw = p.yaw + rng.range(-0.15, 0.15);
        const c = track.cp[track.nearest(at[0], at[2], p.i)]; if (c > QUAD[0] - 0.08 && c < QUAD[1] + 0.08) return;   // the end of the stand that runs into the Quad's arcade holds no placard
        atlas.place(board(text, { bg: ['#ffffff', '#ff4d6d', '#38b6ff', '#2ee6a6'][(k + j) % 4], fg: '#1a1d29', size: 110, border: '#1a1d29' }, 384, 224), at, yw, 3.0, 1.75);
      });
    };
    sc.along({ from: 16.25, to: 20.3, side: 1, offset: 6.5, spacing: 34 }).forEach((p, i) => putStand(i % 2 ? stand2 : stand, p));
    sc.along({ from: 16.4, to: 19.9, side: -1, offset: 17, spacing: 34, phase: 12 }).forEach((p, i) => putStand(i % 2 ? stand : stand2, p));
    const crowd = sc.instances(partsOf(P.spectator()), seats, { scale: [0.95, 1.2], tints: P.CROWD_TINTS, cast: false });
    const crowdFull = crowd.map(m => m.count);
    // the correction (#121): on the final lap the layoffs land and the grandstands empty out
    let crowdFill = 1, crowdShown = -1;
    anim.push(dt => {
      crowdFill += ((view.finalLap ? 0.3 : 1) - crowdFill) * Math.min(1, dt * 0.7);
      const n = Math.round(crowdFill * 200);
      if (n !== crowdShown) { crowdShown = n; crowd.forEach((m, k) => { m.count = Math.floor(crowdFull[k] * crowdFill); }); }
    });

    // campusBlock() makes a wall material per call; share one per window texture so the baker merges them
    const wallMats = new Map(), origAdd = bake.add;
    bake.add = (obj, cast = true) => { obj.traverse?.(o => { if (o.isMesh && o.material?.map && !o.material.userData.shared) { const k = o.material.map.uuid; if (!wallMats.has(k)) { o.material.userData.shared = true; wallMats.set(k, o.material); } o.material = wallMats.get(k); } }); origAdd(obj, cast); };
    // Reserve the approach as well as the feet of every board. At a bend a tree can
    // stand many metres upstream of a panel and still hide its punchline.
    const sightlines = [];
    const faceTraffic = (p, cp, lead = 42, clearance = 7) => {
      const eye = track.pointAt(track.sAtCp(cp) - lead, 0, new THREE.Vector3());
      sightlines.push([p, eye, clearance]);
      return Math.atan2(eye.x - p.x, eye.z - p.z);
    };
    const clearView = (x, z) => sightlines.every(([p, eye, clearance]) => {
      const dx = eye.x - p.x, dz = eye.z - p.z;
      const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - p.x - t * dx, z - p.z - t * dz) > clearance;
    });
    const boards = BOARDS.map(([cp, side, off, text, bg, fg]) => {
      const p = sc.beside(cp, side, off);
      taken.push([p.x, p.z, 10]);
      const yaw = faceTraffic(p, cp);
      // and a sight line to each end of the 15 m board: with one to its middle, an oak could stand in front of an end (#397)
      for (const u of [-7, 7]) faceTraffic({ x: p.x + Math.cos(yaw) * u, z: p.z - Math.sin(yaw) * u }, cp, 42, 4);
      return { p, yaw, text, bg, fg };
    });
    const kit = { faceTraffic, clearView, THREE, track, group: ctx.group, sc, rng, atlas, bake, taken, local, sign, board, legs, anim, view };
    gags(kit);
    campus(kit);
    sandHill(kit);

    // The Ring: glass doughnut HQ around the pond, the landmark you can see from most of the lap
    const ring = P.ringHQ({ R: RING.r, band: RING.band, H: 13 });
    sc.place(ring, RING.x, RING.z, { y: 2.1, cast: true }); bake.add(ring);
    // a concrete foundation ring under the outer wall: toward the start straight the lawn falls
    // away and the glass hovered up to 0.7 m over it (#242)
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(RING.r + 0.5, RING.r + 1.1, 1.6, 96, 1, true), new THREE.MeshStandardMaterial({ color: 0x9aa0ab, roughness: 0.85 }));
    skirt.position.set(RING.x, 2.1 - 0.75, RING.z); ctx.group.add(skirt); bake.add(skirt);
    // garden inside the ring (seated on the rendered terrain, like every scatter planting: #242)
    const inner = sc.scatter({ count: 46, min: 60, max: 400, where: (x, z) => { const d = Math.hypot(x - RING.x, z - RING.z); return d > POND.r * 1.15 && d < RING.r - RING.band - 3; } }).map(p => ({ ...p, y: track.terrainHeight(p.x, p.z) }));
    sc.instances(plant(P.roundTree(11, { h: 6.5, leafA: 0x57b548, leafB: 0x8fd25a })), inner.slice(0, 26), { scale: [0.8, 1.3], yaw: 'random', sink: 0.25 });
    sc.instances(plant(P.bush(4, { color: 0x6cc24f, flower: 0xff7eb6 })), inner.slice(26), { scale: [1, 1.8], yaw: 'random', sink: 0.15 });

    // rocket on the hill beyond turn one; it launches every so often
    const pad = P.rocketPad({ h: 36 });
    sc.place(pad, ROCKET.x, ROCKET.z, { yaw: -0.6, y: 13 });
    // the pad stands on a concrete mesa: west of the pad the rendered hill falls to 8.3 m and the
    // pad (seated at 13) hovered nearly 5 m over it (#242)
    let mesaMin = Infinity; for (let a = 0; a < 360; a += 15) mesaMin = Math.min(mesaMin, track.terrainHeight(ROCKET.x + Math.cos(a * Math.PI / 180) * 13.5, ROCKET.z + Math.sin(a * Math.PI / 180) * 13.5));
    const mesa = new THREE.Mesh(new THREE.CylinderGeometry(13.4, 15, 13 - mesaMin + 1.2, 24), new THREE.MeshStandardMaterial({ color: 0xa8adb8, roughness: 0.9 }));
    mesa.position.set(ROCKET.x, (13 + mesaMin - 1.2) / 2, ROCKET.z); ctx.group.add(mesa); bake.add(mesa);
    const rk = pad.userData.rocket;
    pad.updateMatrixWorld(true);
    for (const child of [...pad.children]) if (child !== rk) bake.add(child);
    let rt = 14;
    const wp = new THREE.Vector3();
    anim.push((dt, time) => {
      rt += dt; const cycle = 52, t = rt % cycle;
      if (t < 5) {                                                   // ignition and lift-off
        const up = t < 1.2 ? 0 : Math.pow(t - 1.2, 2.2) * 9;
        rk.position.y = pad.userData.rocketBase + up; rk.visible = true;
        rk.getWorldPosition(wp);
        for (let i = 0; i < view.fx.count(t < 1.2 ? 40 : 90, dt); i++) {
          view.fx.flame(wp.x + rng.range(-1.5, 1.5), wp.y - 1, wp.z + rng.range(-1.5, 1.5), rng.range(-4, 4), -14 - rng() * 10, rng.range(-4, 4), [1, 0.7, 0.25], 4 + rng() * 3, 0.5);
          if (i % 2 === 0) view.fx.dust(wp.x + rng.range(-3, 3), Math.max(15, wp.y - 6), wp.z + rng.range(-3, 3), rng.range(-9, 9), rng.range(-2, 5), rng.range(-9, 9), [0.95, 0.95, 0.97], 7 + rng() * 6, 3.5, 0.55);
        }
      } else if (t < 22) { rk.visible = false; }                    // away
      else { rk.visible = true; rk.position.y = pad.userData.rocketBase; } // rolled back out
      void time;
    });

    // campus buildings on the hills
    const blocks = sc.scatter({ count: 11, min: 34, max: 120, maxSlope: 0.22, minGap: 46, where: (x, z) => Math.hypot(x - RING.x, z - RING.z) > RING.r + 20 && Math.hypot(x - ROCKET.x, z - ROCKET.z) > 40 && clearView(x, z) && free(x, z) && free(x + 14, z) && free(x - 14, z) && free(x, z + 14) && free(x, z - 14) });
    const accents = [0x38b6ff, 0xff4d6d, 0xffd23c, 0x2ee6a6, 0x9b6bff, 0xff8a3c];
    blocks.forEach((p, i) => {
      const w = rng.range(18, 30), d = rng.range(12, 18), yaw = Math.round(p.yaw / (Math.PI / 4)) * (Math.PI / 4), cs = Math.cos(yaw), sn = Math.sin(yaw);
      // seat on the lowest corner of the footprint in the rendered terrain, not the centre:
      // centre-seated blocks hovered a corner over the hillside (#242)
      const gy = Math.min(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => track.terrainHeight(p.x + cs * a * (w / 2 + 0.65) + sn * b * (d / 2 + 0.65), p.z - sn * a * (w / 2 + 0.65) + cs * b * (d / 2 + 0.65)))) - 0.25;
      const g = sc.place(P.campusBlock(i, { w, d, floors: 2 + (i % 3), accent: accents[i % accents.length] }), p.x, p.z, { yaw, y: gy }); bake.add(g);
    });
    const clearOfBuildings = (x, z) => clearView(x, z) && free(x, z) && !blocks.some(b => (b.x - x) ** 2 + (b.z - z) ** 2 < 20 * 20) && Math.abs(Math.hypot(x - RING.x, z - RING.z) - RING.r + RING.band / 2) > RING.band && Math.hypot(x - ROCKET.x, z - ROCKET.z) > 22;

    // trees: oaks over the hills, cypress avenues, palms on the fast corners
    // (scatter seatings are re-based on the rendered terrain: scatter seats by the kart ground(),
    // which parts company with the visible mesh on the conform slopes — #242)
    const oakSpots = sc.scatter({ count: 300, min: 15, max: 190, maxSlope: 0.6, minGap: 5, where: clearOfBuildings }).map(p => ({ ...p, y: track.terrainHeight(p.x, p.z) }));
    const oakA = plant(P.roundTree(1, { h: 7.5 })), oakB = plant(P.roundTree(2, { h: 9, leafA: 0x3f9e3a, leafB: 0x5dbb45 })), oakC = plant(P.roundTree(3, { h: 6, leafA: 0x6fc94a, leafB: 0x9ad65a }));
    sc.instances(oakA, oakSpots.filter((_, i) => i % 3 === 0), { scale: [0.8, 1.5], yaw: 'random', tilt: 0.04, sink: 0.25 });
    sc.instances(oakB, oakSpots.filter((_, i) => i % 3 === 1), { scale: [0.8, 1.6], yaw: 'random', tilt: 0.04, sink: 0.25 });
    sc.instances(oakC, oakSpots.filter((_, i) => i % 3 === 2), { scale: [0.8, 1.4], yaw: 'random', tilt: 0.04, sink: 0.25 });
    const cyp = plant(P.cypress(1, { h: 12 }));
    sc.instances(cyp, [...sc.along({ from: 7.2, to: 8.3, side: -1, offset: 14.5, spacing: 9 }), ...sc.along({ from: 3.3, to: 5.4, side: 1, offset: 14.5, spacing: 9 }), ...sc.along({ from: 3.3, to: 5.4, side: -1, offset: 14.5, spacing: 9 })].filter(p => clearView(p.x, p.z)), { scale: [0.85, 1.2] });
    const palmA = plant(P.palm(1, { h: 10 })), palmB = plant(P.palm(5, { h: 8.5 }));
    // palms line the shores and the climb; sc.along skips bridge samples, so none land on the deck
    const palmSpots = [...sc.along({ from: 20.35, to: 22.6, side: -1, offset: 14, spacing: 12 }), ...sc.along({ from: 1.6, to: 2.9, side: -1, offset: 14, spacing: 12 }), ...sc.along({ from: 22.15, to: 22.6, side: 1, offset: 14, spacing: 12 }),
      // Palm Drive: an unbroken avenue, close to the kerb on both sides
      ...sc.along({ from: 8.55, to: 10.35, side: 1, offset: 4.6, spacing: 9 }), ...sc.along({ from: 8.55, to: 10.35, side: -1, offset: 4.6, spacing: 9, phase: 4.5 })].filter(p => clearView(p.x, p.z));
    sc.instances(palmA, palmSpots.filter((_, i) => i % 2 === 0), { scale: [0.9, 1.25], yaw: 'random' });
    sc.instances(palmB, palmSpots.filter((_, i) => i % 2 === 1), { scale: [0.9, 1.25], yaw: 'random' });
    // shrubs and rocks close to the action (rendered-terrain seating, as the oaks: #242)
    const low = sc.scatter({ count: 240, min: 12.5, max: 46, maxSlope: 0.7, minGap: 2.5, where: clearOfBuildings }).map(p => ({ ...p, y: track.terrainHeight(p.x, p.z) }));
    sc.instances(partsOf(P.bush(1, { color: 0x58b548 })), low.filter((_, i) => i % 3 === 0), { scale: [0.8, 1.7], yaw: 'random', sink: 0.15 });
    sc.instances(plant(P.bush(2, { color: 0x79c94f, flower: 0xffd23c })), low.filter((_, i) => i % 3 === 1), { scale: [0.8, 1.5], yaw: 'random', sink: 0.15 });
    sc.instances(plant(P.bush(3, { color: 0x4aa544, flower: 0xff7eb6 })), low.filter((_, i) => i % 6 === 2), { scale: [0.8, 1.5], yaw: 'random', sink: 0.15 });
    sc.instances(partsOf(P.rock(1, { r: 1.3 })), low.filter((_, i) => i % 6 === 5), { scale: [0.6, 2], yaw: 'random', sink: 0.35, tints: [0xa8a096, 0x8f8880, 0xb7ada0] });

    // arrow boards on the outside of every real corner
    const chev = P.chevronBoard();
    for (const c of track.corners) {
      const side = c.dir > 0 ? -1 : 1, n = Math.max(2, Math.min(5, Math.round(c.len / 15)));
      for (let k = 0; k < n; k++) {
        const i = (c.i0 + Math.round(((k + 0.6) / n) * (c.len / track.ds))) % track.N;
        const p = sc.beside(track.cp[i], side, (side > 0 ? track.outerL[i] : track.outerR[i]) + 1.2);
        if (!clearView(p.x, p.z)) continue;   // never in front of a billboard (#376)
        const b = chev.clone(); sc.place(b, p.x, p.z, { yaw: p.yaw, lift: 0.05 }); if (c.dir > 0) b.scale.x = -1;   // the posts plant on the ground (#242: lift 0.9 left every board hovering)
        bake.add(b, false);
      }
    }

    // big billboards where you are looking anyway, all one atlas
    const frame = P.billboard(null, { w: 15, h: 5, legs: 6 });
    boards.forEach(({ p, yaw, text, bg, fg }) => {
      const f = frame.clone();
      // plant the frame on the lower of its two legs in the rendered terrain: centre-seated frames
      // hovered on slopes — the cp 10 board floated 7 m over the grass (#242)
      const gy = Math.min(...[-4.8, 4.8].map(u => { const [x, , z] = local({ ...p, yaw }, u, -0.3, 0); return track.terrainHeight(x, z); })) - 0.05;
      sc.place(f, p.x, p.z, { yaw, y: gy }); bake.add(f);
      atlas.place(board(text, { bg, fg, size: 118 }), [p.x + Math.sin(yaw) * 0.03, gy + 8.5, p.z + Math.cos(yaw) * 0.03], yaw, 15, 5);
      atlas.place(board(text, { bg, fg, size: 118 }), [p.x - Math.sin(yaw) * 0.46, gy + 8.5, p.z - Math.cos(yaw) * 0.46], yaw + Math.PI, 15, 5);   // and on the back
    });

    // life in the sky
    const cols = [[0xff4d6d, 0xffd23c], [0x38b6ff, 0xffffff], [0x2ee6a6, 0xffd23c], [0x9b6bff, 0xff7eb6], [0xff8a3c, 0xffffff]];
    const balloons = cols.map((c, i) => { const b = noShadow(P.balloon(c)); const a = (i / cols.length) * Math.PI * 2 + 0.4, r = 230 + (i % 2) * 90; b.position.set(Math.cos(a) * r, 55 + i * 9, 90 + Math.sin(a) * r); b.scale.setScalar(1.4 + (i % 3) * 0.3); ctx.group.add(b); return b; });
    const ship = noShadow(matte(P.blimp('LOSING MONEY AT SCALE'))); ship.scale.setScalar(1.25); ctx.group.add(ship);
    anim.push((dt, time) => {
      balloons.forEach((b, i) => { b.position.y += Math.sin(time * 0.4 + i * 1.7) * dt * 0.8; b.rotation.y += dt * 0.05; });
      const a = time * 0.035; ship.position.set(RING.x + Math.cos(a) * 150, 78 + Math.sin(time * 0.3) * 2, RING.z + Math.sin(a) * 120); ship.rotation.y = -a;
    });
    bake.flush();
    atlas.flush();
    joinSolids(ctx.group);
  },
};

/** For things too high in the sky for their shadow to be seen. */
const noShadow = root => { root.traverse(o => { o.castShadow = false; }); return root; };

/* ---------- the gags ---------- */
function gags({ faceTraffic, THREE, track, group, sc, rng, atlas, bake, taken, local, sign, board, legs, anim, view }) {
  const { FONT, SANS, fitText, strike } = S;
  const M4 = new THREE.Matrix4(), plasticDark = new THREE.MeshStandardMaterial({ color: 0x3a414c, roughness: 0.5, metalness: 0.3 });
  const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; whenFontsArrive(() => { draw(c.getContext('2d'), w, h); t.needsUpdate = true; }); return t; };
  const facing = (p, x, z) => Math.atan2(x - p.x, z - p.z);

  // ---- lap-by-lap (#121): signs with a canvas of their own, redrawn only when the lap changes ----
  const lapFns = [];
  let lapDrawn = 0;
  anim.push(() => { const lap = view.showLap || 1; if (lap !== lapDrawn) { lapDrawn = lap; for (const f of lapFns) f(lap, view); } });
  /** A sign texture of its own (not packed into the atlas), so it can be redrawn mid-race. draw(g, w, h). */
  const dynSign = (cw, ch, draw) => {
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.6 });
    const s = { mat, redraw() { draw(c.getContext('2d'), cw, ch); tex.needsUpdate = true; } };
    s.redraw();
    whenFontsArrive(() => s.redraw());
    return s;
  };
  /** A flat panel (w by h) in a dynSign's material, centred at [x, y, z], facing yaw. */
  const dynPanel = (s, w, h, c, yaw, twoFaces = false) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), s.mat);
    m.position.set(...c); m.rotation.y = yaw; group.add(m);
    // A double-sided material reverses the text when seen across the infield.
    // The tower and flipping board already have separate front and back faces.
    if (twoFaces) group.add(m.clone().rotateY(Math.PI));
  };

  // ---- the centerpiece: WE'RE PIVOTING TO ~~PETS~~ ~~SCOOTERS~~ ~~JUICE~~ ~~AI~~ KARTS ----
  {
    const { w: W, h: H } = PIVOT;
    // seat on the lower of the tower's two leg plinths in the rendered terrain: the infield
    // slopes under the tower, and centre-seating left one plinth hovering (#242)
    const plinthY = sx => { const [cx, , cz] = local({ x: PIVOT.x, z: PIVOT.z, yaw: PIVOT.yaw }, sx * W * 0.3, -2, 0); return Math.min(...[[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5], [0, 0]].map(([dx, dz]) => track.terrainHeight(cx + dx, cz + dz))); };
    const p = { x: PIVOT.x, z: PIVOT.z, yaw: PIVOT.yaw, y: Math.min(plinthY(-1), plinthY(1)) - 0.3 };
    const t = S.pivotTower({ w: W, h: H, legs: PIVOT.legs }); sc.place(t, p.x, p.z, { yaw: p.yaw, y: p.y }); const by = p.y + t.userData.boardY; bake.add(t);
    taken.push([p.x, p.z, 34]);
    // the list is alive (#121): one more fad is crossed out each lap, and the last one standing is KARTS
    const FADS = ['PETS', 'SCOOTERS', 'JUICE', 'AI', 'KARTS'];
    let fadLap = 1, fadFinal = false;
    const pivotSign = dynSign(1024, 1024, (g, w, h) => {
      const cur = fadFinal ? 4 : Math.min(1 + fadLap, 3);   // lap 1: JUICE, lap 2: AI, final lap: KARTS
      g.fillStyle = '#fffdf6'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#1a1d29'; g.lineWidth = 26; g.strokeRect(13, 13, w - 26, h - 26);
      fitText(g, "WE'RE PIVOTING TO", w / 2, h * 0.085, w * 0.86, 100, FONT, '#1a1d29', { lines: 1 });
      FADS.forEach((s, k) => {
        const y = h * (0.178 + k * 0.096);
        if (k === cur) { g.fillStyle = '#12142b'; g.fillRect(w * 0.07, y - h * 0.05, w * 0.86, h * 0.1); }
        const sz = fitText(g, s, w / 2, y, w * 0.8, k === cur ? 106 : 94, FONT, k < cur ? '#4d5463' : k === cur ? '#ffd23c' : '#b6bcc7', { lines: 1 });
        if (k < cur) { const tw = g.measureText(translate(s)).width; strike(g, w / 2 - tw / 2 - 26, w / 2 + tw / 2 + 26, y - sz * 0.06, sz); }
      });
      // the small print sits under the list and the neon AI's box under that, so the neon never covers lettering (#397)
      fitText(g, fadFinal ? '(ABSOLUTELY FINAL PIVOT)' : '(NEXT PIVOT: TBD)', w / 2, h * 0.662, w * 0.82, 56, SANS, '#e0202a', { lines: 1 });
      g.fillStyle = '#12142b'; g.fillRect(w * 0.1, h * 0.71, w * 0.8, h * 0.24);
    });
    lapFns.push((lap, vw) => { fadLap = lap; fadFinal = !!vw.finalLap; pivotSign.redraw(); });
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    dynPanel(pivotSign, W, H, [p.x + fx * 0.05, by, p.z + fz * 0.05], p.yaw);
    dynPanel(pivotSign, W, H, [p.x - fx * 1.55, by, p.z - fz * 1.55], p.yaw + Math.PI);
    // the AI is neon, and it is never quite stable
    const ai = canvasTex(512, 172, (g, w, h) => {
      g.fillStyle = '#12142b'; g.fillRect(0, 0, w, h);
      g.shadowColor = '#ff3fb4'; g.shadowBlur = 18;
      fitText(g, 'AI', w * 0.5, h * 0.56, w * 0.6, 170, FONT, '#ff5cc4', { lines: 1, stroke: '#ffd1ee', lw: 6 });
      g.shadowBlur = 0; g.fillStyle = '#ffd23c';
      for (const [x, y, s] of [[0.2, 0.3, 22], [0.82, 0.25, 16], [0.78, 0.75, 20], [0.16, 0.74, 14]]) { g.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, rr = k % 2 ? s * 0.35 : s; g.lineTo(x * w + Math.cos(a) * rr, y * h + Math.sin(a) * rr); } g.fill(); }
    });
    const aiMat = new THREE.MeshStandardMaterial({ map: ai, emissiveMap: ai, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.5 });
    for (const s of [1, -1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.78, H * 0.22), aiMat);
      const off = s > 0 ? 0.12 : -1.62;
      m.position.set(p.x + fx * off, by - H * 0.33, p.z + fz * off); m.rotation.y = p.yaw + (s > 0 ? 0 : Math.PI); group.add(m);
    }
    // on the final lap the pivot moves on: the neon AI sign sputters, sparks, and dies
    let aiGlow = 1, aiDied = false;
    anim.push((dt, time) => {
      aiGlow += ((view.finalLap ? 0 : 1) - aiGlow) * Math.min(1, dt * 1.6);
      const flick = Math.sin(time * 23) > 0.93 ? 0.25 : 1;
      aiMat.emissiveIntensity = (0.45 + 0.3 * (0.5 + 0.5 * Math.sin(time * 3.1))) * flick * (0.03 + 0.97 * aiGlow);
      if (view.finalLap && !aiDied) {
        aiDied = true;
        for (let k = 0; k < 16; k++) view.fx.spark(p.x + fx * 1.2 + rng.range(-9, 9), by - H * 0.33 + rng.range(-3, 3), p.z + fz * 1.2 + rng.range(-9, 9), rng.range(-3, 3), rng.range(-4, 1), rng.range(-3, 3), [1, 0.36, 0.77], 0.5 + rng() * 0.5, 1.4 + rng());
      }
    });
  }

  // At the split crest, the jump passes under a physical opening bell and its airborne coin
  // line. Either lane rejoins before the downhill sweeper; the grounded lane gets the pad.
  {
    const ramp = track.ramps[0], lip = ramp.s1, centre = track.pointAt(lip, -12, new THREE.Vector3());
    const axis = track.pointAt(lip, ramp.lat, new THREE.Vector3());
    const yaw = Math.atan2(centre.z - axis.z, axis.x - centre.x);
    const { stand, bell } = S.openingBell();
    sc.place(stand, centre.x, centre.z, { y: centre.y, yaw }); bake.add(stand);
    const head = local({ ...centre, yaw }, 7.8, 0, centre.y + 13.1);
    const pivot = new THREE.Group();
    pivot.position.set(...head); pivot.rotation.y = yaw;
    pivot.add(bell); group.add(pivot);
    const plate = board('OPENING BELL', { bg: '#10382f', fg: '#fff2a9', size: 118, lines: 1 }, 768, 196);
    const face = track.yawAt(lip) + Math.PI;
    // the plate stands on top of the arm (whose top is 0.45 m above the head): hung in front of it, the arm's
    // front beam ran across the lettering (#397). A dark backing hides the plate's mirrored back.
    const PW = 10.5, PH = 2.7, py = head[1] + 0.47 + PH / 2;
    atlas.place(plate, [head[0] + Math.sin(face) * 1.18, py, head[2] + Math.cos(face) * 1.18], face, PW, PH);
    const backing = new THREE.Mesh(new THREE.BoxGeometry(PW + 0.3, PH + 0.3, 0.14), plasticDark);
    backing.position.set(head[0] + Math.sin(face) * 1.06, py, head[2] + Math.cos(face) * 1.06); backing.rotation.y = face; group.add(backing); bake.add(backing);
    const previous = new Map();
    let swing = 0, phase = 0;
    anim.push(dt => {
      for (const kart of view.race?.karts || []) {
        const last = previous.get(kart);
        if (last >= lip - 6 && last < lip && kart.s >= lip && kart.s <= lip + 6 &&
            Math.abs(kart.hit.lat - ramp.lat) <= ramp.half) { swing = 0.60; phase = 0; }
        previous.set(kart, kart.s);
      }
      phase += dt * 5.2;
      swing *= Math.exp(-dt * 1.5);
      bell.rotation.x = swing * Math.sin(phase);
    });
    taken.push([centre.x, centre.z, 8]);
  }

  // ---- the bridge exit: robotaxis frozen in a ring around one traffic cone ----
  {
    const c = DEPOT, R = 8;
    // A level motor pool cut into the far bank. Step the retaining drum down
    // into the rendered hillside; all ten vehicles stand on the same slab.
    const rim = Array.from({ length: 24 }, (_, k) => {
      const a = k * Math.PI / 12;
      return track.terrainHeight(c.x + Math.sin(a) * 12.5, c.z + Math.cos(a) * 12.5);
    });
    const deck = Math.max(...rim) + 0.15, bottom = Math.min(...rim) - 0.6;
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(12.5, 12.8, deck-bottom, 32), S.farmMats().trim);
    yard.position.set(c.x, (deck+bottom)/2, c.z); group.add(yard); bake.add(yard);
    const paving = new THREE.Mesh(new THREE.CylinderGeometry(12.4, 12.5, 0.18, 32), plasticDark);
    paving.position.set(c.x, deck, c.z); group.add(paving); bake.add(paving);
    const cars = [];
    for (let k = 0; k < 10; k++) {
      const a = k * Math.PI / 5, x = c.x + Math.cos(a) * R, z = c.z + Math.sin(a) * R;
      cars.push({ x, z, y: deck + 0.09, yaw: Math.atan2(c.x - x, c.z - z) });
    }
    sc.instances(partsOf(S.robotaxi()), cars, { scale: 1.35 });
    const cone = P.cone3d(); sc.place(cone, c.x, c.z, { scale: 4.3, y: deck + 0.09 }); bake.add(cone);
    const sp = sc.beside(22.13, 1, 14); sp.y = track.terrainHeight(sp.x, sp.z); sp.yaw = faceTraffic(sp, 22.13, 62);
    legs(sp, 16, 9.5);
    atlas.place(board('ALL RIDES DELAYED: 1 CONE', { bg: '#ffffff', fg: '#1a1d29', kicker: 'ROBOTAXI DEPOT', kfg: '#e23b3b', border: '#1a1d29', size: 120 }, 768, 300), local(sp, 0, 0, sp.y + 12.5), sp.yaw, 17, 6.6);
    taken.push([c.x, c.z, 24], [sp.x, sp.z, 12]);
  }

  // ---- the climb: shipping containers sold as luxury micro-lofts ----
  {
    const p = sc.beside(2.1, 1, 25); p.yaw += 0.08;
    // The slope rises through the left container and its lettering. Use a level foundation
    // for the whole stack, deep enough to reach the downhill edge too.
    const heights = [-18.4, 0, 18.4].map(u => { const [x, , z] = local(p, u, 1.225, 0); return track.terrainHeight(x, z); });
    p.y = Math.max(...heights);
    const base = Math.min(...heights) - 0.5, top = p.y - 0.15;
    const footing = new THREE.Mesh(new THREE.BoxGeometry(36.8, top - base, 2.45), new THREE.MeshStandardMaterial({ color: 0x8b93a6 }));
    sc.place(footing, p.x, p.z, { yaw: p.yaw, y: (base + top) / 2 }); bake.add(footing);
    const st = S.containerStack(); sc.place(st, p.x, p.z, { yaw: p.yaw, y: p.y - 0.2 }); bake.add(st);
    legs({ ...p, ...xz(local(p, 0, -1.2, 0)) }, 26, 13);
    atlas.place(board('LUXURY MICRO-LOFTS $4,200/MO', { bg: '#1a1d29', fg: '#ffd23c', kicker: 'NOW LEASING', kfg: '#ffffff', size: 120 }, 1024, 300), local(p, 0, -1.0, p.y + 10.6), p.yaw, 26, 7.6);
    [['PET FRIENDLY (NO PETS)', -12.4], ['ROOMMATES INCLUDED (9)', 0], ['40 SQ FT OF VIBES', 12.4]].forEach(([t, u]) => atlas.place(board(t, { bg: '#ffffff', fg: '#1a1d29', size: 100, border: '#1a1d29' }, 640, 160), local(p, u, 1.5, p.y + 1.25), p.yaw, 6.2, 1.55));
    taken.push([p.x, p.z, 26]);
  }

  // ---- the esses: the unicorn balloon over its HQ, slowly deflating ----
  {
    // moved a little down the hill and planted on its lowest corner (#242): at cp 3.9 the bowl
    // rim ran 9 m up the block's front face; at cp 3.5 the same footprint varies by ~1.6 m
    const p = sc.beside(3.5, 1, 36), hq = P.campusBlock(7, { w: 30, d: 16, floors: 3, accent: 0xff7eb6 });
    p.y = Math.min(...[[-15.65, 8.65], [15.65, 8.65], [-15.65, -8.65], [15.65, -8.65]].map(([u, v]) => { const [x, , z] = local(p, u, v, 0); return track.terrainHeight(x, z); })) - 0.25 + 0.4;
    sc.place(hq, p.x, p.z, { yaw: p.yaw, y: p.y - 0.4 }); bake.add(hq);
    const roof = p.y - 0.4 + 3 * 3.4 + 0.6;
    // The road doglegs past this office. Face its valuation toward the uphill
    // approach, away from the tether and the final-lap banner on the roof.
    // The 20 m panel faces almost across the shoulder here. Give its near end
    // 6 m of clearance on the bend and lift the lettering above the Hockey
    // Stick Ventures board that otherwise hides it on approach to the crest.
    const ticker = sc.beside(3.82, 1, 16), tickerHeight = 16;
    ticker.y = ticker.roadY;
    ticker.yaw = faceTraffic(ticker, 3.82, 58, 13);
    // Seat the double-sided ticker on the posts. The usual rear mounting would mask its back.
    legs({ ...ticker, ...xz(local(ticker, 0, 0.4, 0)) }, 20, tickerHeight - 3.6, 0x543246);
    taken.push([ticker.x, ticker.z, 11]);
    // the valuation doubles every lap (#121) — until the final-lap correction takes it to zero
    let valLap = 1, valFinal = false;
    const valSign = dynSign(768, 300, (g, w, h) => {
      const caption = valFinal ? 'UNICORNLY · DOWN ROUND' : 'UNICORNLY · VALUATION';
      const amount = valFinal ? '$0' : `$${2 ** (valLap - 1)}B`;
      g.fillStyle = valFinal ? '#941f34' : '#582343'; g.fillRect(0, 0, w, h);
      g.fillStyle = valFinal ? '#ffd35e' : '#ff9acb'; g.fillRect(0, 0, w, h * 0.31);
      fitText(g, caption, w / 2, h * 0.17, w * 0.92, h * 0.22, SANS, '#241420', { lines: 1 });
      fitText(g, amount, w / 2, h * 0.69, w * 0.9, h * 0.67, FONT, '#ffffff', { lines: 1 });
    });
    lapFns.push((lap, vw) => { valLap = lap; valFinal = !!vw.finalLap; valSign.redraw(); });
    dynPanel(valSign, 20, 7.8, local(ticker, 0, 0, ticker.y + tickerHeight), ticker.yaw, true);
    const u = S.unicorn({ L: 32 }), uy = track.py[p.i] + 24, uyaw = facing(p, 196, 105) + Math.PI / 2;
    const ux = p.x, uz = p.z; u.position.set(ux, uy, uz); u.rotation.y = uyaw; group.add(u);
    // the tether, with a banner on it
    const teth = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1, 6).translate(0, 0.5, 0), plasticDark); teth.position.set(ux, roof, uz); group.add(teth);
    // Unfurl to the left of the tether. The venture board masks the right side
    // on approach, and a cypress needs to stay out of the view on the left.
    const ban = atlas.mesh(board('DOWN ROUND IN PROGRESS', { bg: '#ffffff', fg: '#e23b3b', border: '#e23b3b', size: 120 }, 768, 220), 20, 5.7);
    const banGrp = new THREE.Group(); ban.position.x = -10.3; banGrp.add(ban); banGrp.position.set(ux, roof + 7, uz); banGrp.rotation.y = faceTraffic(p, 3.5, 92, 14); group.add(banGrp);
    taken.push([p.x, p.z, 26]);
    const head = u.userData.head;
    banGrp.visible = false;   // the DOWN ROUND banner only unfurls when it happens (#121)
    let slump = 0;
    anim.push((dt, time) => {
      // inflated and proud for two laps; on the final lap the down round lets the air out
      slump += ((view.finalLap ? 1 : 0) - slump) * Math.min(1, dt * 0.55);
      const k = slump * slump * (3 - 2 * slump);
      u.scale.set(1 - 0.18 * k, 1 - 0.42 * k, 1 - 0.1 * k); u.position.y = uy - 7 * k + Math.sin(time * 0.7) * 0.6 * (1 - k); u.rotation.z = 0.3 * k + 0.03 * Math.sin(time * 0.5) * (1 - k);
      head.rotation.x = 0.85 * k;
      teth.scale.y = Math.max(1, u.position.y - 4.5 * u.scale.y - roof);
      banGrp.visible = k > 0.25;
    });
  }

  // ---- after the crest: the rental scooter graveyard ----
  {
    // the heap moved down the hill (#242): at cp 6.8 it was seated by the kart ground() on a
    // conform spike ~8 m above the rendered slope, so the whole cone hovered over the grass.
    // Here the rendered rim varies by ~1.5 m, and the cone is planted below its lowest rim point.
    const p = sc.beside(7.5, 1, 30), H = 11, R = 13, ic = track.indexAtCp(6.25);
    let rimMin = Infinity; for (let a = 0; a < 360; a += 15) rimMin = Math.min(rimMin, track.terrainHeight(p.x + Math.cos(a * Math.PI / 180) * R, p.z + Math.sin(a * Math.PI / 180) * R));
    const base = rimMin - 1.0, surf = (x, z) => { const d = Math.hypot(x - p.x, z - p.z); return d >= R ? -Infinity : base + H * (1 - d / R); };
    const mound = new THREE.Mesh(new THREE.ConeGeometry(R, H, 18, 1, true), new THREE.MeshStandardMaterial({ color: 0x7c6a52, roughness: 0.95 }));
    mound.position.set(p.x, base + H / 2, p.z); group.add(mound); bake.add(mound);
    const cols = [0x22c55e, 0xff4d6d, 0x111827, 0xffd23c, 0x38b6ff], parts = cols.map(c => partsOf(S.scooter(c))), mats = cols.map(() => []);
    const E = new THREE.Euler(), Q = new THREE.Quaternion(), Sx = new THREE.Vector3(2.4, 2.4, 2.4);
    for (let k = 0; k < 110; k++) {
      const hh = Math.pow(rng(), 0.8) * (H - 0.5), rr = (R * (1 - hh / H)) * (0.8 + rng() * 0.2), a = rng() * Math.PI * 2;
      const sx = p.x + Math.cos(a) * rr, sz = p.z + Math.sin(a) * rr;
      E.set(rng() * 6.28, rng() * 6.28, rng() * 6.28); Q.setFromEuler(E);
      // each scooter rests on the cone's surface at its own radius — or on the dirt where the
      // real slope pokes through the cone's rim — never in the air beside the heap
      mats[k % cols.length].push(new THREE.Matrix4().compose(new THREE.Vector3(sx, Math.max(surf(sx, sz), track.terrainHeight(sx, sz)) + 0.15, sz), Q, Sx));
    }
    parts.forEach((pt, k) => bake.copies(pt, mats[k], false));
    const sp = { ...p, y: base, yaw: facing(p, track.px[ic], track.pz[ic]) };   // the sign stands on top of the heap, facing the karts coming over the crest
    legs(sp, 18, H + 7, 0x3a414c, (x, z) => Math.max(track.terrainHeight(x, z), surf(x, z)));
    atlas.place(board('UNLOCK $1. ABANDON FREE.', { bg: '#22c55e', fg: '#ffffff', kicker: 'SCOOTER SHARE', kfg: '#1a1d29', size: 120 }, 768, 300), local(sp, 0, 0, sp.y + H + 7.5), sp.yaw, 18, 7);
    taken.push([p.x, p.z, R + 6]);
  }

  // ---- the downhill: the fifteen-minute standup, now in its ninth hour ----
  {
    const p = sc.beside(8.85, 1, 26), people = [], sleepers = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2, x = p.x + Math.cos(a) * 4.5, z = p.z + Math.sin(a) * 4.5;
      (k === 2 || k === 6 ? sleepers : people).push({ x, z, y: track.terrainHeight(x, z), yaw: Math.atan2(p.x - x, p.z - z) });
    }
    sc.instances(partsOf(P.spectator()), people, { scale: 2.1, tints: P.CROWD_TINTS, cast: false });
    sc.instances(partsOf(P.spectator()), sleepers.map(s => ({ ...s, y: s.y + 0.55 })), { scale: 2.1, tints: P.CROWD_TINTS, cast: false, tilt: 0 }).forEach(m => { for (let k = 0; k < m.count; k++) { m.getMatrixAt(k, M4); M4.multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)); m.setMatrixAt(k, M4); } m.instanceMatrix.needsUpdate = true; });
    // the whiteboard, at the meeting's near edge just before the Palm Drive gate: inside it, the gate's right
    // pillar stood between it and the karts all the way down the hill (#397)
    const wb = sc.beside(8.47, 1, 11); wb.y = track.terrainHeight(wb.x, wb.z); wb.yaw = faceTraffic(wb, 8.47);
    legs(wb, 8.5, 5.2, 0x9aa3ad);
    atlas.place(board('BLOCKERS: THIS MEETING', { bg: '#ffffff', fg: '#1f6bff', border: '#9aa3ad', size: 130, font: SANS }, 768, 320), local(wb, 0, 0, wb.y + 5.2), wb.yaw, 12.6, 5.25);
    // the clock on a mast, hands spinning, and the banner under it
    const cp = { ...p, ...xz(local(p, 0, -9, 0)) }; cp.y = track.terrainHeight(cp.x, cp.z);
    legs(cp, 16, 18);
    const cy = cp.y + 17, CR = 4.2;
    const round = S.makeAtlas(group, { S: 512, cutout: true }), face = round.add(512, 512, (g, w, h) => {
      g.fillStyle = '#fffdf6'; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 4, 0, 7); g.fill();
      g.fillStyle = '#1a1d29'; g.font = `bold 84px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      [['12', 0], ['3', 3], ['6', 6], ['9', 9]].forEach(([s, k]) => { const a = k / 12 * Math.PI * 2; g.fillText(s, w / 2 + Math.sin(a) * w * 0.36, h / 2 - Math.cos(a) * h * 0.36); });
      for (let k = 0; k < 12; k++) if (k % 3) { const a = k / 12 * Math.PI * 2; g.beginPath(); g.arc(w / 2 + Math.sin(a) * w * 0.38, h / 2 - Math.cos(a) * h * 0.38, 10, 0, 7); g.fill(); }
    });
    round.place(face, local(cp, 0, 0.1, cy), cp.yaw, CR * 2, CR * 2); round.place(face, local(cp, 0, 0.05, cy), cp.yaw + Math.PI, CR * 2, CR * 2); round.flush();
    const rim = S.clockRim(CR); sc.place(rim, ...xzArgs(local(cp, 0, 0.15, 0)), { y: cy, yaw: cp.yaw }); bake.add(rim);
    const handMat = new THREE.MeshStandardMaterial({ color: 0xe23b3b, roughness: 0.4 });
    const hands = [[0.22, CR * 0.85, 9], [0.32, CR * 0.55, 0.75]].map(([wd, len, sp]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(wd, len, 0.12).translate(0, len / 2 - 0.3, 0), handMat), g = new THREE.Group();
      g.position.set(...local(cp, 0, 0.35, cy)); g.rotation.y = cp.yaw; g.add(m); group.add(g); return [m, sp];
    });
    anim.push((dt) => { for (const [m, sp] of hands) m.rotation.z -= dt * sp; });
    atlas.place(board('15-MIN STANDUP: HOUR 9', { bg: '#1f6bff', fg: '#ffffff', size: 120 }, 1024, 220), local(cp, 0, 0.1, cy - CR - 2.6), cp.yaw, 17, 3.65);
    taken.push([p.x, p.z, 16], [cp.x, cp.z, 12]);
  }

  // ---- the final corner: the HQ whose sign can't make up its mind ----
  {
    // It stands 100 m up the hairpin's exit line, just right of the Quad's arch and over it, facing the karts coming out:
    // beside the exit (cp 14.35, 26 m out) its sign sat at the edge of the screen and climbed out of the top of it
    // before anyone could read it (#397).
    const p = { x: -118, z: 58 }; p.y = track.terrainHeight(p.x, p.z);
    const fyaw = faceTraffic(p, 13.3, 0, 10), FL = 4, UP = 5.5;   // its sight line keeps the oaks out of the way
    const hq = P.campusBlock(2, { w: 36, d: 18, floors: FL, accent: 0x1f6bff });
    sc.place(hq, p.x, p.z, { yaw: fyaw, y: p.y - 0.4 }); bake.add(hq);
    const roof = p.y - 0.4 + FL * 3.4 + 0.6, mast = S.post(UP - 4.2, 0.5); sc.place(mast, p.x, p.z, { y: roof }); bake.add(mast);
    const flip = new THREE.Group(); flip.position.set(p.x, roof + UP, p.z); flip.rotation.y = fyaw; group.add(flip);
    // Both faces carry the same message, swapped while the sign is edge-on mid-flip: whichever face has come
    // round to the karts reads HIRING, then LAYOFFS, then HIRING again. (With a fixed message per face, LAYOFFS
    // faced the karts only from behind the flip, and never read from the road: #397.)
    let hiring = true;
    const flipSign = dynSign(768, 230, (g, w, h) => hiring ? S.signDraw("WE'RE HIRING!", { bg: '#16a34a', fg: '#ffffff', size: 150, lines: 1 })(g, w, h) : S.signDraw("LAYOFFS (WE'RE A FAMILY)", { bg: '#e23b3b', fg: '#ffffff', size: 130 })(g, w, h));
    for (const z of [0.06, -0.06]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(26, 7.8), flipSign.mat); m.position.z = z; if (z < 0) m.rotation.y = Math.PI; flip.add(m); }
    const backing = new THREE.Mesh(new THREE.BoxGeometry(26.6, 8.4, 0.1), plasticDark); flip.add(backing);
    anim.push((dt, time) => {
      const t = time % 8, a = t < 3.4 ? 0 : t < 4 ? (t - 3.4) / 0.6 : t < 7.4 ? 1 : 1 - (t - 7.4) / 0.6;
      flip.rotation.y = fyaw + Math.PI * (a * a * (3 - 2 * a));
      if (hiring !== (a < 0.5)) { hiring = a < 0.5; flipSign.redraw(); }
    });
    taken.push([p.x, p.z, 28]);
  }

  // ---- the infield: NOW HIRING until the correction — then the sign flips and the layoff cones come out ----
  {
    const sp = sc.beside(20.08, -1, 21); sp.y = track.terrainHeight(sp.x, sp.z); sp.yaw = faceTraffic(sp, 20.08);
    legs(sp, 16, 9.5);
    let layFinal = false;
    const laySign = dynSign(768, 300, (g, w, h) => {
      if (layFinal) S.signDraw('LAYOFFS AT 3PM', { bg: '#e23b3b', fg: '#ffffff', kicker: 'ALL HANDS', kfg: '#ffd23c', size: 118 })(g, w, h);
      else S.signDraw('NOW HIRING!', { bg: '#16a34a', fg: '#ffffff', kicker: 'ALL HANDS', kfg: '#1a1d29', size: 130, lines: 1 })(g, w, h);
    });
    lapFns.push((lap, vw) => { layFinal = !!vw.finalLap; laySign.redraw(); });
    dynPanel(laySign, 17, 6.6, local(sp, 0, 0, sp.y + 12.5), sp.yaw, true);
    // the cones come out with the pink slips: a cordon in front of the sign, hidden until the final lap
    const coneSpots = [];
    for (let k = 0; k < 9; k++) { const [x, , z] = local(sp, -9 + k * 2.25, 3.4, 0); coneSpots.push({ x, z, y: track.terrainHeight(x, z), yaw: rng.range(-0.4, 0.4) }); }
    const cones = sc.instances(partsOf(P.cone3d()), coneSpots, { scale: 1.5, cast: false });
    cones.forEach(m => { m.visible = false; });
    lapFns.push((lap, vw) => cones.forEach(m => { m.visible = !!vw.finalLap; }));
    taken.push([sp.x, sp.z, 13]);
  }

  // ---- the Golden Gate (#168): the lap itself crosses the bay on the deck ----
  {
    // The road IS the bridge here (bridges 20.45-22.12 in the track data: engine deck, pillars and
    // guardrails). This block adds what makes it the Golden Gate: two orange tower portals the
    // karts drive through, main cables with suspenders overhead, orange edge girders, concrete
    // anchor blocks on the shores, and the toll gantry at the deck entry. Everything is placed
    // from the track's own samples, so it follows the deck (and its banking) exactly.
    const ORANGE = new THREE.MeshStandardMaterial({ color: 0xc0362c, roughness: 0.42, metalness: 0.3 });
    const CONC = new THREE.MeshStandardMaterial({ color: 0x8b93a6, roughness: 0.8 });
    const gg = new THREE.Group(); group.add(gg);
    const put = (geo, mat, x, y, z, yaw = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = yaw; gg.add(m); return m; };
    const PV = new THREE.Vector3();
    /** Road-frame point at a control-point param: {x,y,z} on the deck plane at lat, plus the road yaw. */
    const at = (cp, lat = 0) => { const s = track.sAtCp(cp); track.pointAt(s, lat, PV); return { x: PV.x, y: PV.y, z: PV.z, yaw: track.yawAt(s) }; };
    const LEG = 11.3, SUS = 10.6;   // tower legs / cable plane, and the suspender + girder line, just outside the guardrail

    // the two tower portals: legs from below the waterline to 30 m over the deck, four portal beams
    const towerAt = [21.08, 21.72];
    for (const tc of towerAt) {
      const c = at(tc), top = c.y + 30, bot = -4;
      for (const s of [-1, 1]) {
        const lp = at(tc, s * LEG);
        put(new THREE.BoxGeometry(1.7, top - bot, 1.7), ORANGE, lp.x, (top + bot) / 2, lp.z, c.yaw);
        put(new THREE.BoxGeometry(5, 3.4, 5), CONC, lp.x, -2.6, lp.z, c.yaw);            // the pier footing, awash
        put(new THREE.BoxGeometry(3.1, 1.1, 3.1), ORANGE, lp.x, top + 0.4, lp.z, c.yaw); // cap
      }
      // Stepped Art Deco caps, gold approach lights and an open upper truss. The
      // clear lower portal frames the deck, cable sweep and second tower together.
      for (const dy of [11.2, 21.5, 28]) put(new THREE.BoxGeometry(LEG * 2 + 1.7, 1.05, 1.2), ORANGE, c.x, c.y + dy, c.z, c.yaw);
      for (const side of [-1, 1]) {
        const leg = at(tc, side * LEG);
        put(new THREE.BoxGeometry(2.55, 4.3, 2.4), ORANGE, leg.x, top-1.15, leg.z, c.yaw);
        const beacon = local(c, side * LEG, -1.08, top - 1.4);
        put(new THREE.BoxGeometry(0.75, 2.5, 0.18), S.farmMats().gold, ...beacon, c.yaw);
      }
      for (let k = 0; k < 4; k++) {
        const a = local(c, -LEG + k * LEG / 2, 0, c.y + (k % 2 ? 28 : 21.5));
        const b = local(c, -LEG + (k + 1) * LEG / 2, 0, c.y + (k % 2 ? 21.5 : 28));
        const direction = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
        const brace = put(new THREE.BoxGeometry(0.55, direction.length(), 0.55), ORANGE,
          (a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2);
        brace.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), direction.normalize());
      }
      taken.push([c.x, c.z, 13]);
    }
    // anchor blocks where the cables come down to the shores
    for (const ac of [20.47, 22.09]) for (const s of [-1, 1]) {
      const ap = at(ac, s * LEG), top = ap.y + 0.4;
      put(new THREE.BoxGeometry(6.5, top + 3.5, 5.5), CONC, ap.x, (top - 3.5) / 2, ap.z, ap.yaw);
      taken.push([ap.x, ap.z, 8]);
    }
    // the main cables: shore anchor, up over tower A, the long sag across the main span, tower B, down
    const cableY = (cp) => {
      const d = at(cp).y;
      if (cp < towerAt[0]) { const t = (cp - 20.5) / (towerAt[0] - 20.5); return d + 1.2 + (29.2 - 1.2) * t * t - Math.sin(t * Math.PI) * 1.1; }
      if (cp > towerAt[1]) { const t = (cp - towerAt[1]) / (22.05 - towerAt[1]); return d + 29.2 + (1.2 - 29.2) * t * t - Math.sin(t * Math.PI) * 1.1; }
      const t = (cp - towerAt[0]) / (towerAt[1] - towerAt[0]);
      return d + 2.4 + (29.2 - 2.4) * (2 * t - 1) ** 2;
    };
    for (const s of [-1, 1]) {
      const pts = [];
      for (let cp = 20.5; cp <= 22.051; cp += 0.045) { const p = at(cp, s * LEG); pts.push(new THREE.Vector3(p.x, cableY(cp), p.z)); }
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 72, 0.34, 6), ORANGE);
      gg.add(tube);
      // suspenders: from the cable down to the girder line, every ~6 m of deck
      for (let cp = 20.56; cp <= 22.02; cp += 0.07) {
        const topP = at(cp, s * LEG), botP = at(cp, s * SUS), cy = cableY(cp), by = botP.y + 0.1;
        if (cy - by < 1.6) continue;
        put(new THREE.BoxGeometry(0.16, cy - by, 0.16), ORANGE, botP.x + (topP.x - botP.x) / 2, (cy + by) / 2, botP.z + (topP.z - botP.z) / 2, botP.yaw);
      }
    }
    // orange edge girders riding just under the deck edge, the whole span
    for (const s of [-1, 1]) {
      let prev = at(20.46, s * SUS);
      for (let cp = 20.5; cp <= 22.121; cp += 0.04) {
        const p = at(cp, s * SUS), mx = (prev.x + p.x) / 2, mz = (prev.z + p.z) / 2;
        const len = Math.hypot(p.x - prev.x, p.z - prev.z) + 0.5;
        put(new THREE.BoxGeometry(0.35, 1.3, len), ORANGE, mx, (prev.y + p.y) / 2 - 0.82, mz, Math.atan2(p.x - prev.x, p.z - prev.z));
        prev = p;
      }
    }
    bake.add(gg);
    // A roadside toll booth leaves the entire suspension span in the windshield.
    const booth = at(20.54, -16.0);
    booth.yaw = faceTraffic(booth, 20.54, 56);
    const structure = S.tollBooth();
    sc.place(structure, booth.x, booth.z, { yaw: booth.yaw, y: booth.y - 0.3 }); bake.add(structure);
    const toll = board('YOUR EQUITY', { bg: '#8c211f', fg: '#ffffff', kicker: 'BRIDGE TOLL', kfg: '#ffda68', size: 150, lines: 1 }, 768, 256);
    atlas.place(toll, local(booth, 0, 2.55, booth.y + 6.55), booth.yaw, 11.8, 3.9);
  }

  // ---- the landmarks: a Hoover Tower on the climb meadow, watching the esses ----
  {
    const tp = sc.beside(2.25, 1, 36);
    // planted on the lowest corner of its slab in the rendered terrain: the meadow tilts
    // under the tower and one corner hovered (#242)
    const hy = Math.min(...[[-6.5, 6.5], [6.5, 6.5], [-6.5, -6.5], [6.5, -6.5]].map(([u, v]) => { const [x, , z] = local(tp, u, v, 0); return track.terrainHeight(x, z); })) - 0.2;
    const tw = S.hooverTower({}); sc.place(tw, tp.x, tp.z, { yaw: tp.yaw, y: hy }); bake.add(tw);
    const sp = sc.beside(2.25, 1, 22);
    legs(sp, 15, 8);
    atlas.place(board('HOOVER TOWER', { bg: '#d9c096', fg: '#7a2d1e', kicker: 'THE FARM · PARKING $47', kfg: '#1a1d29', size: 118 }, 768, 300), local(sp, 0, 0, sp.y + 10.5), sp.yaw, 16, 6);
    taken.push([tp.x, tp.z, 15], [sp.x, sp.z, 10]);
  }

  // ---- the landmarks: the garage where it all started, outside the chicane ----
  {
    const p = sc.beside(9.75, 1, 14); p.yaw = faceTraffic(p, 9.75);
    // seated on the lowest point of walls and driveway in the rendered terrain (#242)
    const gy = Math.min(...[[-4.75, 3.5], [4.75, 3.5], [-4.75, -3.5], [4.75, -3.5], [0, 11.85]].map(([u, v]) => { const [x, , z] = local(p, u, v, 0); return track.terrainHeight(x, z); })) - 0.05;
    const garage = S.garage();
    sc.place(garage.shell, p.x, p.z, { yaw: p.yaw, y: gy });
    bake.add(garage.shell);
    sc.place(garage.door, p.x, p.z, { yaw: p.yaw, y: gy });
    garage.door.add(garage.paddle);
    const [tagX, , tagZ] = local(p, garage.paddle.position.x, garage.paddle.position.z, 0);
    faceTraffic({ x: tagX, z: tagZ }, 9.75, 42, 4); // keep the avenue palms off the rotating tag

    const paddleFace = (key, bg, fg, top, bottom, back = false) => {
      const paint = sign(key, 740, 520, (g, w, h) => {
        // Inset painted shoulders leave a strip of raw cardboard around the cut edge.
        g.beginPath();
        g.moveTo(w * 0.12, h * 0.02);
        for (const [x, y] of [[0.88, 0.02], [0.985, 0.21], [0.985, 0.79], [0.88, 0.98],
          [0.12, 0.98], [0.015, 0.79], [0.015, 0.21]]) g.lineTo(w * x, h * y);
        g.closePath(); g.fillStyle = bg; g.fill();
        g.fillStyle = fg;
        g.fillRect(w * 0.13, h * 0.52, w * 0.74, h * 0.014);
        fitText(g, top, w * 0.5, h * 0.33, w * 0.9, 157, FONT, fg, { lines: 1 });
        fitText(g, bottom, w * 0.5, h * 0.72, w * 0.9, 154, FONT, fg, { lines: 1 });
      });
      const face = atlas.mesh(paint, 7.4, 5.2);
      face.material = face.material.clone();
      face.material.alphaTest = 0.5;
      face.material.side = THREE.FrontSide;
      face.rotation.y = back ? Math.PI : 0;
      face.position.z = back ? -0.15 : 0.15;
      garage.paddle.add(face);
    };
    paddleFace('garage-bid', '#173550', '#fff2c8', 'GARAGE', 'SERIES A');
    paddleFace('garage-land', '#ffcf78', '#372028', 'LAND VALUE', 'ONLY', true);
    atlas.place(board('3-5-75', { bg: '#ffedbe', fg: '#371e18', size: 92, font: SANS, lines: 1, shadow: false }, 256, 88),
      local(p, 1.26, 3.19, gy + 1.23), p.yaw, 1.28, 0.44);
    let lift = 0, turn = 0, targetLift = 0, targetTurn = 0;
    lapFns.push(lap => { targetLift = lap >= 2 ? 2.7 : 0; targetTurn = lap >= 3 ? Math.PI : 0; });
    anim.push((dt, time) => {
      if (lift !== targetLift) {
        lift += Math.sign(targetLift - lift) * Math.min(Math.abs(targetLift - lift), dt * 2.2);
        garage.liftDoor(lift);
      }
      turn += Math.sign(targetTurn - turn) * Math.min(Math.abs(targetTurn - turn), dt * 4.2);
      garage.paddle.rotation.y = turn;
      garage.paddle.rotation.z = 0.04 * Math.sin(time * 3.3);
    });
    atlas.place(board('IT STARTED IN A GARAGE', { bg: '#ffffff', fg: '#1a1d29', kicker: 'NOW VALUED AT $3B', kfg: '#e23b3b', size: 110 }, 1024, 200), local(p, 0, 4.48, gy + 4.05), p.yaw, 12, 2.4);
    taken.push([p.x, p.z, 12]);
  }

  // ---- extras: the rocket's schedule, and the Ring's rooftop ----
  {
    // North of the launch pad, clear of the extra lane around the VC island.
    const p = { x: ROCKET.x, z: ROCKET.z - 26 }; p.y = track.terrainHeight(p.x, p.z); p.yaw = facing(p, track.px[0], track.pz[0]);
    legs(p, 18, 9);
    const r = sign('mars', 768, 300, (g, w, h) => {
      g.fillStyle = '#1a1d29'; g.fillRect(0, 0, w, h);
      fitText(g, 'NEXT STOP: MARS', w / 2, h * 0.3, w * 0.9, 120, FONT, '#ff6a3c', { lines: 1 });
      ['2018', '2020', '2022', '2024'].forEach((y, k) => { const x = w * (0.14 + k * 0.2); const s = fitText(g, y, x, h * 0.72, w * 0.17, 80, SANS, '#ffffff', { lines: 1 }); strike(g, x - w * 0.08, x + w * 0.08, h * 0.72, s); });
      fitText(g, '2026?', w * 0.91, h * 0.72, w * 0.16, 70, SANS, '#ffd23c', { lines: 1 });
    });
    atlas.place(r, local(p, 0, 0, p.y + 9.5), p.yaw, 18, 7);
  }

  // ---- the Ring's skybridge over the straight, its banner dead ahead out of the Quad ----
  // (on the Ring's roof the dongle joke stood side-on to the straight, behind the Quad's arch and the grandstands: #397)
  {
    const s = track.sAtCp(17.3), i = track.indexAtCp(17.3), yaw = track.yawAt(s), fx = Math.sin(yaw), fz = Math.cos(yaw);
    const hL = track.hwL[i] + 3.4, hR = track.hwR[i] + 3.4, span = hL + hR, P2 = new THREE.Vector3();
    const deckY = track.py[i] + 7.8, glass = new THREE.MeshStandardMaterial({ color: 0x8fb8d8, metalness: 0.4, roughness: 0.22 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.45 });
    track.pointAt(s, (hL - hR) / 2, P2);
    const box = (w, h, d, mat, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(P2.x, y, P2.z); m.rotation.y = yaw; group.add(m); bake.add(m); };
    box(span + 2.4, 0.5, 4.2, white, deckY + 0.25);          // floor slab
    box(span + 2.4, 0.4, 4.2, white, deckY + 3.6);           // roof slab
    box(span + 2.0, 2.9, 3.8, glass, deckY + 1.95);          // the glazed walkway
    for (const lat of [hL, -hR]) {
      track.pointAt(s, lat, P2); const g = track.terrainHeight(P2.x, P2.z) - 0.3;
      const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, deckY - g + 0.1, 16), white); pier.position.set(P2.x, (deckY + g) / 2, P2.z); group.add(pier); bake.add(pier);
      track.addCollider(P2.x, P2.z, 1.1);
    }
    track.pointAt(s, (hL - hR) / 2, P2);
    const bw = span - 2, bh = 4.3, b = board('DONGLE SOLD SEPARATELY', { bg: '#ffffff', fg: '#1a1d29', size: 150, font: SANS, lines: 2, border: '#1a1d29' }, 1024, Math.round(1024 * bh / bw));
    for (const d of [-1, 1]) atlas.place(b, [P2.x + fx * 2.16 * d, deckY + 1.9, P2.z + fz * 2.16 * d], d < 0 ? yaw + Math.PI : yaw, bw, bh);
  }
}
const xz = a => ({ x: a[0], z: a[2] });
const xzArgs = a => [a[0], a[2]];

/* ---------- The Farm: Palm Drive, the chapel, the Oval, the Quad, the Founder's Fountain ---------- */
function campus({ faceTraffic, clearView, THREE, track, group, sc, rng, atlas, bake, taken, local, board, legs, anim, view }) {
  const PV = new THREE.Vector3();
  /** Road-frame point at a control-point param: {x, y, z} at lat, the travel yaw, and the yaw facing oncoming karts. */
  const at = (cp, lat = 0) => { const s = track.sAtCp(cp); track.pointAt(s, lat, PV); const yaw = track.yawAt(s); return { x: PV.x, y: PV.y, z: PV.z, yaw, back: yaw + Math.PI, i: track.indexAtCp(cp) }; };
  const fwd = (p, d) => [p.x + Math.sin(p.yaw) * d, p.z + Math.cos(p.yaw) * d];
  const RED = '#9d1c20', CREAM = '#fff6e2';
  // the Oval's topiary faces the end of Palm Drive; its sight line is reserved before the lamps go in, so no lamp
  // banner stands between the karts and its name (#397)
  const OVAL = { x: -185, z: -45 }; OVAL.yaw = faceTraffic(OVAL, 10.1, 36);

  // ---- Palm Drive: gate pillars, lamp banners, bunting over the road (the palms are planted with the others) ----
  {
    const g = at(8.62);
    for (const s of [-1, 1]) {
      const hw = s > 0 ? track.hwL[g.i] : track.hwR[g.i], p = at(8.62, s * (hw + 3.6));
      const pil = S.gatePillar(); sc.place(pil, p.x, p.z, { yaw: g.back, y: track.terrainHeight(p.x, p.z) - 0.2 }); bake.add(pil, false);   // no shadow caster (#215 item 7)
      const pn = pil.userData.panel;
      atlas.place(board('PALM DRIVE', { bg: RED, fg: CREAM, kicker: 'THE FARM', kfg: '#ffc928', size: 120, lines: 2 }, 256, 448), [p.x + Math.sin(g.back) * pn.z, track.terrainHeight(p.x, p.z) - 0.2 + pn.y, p.z + Math.cos(g.back) * pn.z], g.back, pn.w, pn.h);
      track.addCollider(p.x, p.z, 1.8);
      taken.push([p.x, p.z, 6]);
    }
    const BANNERS = ['DROP OUT', 'FOUND', 'RAISE', 'PIVOT', 'EXIT', 'DONATE A WING'];
    const lamp = S.lampBanner(), bn = lamp.userData.banner;
    let k = 0;
    const tops = [[], []];
    for (const [side, list] of [[1, tops[0]], [-1, tops[1]]]) {
      for (const p of sc.along({ from: 8.75, to: 10.3, side, offset: 4.4, spacing: 18, phase: side > 0 ? 0 : 9 })) {
        // Leave a gap in the left-hand bunting where two banners masked the garage auction.
        // and wherever a lamp would stand in front of a billboard (#376: DROP OUT covered the standup's whiteboard)
        if ((side === 1 && track.cp[p.i] > 9.46 && track.cp[p.i] < 9.73) || !clearView(p.x, p.z)) {
          list.push(null); k++; continue;
        }
        const L = lamp.clone(); sc.place(L, p.x, p.z, { yaw: p.yaw - Math.PI / 2 }); bake.add(L, false);
        const f = [Math.sin(p.yaw), Math.cos(p.yaw)], c = [p.x + f[0] * bn.x, p.y + bn.y, p.z + f[1] * bn.x];
        const text = BANNERS[k++ % BANNERS.length], b = board(text, { bg: RED, fg: CREAM, size: 120, lines: 2, border: '#ffc928' }, 256, 576);
        atlas.place(b, c, p.along + Math.PI, bn.w, bn.h); atlas.place(b, [c[0] + Math.sin(p.along) * 0.04, c[1], c[2] + Math.cos(p.along) * 0.04], p.along, bn.w, bn.h);
        list.push([p.x, p.y + 7.3, p.z]);
      }
    }
    // bunting from each lamp to the one across the avenue, and on to the next one down
    const lines = [];
    for (let j = 0; j < Math.min(tops[0].length, tops[1].length); j++) { lines.push([tops[0][j], tops[1][j]]); if (tops[0][j + 1]) lines.push([tops[1][j], tops[0][j + 1]]); }
    for (const [a, b] of lines) if (a && b) bake.add(S.bunting(a, b, 16), false);
  }

  // ---- the Founders' Chapel, dead ahead all the way down Palm Drive ----
  {
    const cx = -208, cz = -108, K = 1.45, ch = S.chapel(), cy = track.terrainHeight(cx, cz) - 0.3;   // hero scale: ~49 m wide, 40 m to the finial
    sc.place(ch, cx, cz, { yaw: 0, y: cy, scale: K }); bake.add(ch);
    const mo = ch.userData.mosaic, tex = loadTexture('assets/tracks/silicon-valley/chapel-mosaic.webp');
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mosaic = new THREE.Mesh(new THREE.PlaneGeometry(mo.w * K, mo.h * K), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.32, roughness: 0.35, metalness: 0.25 }));
    mosaic.position.set(cx, cy + mo.y * K, cz + 0.12 * K); group.add(mosaic);
    atlas.place(board("FOUNDERS' CHAPEL", { bg: '#e2cfa3', fg: '#7a2d1e', size: 120, lines: 1, shadow: false }, 1024, 160), [cx, cy + 19.9 * K, cz + 0.3], 0, 9.5 * K, 1.5 * K);
    faceTraffic({ x: cx, z: cz + 2 }, 10.8, 65);
    taken.push([cx, cz - 20, 46]);
  }

  // ---- the Oval: a topiary "$" on the lawn inside the hairpin ----
  {
    // the topiary stands on a stone drum, so the name on its plinth sits above the hoardings round the
    // hairpin: at lawn level they covered it from Palm Drive (#397)
    const { x: ox, z: oz, yaw: fyaw } = OVAL, t = S.topiaryDollar(), oy0 = track.terrainHeight(ox, oz), LIFT = 2.4, oy = oy0 + LIFT;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.35, LIFT + 0.4, 28), S.farmMats().trim);
    drum.scale.set(1.78 * 1.3, 1, 1.78 * 0.65); drum.position.set(ox, oy0 + LIFT / 2 - 0.2, oz); drum.rotation.y = fyaw; group.add(drum); bake.add(drum);
    sc.place(t, ox, oz, { yaw: fyaw, y: oy, scale: 1.78 }); t.scale.x *= 1.3; bake.add(t);
    track.addCollider(ox, oz, 3.4);
    const beds = [];
    for (let k = 0; k < 26; k++) { const a = (k / 26) * Math.PI * 2, r = 5.5 + (k % 2) * 0.9, x = ox + Math.cos(a) * r, z = oz + Math.sin(a) * r * 0.8; beds.push({ x, z, y: track.terrainHeight(x, z), yaw: rng() * 6.28 }); }
    // The campus name belongs on the plinth. A freestanding sign here masked the
    // entire dollar from a kart halfway down Palm Drive.
    const yaw = t.rotation.y, lp = local({ x: ox, z: oz, yaw }, 0, 3.65, oy + 1.48);
    // the flower bed leaves a gap in front of the name, so no bush grows up over its bottom edge
    sc.instances(plant(P.bush(6, { color: 0x4fae3f, flower: 0xe8273a })), beds.filter(b => Math.hypot(b.x - lp[0], b.z - lp[2]) > 4.8), { scale: [0.65, 0.9], cast: false, sink: 0.2 });
    const label = board('THE OVAL', { bg: '#245036', fg: '#fff4cc', kicker: 'NO PITCHING ON THE LAWN', kfg: '#ffda68', size: 118 }, 768, 256);
    atlas.place(label, lp, yaw, 8.6, 2.5);
    taken.push([ox, oz, 18]);
  }

  // ---- the Quad: an arcade either side, and a great arch over each end ----
  {
    const bay = partsOf(S.arcadeBay()), mats = [];
    const s0 = track.sAtCp(QUAD[0]), s1 = track.sAtCp(QUAD[1]), P2 = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
    const students = [];
    for (let s = s0; s < s1; s += 4.05) {
      const i = Math.floor(s / track.ds) % track.N;
      // The chase camera swings wide as the kart turns into and out of the Quad.
      const endDistance = Math.min(s - s0, s1 - s);
      const setback = 4.8 + 6.2 * Math.max(0, 1 - endDistance / 21);
      for (const side of [1, -1]) {
        const hw = side > 0 ? track.hwL[i] : track.hwR[i];
        track.pointAt(s, side * (hw + setback), P2);
        const fyaw = Math.atan2(-side * track.lx[i], -side * track.lz[i]);
        const ground = track.terrainHeight(P2.x, P2.z) - 0.12;
        Q.setFromAxisAngle(Y, fyaw); M.compose(new THREE.Vector3(P2.x, ground, P2.z), Q, ONE); mats.push(M.clone());
        if (rng() < 0.45) { const d = 1.6 + rng() * 1.6; students.push({ x: P2.x - Math.sin(fyaw) * d, z: P2.z - Math.cos(fyaw) * d, y: ground + 0.2, yaw: fyaw + rng.range(-0.6, 0.6) }); }
      }
    }
    bake.copies(bay, mats);
    sc.instances(partsOf(P.spectator()), students, { scale: [1.9, 2.2], tints: [0x9d1c20, 0xffffff, 0x1f2a44, 0xffc928, 0x9d1c20], cast: false });
    const arches = [[14.95, 'THE QUAD', 'NOW ACCEPTING DROPOUTS'], [15.86, 'YOU ARE NOW LEAVING ACADEMIA', 'GOOD LUCK OUT THERE']];
    for (const [cp, text, kicker] of arches) {
      const c = at(cp), span = track.hwL[c.i] + track.hwR[c.i] + 5.5, arch = S.quadArch(span);
      // planted on the lower foot in the rendered terrain: the cambered road left one foot
      // of each arch hovering (#242)
      const gy = Math.min(...[-(span / 2 + 0.6), span / 2 + 0.6, -(span / 2 + 3.4), span / 2 + 3.4].map(u => { const [x, , z] = local(c, u, 0, 0); return track.terrainHeight(x, z); })) - 0.05;
      sc.place(arch, c.x, c.z, { yaw: c.yaw, y: gy }); bake.add(arch);
      // the name panel stands on a plaque proud of the arch's pilasters and cornice (1.9 m from its centre plane):
      // set into the wall, they ran across its lettering (#397)
      const d = 1.98, w = arch.userData.width - 3.2, h = w * 160 / 1024, sy = gy + 0.1 + arch.userData.signY, b = board(text, { bg: '#e2cfa3', fg: '#7a2d1e', kicker, kfg: '#9d1c20', size: 120, shadow: false }, 1024, 160);
      const plaque = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, h + 0.5, 2 * d - 0.08), S.farmMats().trim);
      plaque.position.set(c.x, sy, c.z); plaque.rotation.y = c.yaw; group.add(plaque); bake.add(plaque);
      for (const sgn of [-1, 1]) atlas.place(b, [c.x + Math.sin(c.yaw) * d * sgn, sy, c.z + Math.cos(c.yaw) * d * sgn], sgn < 0 ? c.back : c.yaw, w, h);
      for (const s of [-1, 1]) { const q = at(cp, s * (span / 2 + 4)); track.addCollider(q.x, q.z, 2.2); }
    }
    taken.push([-96, 0, 30], [-126, -8, 26]);
  }

  // ---- the Founder's Fountain: the island on the run to the line, the statue on top, water running ----
  {
    const L = FOUNTAIN.x1 - FOUNTAIN.x0 + ISLAND_R * 2, c = at(xToCp((FOUNTAIN.x0 + FOUNTAIN.x1) / 2), ISLAND_LAT);
    const isl = S.fountainIsland(L, ISLAND_R * 2), iy = c.y - 0.08;
    sc.place(isl, c.x, c.z, { yaw: c.yaw, y: iy }); bake.add(isl);
    const st = S.founder(); sc.place(st, c.x, c.z, { yaw: c.back + 0.35, y: iy + isl.userData.statueY, scale: 1.75 }); bake.add(st);
    const n = at(xToCp(FOUNTAIN.x0 + 4.2), ISLAND_LAT), mon = S.monument(4.2), my = n.y + 0.55;
    sc.place(mon, n.x, n.z, { yaw: n.back, y: my }); bake.add(mon);
    const pn = mon.userData.panel;
    atlas.place(board('OUR FOUNDER', { bg: '#2c3038', fg: '#ffc928', kicker: 'STATUE FUNDED BY: OUR FOUNDER', kfg: '#ffffff', size: 120, shadow: false }, 768, 300), [n.x + Math.sin(n.back) * pn.z, my + pn.y, n.z + Math.cos(n.back) * pn.z], n.back, pn.w, pn.h);
    // the jets: arcs of spray from the tiers, a few hundred droplets a second at most
    const jets = isl.userData.basins.map(([z, y, r]) => ({ x: c.x + Math.sin(c.yaw) * z, z: c.z + Math.cos(c.yaw) * z, y: iy + y, r }));
    anim.push(dt => {
      const fx = view.fx; if (!fx?.bits) return;
      for (const j of jets) for (let k = 0, n2 = fx.count(j.r > 1.2 ? 60 : 30, dt); k < n2; k++) {
        const a = rng() * 6.283, sp = 1.0 + rng() * 0.8;
        fx.bits.emit({ x: j.x, y: j.y + (j.r > 1.2 ? 0.2 : 0.4), z: j.z, vx: Math.cos(a) * sp, vy: 4.2 + rng() * 1.4, vz: Math.sin(a) * sp, color: [0.78, 0.93, 1], size: 0.32, life: 0.95, gravity: 9.8, drag: 0.2, alpha: 0.85, floor: j.y - 0.6 });
      }
    });
    taken.push([c.x, c.z, 26]);
  }
}

/* ---------- Sand Hill Road: the VC office island and the fork, the firms, the summit pod ---------- */
function sandHill({ faceTraffic, THREE, track, group, sc, rng, atlas, bake, taken, local, board, legs, anim, view }) {
  const PV = new THREE.Vector3();
  const at = (cp, lat = 0) => { const s = track.sAtCp(cp); track.pointAt(s, lat, PV); const yaw = track.yawAt(s); return { x: PV.x, y: PV.y, z: PV.z, yaw, back: yaw + Math.PI, i: track.indexAtCp(cp) }; };
  const FIRMS = [
    ['FOMO CAPITAL', 'TERM SHEETS THIS WAY', '#fff8e6', '#b8860b'],
    ['BIGGER FISH PARTNERS', "WE'LL BUY WHOEVER BUYS YOU", '#e9f6ff', '#12395c'],
    ['HOCKEY STICK VENTURES', 'UP AND TO THE RIGHT. EVENTUALLY.', '#effbea', '#1d6b2a'],
    ['BURN RATE CAPITAL', 'YOUR MONEY, ON FIRE', '#fff0e6', '#c2410c'],
  ];
  // Fetched once, when the game starts (EMBLEMS, below), so a race finds it loaded and paints the boards with it
  // straight away. Painting them again when it arrived sent all five sign sheets to the graphics card a second time
  // at the start of every race: five dropped frames in Safari.
  const emblems = EMBLEMS; let emblemsReady = emblems.complete && emblems.naturalWidth > 0;
  if (!emblems.complete && typeof Image !== 'undefined') {
    // The shared image outlives a race. A stalled request must not keep the old sign sheets alive.
    const repaint = () => { emblemsReady = true; atlas.paint(); };
    emblems.addEventListener('load', repaint, { once: true });
    view.own({ dispose: () => emblems.removeEventListener('load', repaint) });
  }
  const firmDraw = (k, big) => (g, w, h) => {
    const [name, line, bg, ink] = FIRMS[k];
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = ink; g.lineWidth = h * 0.05; g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth);
    const e = h * 0.78, ex = h * 0.11;
    if (emblemsReady) g.drawImage(emblems, (k % 2) * emblems.width / 2, Math.floor(k / 2) * emblems.height / 2, emblems.width / 2, emblems.height / 2, ex, (h - e) / 2, e, e);
    const x0 = ex * 2 + e, tw = w - x0 - ex;
    if (big) {
      S.fitText(g, name, x0 + tw / 2, h * 0.27, tw, h * 0.2, S.SANS, ink, { lines: 1 });
      S.fitText(g, line, x0 + tw / 2, h * 0.64, tw, h * 0.34, S.FONT, '#1a1d29', { lines: 2, maxH: h * 0.5 });
    } else S.fitText(g, name, x0 + tw / 2, h / 2, tw, h * 0.42, S.FONT, ink, { lines: 2, maxH: h * 0.8 });
  };
  const firmBoard = k => atlas.add(1024, 340, firmDraw(k, true)), firmPlate = k => atlas.add(768, 256, firmDraw(k, false));

  // ---- the VC office island: the fork's centrepiece — a glass office slab on a landscaped plinth ----
  {
    const zm = (VC.z0 + VC.z1) / 2, L = VC.z1 - VC.z0 + ISLAND_R * 2, c = at(zToCp(zm), VC_LAT);
    const md = S.medianIsland(L, ISLAND_R * 2); sc.place(md, c.x, c.z, { yaw: c.yaw, y: c.y - 0.08 });
    // pitch the island to the road's fall (#242): the road drops ~1.1 m along Sand Hill, and the
    // rigid island hovered half a metre over the tarmac at its downhill end
    const yA = at(zToCp(VC.z0), VC_LAT).y, yB = at(zToCp(VC.z1), VC_LAT).y;
    md.rotateX(Math.atan2(yA - yB, L)); bake.add(md);
    const surfBase = dz => (c.y - 0.08) + (yB - yA) * dz / L;   // the pitched island's base plane, at dz along it
    // the office slab: glass, pitched with the island, seated on the plinth's lawn (its top is surfBase + 0.56)
    const slab = new THREE.Mesh(new THREE.BoxGeometry(4.2, 8, 19), new THREE.MeshStandardMaterial({ color: 0x8fb8d8, metalness: 0.4, roughness: 0.22 }));
    slab.position.set(c.x, surfBase(0) + 0.56 + 4, c.z); slab.rotation.y = c.yaw; slab.rotateX(Math.atan2(yA - yB, L)); group.add(slab); bake.add(slab, false);
    const signY = surfBase(0) + 0.56 + 6.9, signT = board('SAND HILL CAPITAL', { bg: '#12395c', fg: '#ffffff', kicker: 'TERM SHEET TOWERS', kfg: '#ffd23c', size: 110 }, 1024, 300);
    for (const s of [-1, 1]) { const q = local({ ...c, yaw: c.yaw }, s * 2.16, 0, signY); atlas.place(signT, q, c.yaw + s * Math.PI / 2, 11.5, 3.4); }
    const trees = [-13, 13].map(dz => ({ x: c.x + Math.sin(c.yaw) * dz, z: c.z + Math.cos(c.yaw) * dz, y: surfBase(dz) + 0.48, yaw: rng() * 6.28 }));
    sc.instances(plant(P.roundTree(21, { h: 6.5, leafA: 0x3f9e3a, leafB: 0x5dbb45 })), trees, { scale: [0.9, 1.1] });
    for (const [k, z] of [[0, VC.z0 + 2], [1, VC.z1 - 2]]) {
      const n = at(zToCp(z), VC_LAT), mon = S.monument(4.2), my = n.y + 0.45; sc.place(mon, n.x, n.z, { yaw: n.back, y: my }); bake.add(mon, false);
      const pn = mon.userData.panel; atlas.place(firmPlate(k), [n.x + Math.sin(n.back) * pn.z, my + pn.y, n.z + Math.cos(n.back) * pn.z], n.back, pn.w, pn.h);
    }
    taken.push([c.x, c.z, 28]);
  }

  // ---- the street sign at the dip, and the firms' boards up the climb ----
  {
    const p = at(1.78, -(track.hwR[track.indexAtCp(1.78)] + 7)), sp = { x: p.x, z: p.z, y: track.terrainHeight(p.x, p.z), yaw: p.back };
    legs(sp, 14, 7.5, 0x2b2f36);
    // lettered on both sides, its posts in between: the title's cameras and the rear view look at the back of it
    atlas.place2(board('SAND HILL RD', { bg: '#0f6b3a', fg: '#ffffff', kicker: 'VENTURE CAPITAL · NEXT 2 MI', kfg: '#ffffff', border: '#ffffff', size: 124 }, 768, 260), local(sp, 0, -0.4, sp.y + 8.4), sp.yaw, 15, 5.1, 0.4);
    taken.push([sp.x, sp.z, 10]);
    // a size up from the roadside boards: a firm's name and its line share the panel, and at 15 x 5 the line's
    // lettering came into reading size too late for a full read on the climb (#397)
    const FW = 17.4, FH = 5.8, frame = P.billboard(null, { w: FW, h: FH, legs: 6 });
    // alternating sides up the climb, so no board stands in front of another: from the racing line each one reads
    // whole for 25-45 m (#376: in a row on the inside of the bend, the fish board hid the two behind it)
    [[2.45, 1, 12, 0], [2.6, -1, 12, 1], [3.45, 1, 11, 2], [3.73, -1, 11, 3, 60]].forEach(([cp, side, off, k, lead]) => {
      const q = sc.beside(cp, side, off), f = frame.clone();
      const yaw = lead ? faceTraffic(q, cp, lead, 15) : faceTraffic(q, cp);
      // planted on the lower leg in the rendered terrain, like the big boards (#242)
      const gy = Math.min(...[-0.32 * FW, 0.32 * FW].map(u => { const [x, , z] = local({ ...q, yaw }, u, -0.3, 0); return track.terrainHeight(x, z); })) - 0.05;
      sc.place(f, q.x, q.z, { yaw, y: gy }); bake.add(f);
      const b = firmBoard(k);
      atlas.place(b, [q.x + Math.sin(yaw) * 0.03, gy + 6 + FH / 2, q.z + Math.cos(yaw) * 0.03], yaw, FW, FH);
      atlas.place(b, [q.x - Math.sin(yaw) * 0.46, gy + 6 + FH / 2, q.z - Math.cos(yaw) * 0.46], yaw + Math.PI, FW, FH);
      taken.push([q.x, q.z, 9]);
    });
  }

  // ---- the firms' offices: low glass slabs on the lawns east of the climb, sprinklers going ----
  {
    const sprays = [];
    [[1.25, 40, 3, 0x2ee6a6], [1.85, 44, 1, 0x38b6ff], [2.4, 36, 2, 0xffd23c]].forEach(([cp, off, k, accent], j) => {
      const p = sc.beside(cp, 1, off), hq = P.campusBlock(30 + j, { w: 30, d: 14, floors: 2, accent });
      // planted on the lowest corner of the footprint in the rendered terrain: on the bowl
      // slope the centre-seated slabs hovered a front corner (#242)
      p.y = Math.min(...[[-15.65, 7.65], [15.65, 7.65], [-15.65, -7.65], [15.65, -7.65]].map(([u, v]) => { const [x, , z] = local(p, u, v, 0); return track.terrainHeight(x, z); })) - 0.25 + 0.4;
      sc.place(hq, p.x, p.z, { yaw: p.yaw, y: p.y - 0.4 }); bake.add(hq);
      const m = sc.beside(cp, 1, off - 13), mon = S.monument(6.4);
      // slid along the drive until it stands clear of the rocket's mesa (15 m across at its foot): Burn Rate's stood inside it
      for (let n = 0; n < 30 && Math.hypot(m.x - ROCKET.x, m.z - ROCKET.z) < 19.5; n++) { const s = Math.sign(Math.cos(m.yaw) * (m.x - ROCKET.x) - Math.sin(m.yaw) * (m.z - ROCKET.z)) || 1; m.x += Math.cos(m.yaw) * s; m.z -= Math.sin(m.yaw) * s; }
      // seated on the highest corner so the bowl slope never covers the name, on a granite footing down to the lowest
      const hs = [[-3.4, 0.6], [3.4, 0.6], [-3.4, -0.6], [3.4, -0.6]].map(([u, v]) => { const [x, , z] = local(m, u, v, 0); return track.terrainHeight(x, z); }), my = Math.max(...hs) - 0.1, lo = Math.min(...hs) - 0.3;
      sc.place(mon, m.x, m.z, { yaw: m.yaw, y: my }); bake.add(mon, false);
      if (my - lo > 0.3) { const foot = new THREE.Mesh(new THREE.BoxGeometry(6.8, my - lo + 0.05, 1.3), new THREE.MeshStandardMaterial({ color: 0x3a3f48, roughness: 0.6 })); foot.position.set(m.x, (my + lo + 0.05) / 2, m.z); foot.rotation.y = m.yaw; group.add(foot); bake.add(foot); }
      const pn = mon.userData.panel; atlas.place(firmPlate(k), [m.x + Math.sin(m.yaw) * pn.z, my + pn.y, m.z + Math.cos(m.yaw) * pn.z], m.yaw, pn.w, pn.h);
      for (const u of [-9, 9]) { const [x, , z] = local(m, u, -2, 0); sprays.push({ x, z, y: track.terrainHeight(x, z) + 0.3, ph: rng() * 6 }); }
      taken.push([p.x, p.z, 24], [m.x, m.z, 6]);
    });
    anim.push((dt, time) => {
      const fx = view.fx; if (!fx?.bits) return;
      for (const s of sprays) { const a = s.ph + Math.sin(time * 0.9 + s.ph) * 1.3; for (let k = 0, n = fx.count(22, dt); k < n; k++) fx.bits.emit({ x: s.x, y: s.y, z: s.z, vx: Math.cos(a) * 5 + rng.range(-0.4, 0.4), vy: 4 + rng() * 0.8, vz: Math.sin(a) * 5 + rng.range(-0.4, 0.4), color: [0.8, 0.94, 1], size: 0.28, life: 1.0, gravity: 9.8, drag: 0.3, alpha: 0.8, floor: s.y - 0.3 }); }
    });
  }

  // ---- Partner Summit: the glass meeting pod on the crest, partners inside, the view out the back ----
  {
    const p = sc.beside(3.05, 1, 15), pod = S.confPod(); sc.place(pod, p.x, p.z, { yaw: p.yaw, y: p.y }); bake.add(pod, false);
    // a plinth under the pod: it straddles the crest, and its back feet hovered ~1.9 m (#242)
    const pMin = Math.min(...[[-5, 2.6], [5, 2.6], [-5, -2.6], [5, -2.6]].map(([u, v]) => { const [x, , z] = local(p, u, v, 0); return track.terrainHeight(x, z); }));
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(11.6, p.y - pMin + 0.47, 6.6), new THREE.MeshStandardMaterial({ color: 0xb9bcc4, roughness: 0.85 }));
    plinth.position.set(p.x, (p.y - 0.03 + pMin - 0.5) / 2, p.z); plinth.rotation.y = p.yaw; group.add(plinth); bake.add(plinth);
    const seats = [];
    for (const [u, v, f] of [[-2.6, 1.3, Math.PI], [0, 1.3, Math.PI], [2.6, 1.3, Math.PI], [-2.6, -1.3, 0], [2.6, -1.3, 0]]) { const [x, , z] = local(p, u, v, 0); seats.push({ x, z, y: p.y + 1.45, yaw: p.yaw + f }); }
    sc.instances(partsOf(P.spectator()), seats, { scale: 1.7, tints: [0x1f2a44, 0x3a414c, 0xf4f4f0, 0x1f2a44], cast: false });
    const wb = pod.userData.board;
    atlas.place(board('PIVOT TO KARTS?', { bg: '#ffffff', fg: '#1f6bff', size: 110, font: S.SANS }, 512, 240), local(p, 0, wb.z - 0.16, p.y + wb.y), p.yaw + Math.PI, wb.w, wb.h);
    const sp = { ...p, ...xz(local(p, 0, -5.5, 0)) }; sp.y = track.terrainHeight(sp.x, sp.z);
    legs(sp, 16, 10.5, 0xdfe3ea);
    atlas.place(board('PARTNER MEETING', { bg: '#1a1d29', fg: '#ffffff', kicker: 'DO NOT DISTURB (THE VIEW)', kfg: '#2ee6a6', size: 120 }, 768, 300), local(sp, 0, 0, sp.y + 11.4), sp.yaw, 16, 6.2);
    taken.push([p.x, p.z, 14]);
  }
}
