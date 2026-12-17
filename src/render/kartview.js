/* The visual side of one kart: interpolates the sim state, animates the rig
   (lean, squash, bobblehead, wheels, spin-outs), and emits its particles. */
import * as THREE from 'three';
import { batchKart } from './kartbatch.js';
import { buildKart, KART } from '../models/kart.js';
import { buildItemModel, TRAIL_MODEL } from '../models/items.js';
import { whiteTex } from './textures.js';
import { canGo } from './canvasmem.js';
import { drawSymbol, symbolWidth } from '../ui/symbols.js';
import { whoIs } from '../game/who.js';
import { clamp, lerp, damp, wrapAngle, easeOutCubic, smoothstep } from '../core/util.js';
import { rgbOf } from './particles.js';

const TIER_RGB = [[0.75, 0.8, 0.9], [0.25, 0.65, 1.0], [1.0, 0.55, 0.1], [0.95, 0.3, 1.0]];
const TIER_HEX = [0xffffff, 0x40a8ff, 0xff8a1a, 0xf04dff];
const ghostMat = new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.32, depthWrite: false });
const _v = new THREE.Vector3(), _c = new THREE.Color();
const BLOB_GEO = new THREE.CircleGeometry(1, 20);
/* Star halo: a rainbow ring that spins on the ground under a starred kart. Vertex colours carry the
   rainbow so the spin reads; additive so it glows over any surface, road or grass. */
const HALO_GEO = (() => {
  const g = new THREE.RingGeometry(1.15, 1.8, 48), p = g.attributes.position, c = new Float32Array(p.count * 3), col = new THREE.Color();
  for (let i = 0; i < p.count; i++) { col.setHSL(((Math.atan2(p.getY(i), p.getX(i)) / (Math.PI * 2)) + 1) % 1, 1, 0.6); c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
})();
/* Boost flame: a cone with its mouth at the origin and its tip along +y, so scaling y stretches it away from the exhaust. */
const FLAME_GEO = (() => {
  const g = new THREE.ConeGeometry(0.15, 0.8, 12, 4, true).translate(0, 0.4, 0), p = g.attributes.position, c = new Float32Array(p.count * 3);
  // additive, so fading the colour to black toward the tip fades the flame out. The base is clamped at zero:
  // a negative one makes NaN, and a single NaN pixel turns the whole frame black in the bloom pass.
  for (let i = 0; i < p.count; i++) { const f = Math.pow(Math.max(0, 1 - p.getY(i) / 0.8), 1.4); c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = f; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
})();
/* Drift flare: a hot core with a four-point glint, sitting on each rear wheel while a drift charges. It carries the
   tier colour at a glance from any distance, where the sparks alone read as soft dots. Made once, shared. */
let FLARE_TEX = null;
const flareTex = () => FLARE_TEX || (FLARE_TEX = whiteTex(64, 64, (g, w) => {
  const c = w / 2, gr = g.createRadialGradient(c, c, 0, c, c, c);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
  for (const [sx, sy] of [[1, 0.09], [0.09, 1]]) { const s = g.createRadialGradient(c, c, 0, c, c, c); s.addColorStop(0, 'rgba(255,255,255,0.95)'); s.addColorStop(1, 'rgba(255,255,255,0)'); g.save(); g.translate(c, c); g.scale(sx, sy); g.translate(-c, -c); g.fillStyle = s; g.beginPath(); g.arc(c, c, c, 0, 7); g.fill(); g.restore(); }
}));
const MT_HEX = [0x66c2ff, 0xffa040, 0xff5cf0], MT_RGB = [[0.3, 0.65, 1], [1, 0.6, 0.15], [1, 0.36, 0.95]];
const BLOB_MAT = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
export const TAG_LAYER = 4;
const TAG_Y = 2.42;   // the tag's foot, over the driver's head

/* Name tags. Every tag in the running race is in TAGS; just before a camera draws them, the tags are sorted by driver and
   distance and a tag that would land on one already shown, or on that camera's own kart, fades out. Each camera keeps its own
   fade per tag, so split-screen views declutter independently, and a fade (not a pop) keeps a bunched pack calm. */
const TAGS = new Set(), _tp = new THREE.Vector3(), _ts = new THREE.Vector3(), _plans = new WeakMap();
const TAG_FADE = 8, _edge = {};   // per second
function tagRect(cam, x, y, z, hw, hh, out, ax = 0.5, ay = 0.5) {
  _tp.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
  if (_tp.z > -0.5) return null;   // behind the camera, or in the lens
  const P = cam.projectionMatrix.elements, d = -_tp.z, cx = (P[0] * _tp.x + P[8] * _tp.z) / d, cy = (P[5] * _tp.y + P[9] * _tp.z) / d;
  const w = hw * P[0] / d, h = hh * P[5] / d;
  out.l = cx - 2 * w * ax; out.r = out.l + 2 * w; out.b = cy - 2 * h * ay; out.t = out.b + 2 * h; out.x = cx; out.d = d; return out;
}
const hits = (a, b, m) => a.l - m * (a.r - a.l) < b.r && b.l < a.r + m * (a.r - a.l) && a.b - m * (a.t - a.b) < b.t && b.b < a.t + m * (a.t - a.b);
function tagPlan(cam, scene, frame) {
  let plan = _plans.get(cam);
  if (plan && plan.frame === frame) return plan;
  if (!plan) _plans.set(cam, plan = { frame, want: new Map() });
  plan.frame = frame; plan.want.clear();
  let own = null; const list = [];
  for (const kv of TAGS) {
    let top = kv.rig.root; while (top.parent) top = top.parent;
    if (top !== scene) { if (!top.isScene) TAGS.delete(kv); continue; }   // a finished race's karts
    const tag = kv.tag;
    if (!cam.layers.test(tag.layers)) { if (kv.kart.isPlayer) own = kv; continue; }
    if (!tag.visible || !kv.rig.root.visible || tag.userData.base <= 0.02) continue;
    _ts.setFromMatrixPosition(tag.matrixWorld);
    const r = tagRect(cam, _ts.x, _ts.y, _ts.z, tag.scale.x * 0.5, tag.scale.y * 0.5, { kv }, tag.center.x, tag.center.y);
    if (r) list.push(r);
  }
  // the camera's own kart, driver and all: no tag is drawn over it
  const mine = own && tagRect(cam, own.pos.x, own.pos.y + 1.1, own.pos.z, 1.3 * own.scale, 1.25 * own.scale, {});
  list.sort((a, b) => b.kv.who.person - a.kv.who.person || a.d - b.d);   // a person's name before a computer driver's, then the nearer one
  const shown = [];
  for (const r of list) {
    const was = (r.kv.tag.userData.fade.get(cam) ?? 1) > 0.5, m = was ? 0.02 : 0.08;   // a little hysteresis, so two tags at the edge do not flicker
    const ok = !(mine && hits(r, mine, 0)) && !shown.some(s => hits(r, s, m));
    if (ok) shown.push(r);
    plan.want.set(r.kv, ok ? 1 : 0);
  }
  return plan;
}
function declutter(renderer, scene, cam) {
  const kv = this.userData.view; if (!kv) return;
  const plan = tagPlan(cam, scene, renderer.info.render.frame), fade = this.userData.fade, now = performance.now();
  const last = this.userData.last.get(cam) ?? now, dt = Math.min(0.1, (now - last) / 1000); this.userData.last.set(cam, now);
  const v = fade.get(cam) ?? 1, want = plan.want.get(kv) ?? 0;
  const next = want > v ? Math.min(want, v + dt * TAG_FADE) : Math.max(want, v - dt * TAG_FADE);
  fade.set(cam, next);
  this.material.opacity = this.userData.base * next;
}

let RULER = null;   // measures a name before its tag is drawn
const INK = '#12142b', FACE = '"Luckiest Guy", "Arial Black", sans-serif', TAG_PX = 110;   // canvas pixels to the meter
const LOOK = globalThis.BKTAG || 'C';
/** Draws the tag for who is at the wheel (src/game/who.js). Returns the canvas. */
export function tagArt({ person, symbol, first, second, color, away }, c = document.createElement('canvas')) {
  const ruler = (RULER ||= document.createElement('canvas').getContext('2d'));
  const width = (text, px) => { ruler.font = `${px}px ${FACE}`; return ruler.measureText(text).width; };
  const fit = (text, px, max) => Math.min(px, px * max / width(text, px));
  const g = c.getContext('2d');
  if (LOOK === 'A') {   // one line, a round badge before it
    const n = fit(first, 36, 330), s = second && fit(second, 22, 230), nw = width(first, n), sw = second ? width(second, s) + 12 : 0, bd = symbol ? 50 : 0;
    c.width = Math.ceil(nw + sw + bd + 40 + 6); c.height = 60;
    g.fillStyle = 'rgba(14,16,34,0.8)'; g.beginPath(); g.roundRect(3, 5, c.width - 6, 50, 25); g.fill();
    if (symbol) { g.fillStyle = INK; g.beginPath(); g.arc(30, 30, 28, 0, 7); g.fill(); g.fillStyle = person ? color : '#c7cfe6'; g.beginPath(); g.arc(30, 30, 24, 0, 7); g.fill(); const h = 28, w = symbolWidth(symbol, h); const k = Math.min(1, 36 / w); drawSymbol(g, symbol, 30 - w * k / 2, 30 - h * k / 2, h * k, INK); }
    else { g.fillStyle = color; g.beginPath(); g.roundRect(3, 5, 12, 50, [25, 0, 0, 25]); g.fill(); }
    g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = `${n}px ${FACE}`; const x = 3 + (bd ? bd + 12 : 24); g.fillText(first, x, 33);
    if (second) { g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = `${s}px ${FACE}`; g.fillText(second, x + nw + 12, 35); }
  } else if (LOOK === 'B') {   // a dark plate with two lines, the symbol beside both
    const n = fit(first, 34, 330), s = second && fit(second, 20, 330), w = Math.max(width(first, n), second ? width(second, s) : 0), h = second ? 72 : 50, sh = second ? 34 : 26, bw = symbol ? symbolWidth(symbol, sh) + 12 : 0;
    c.width = Math.ceil(w + bw + 44); c.height = h + 4;
    g.fillStyle = 'rgba(14,16,34,0.8)'; g.beginPath(); g.roundRect(2, 2, c.width - 4, h, 16); g.fill();
    g.fillStyle = color; g.beginPath(); g.roundRect(2, 2, 11, h, [16, 0, 0, 16]); g.fill();
    if (symbol) drawSymbol(g, symbol, 22, 2 + (h - sh) / 2, sh, person ? color : '#c7cfe6');
    g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = `${n}px ${FACE}`; g.fillText(first, 24 + bw, second ? 27 : 30);
    if (second) { g.fillStyle = 'rgba(255,255,255,0.78)'; g.font = `${s}px ${FACE}`; g.fillText(second, 24 + bw, 56); }
  } else if (person) {   // a plate in the player's color, as their seat on the Join screen has
    const n = fit(first, 38, 340), s = second && fit(second, 24, 340), w = Math.max(width(first, n), second ? width(second, s) : 0), h = second ? 78 : 54, sh = second ? 38 : 30, bw = symbol ? symbolWidth(symbol, sh) + 11 : 0;
    c.width = Math.ceil(w + bw + 38); c.height = h + 4;
    g.fillStyle = INK; g.beginPath(); g.roundRect(0, 0, c.width, h + 4, 19); g.fill();
    g.fillStyle = color; g.beginPath(); g.roundRect(5, 5, c.width - 10, h - 6, 14); g.fill();
    if (away) { g.fillStyle = '#b4bbd2'; g.beginPath(); g.roundRect(11, 11, c.width - 22, h - 18, 9); g.fill(); }   // nobody at the wheel: only the edge keeps their color
    if (symbol) drawSymbol(g, symbol, 18, 2 + (h - sh) / 2, sh, INK);
    g.textBaseline = 'middle'; g.lineJoin = 'round'; g.font = `${n}px ${FACE}`; const y = second ? 28 : 32;
    g.strokeStyle = INK; g.lineWidth = Math.max(4, n * 0.2); g.strokeText(first, 19 + bw, y); g.fillStyle = '#fff'; g.fillText(first, 19 + bw, y);
    if (second) { g.fillStyle = INK; g.font = `${s}px ${FACE}`; g.fillText(second, 19 + bw, 61); }
  } else {   // a computer driver: the name alone, in the game's outlined lettering
    const n = fit(first, 34, 330), sh = 26, bw = symbol ? symbolWidth(symbol, sh) + 9 : 0;
    c.width = Math.ceil(width(first, n) + bw + 16); c.height = 50;
    if (symbol) drawSymbol(g, symbol, 8, 11, sh, '#fff', INK, 4);
    g.textBaseline = 'middle'; g.lineJoin = 'round'; g.font = `${n}px ${FACE}`; g.strokeStyle = INK; g.lineWidth = 8; g.strokeText(first, 8 + bw, 28); g.fillStyle = '#fff'; g.fillText(first, 8 + bw, 28);
  }
  return c;
}
function nameTag() {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, sizeAttenuation: true }));
  s.center.set(0.5, 0); s.renderOrder = 30;   // it grows up and away from the kart, never down over it
  s.userData = { base: 0, fade: new WeakMap(), last: new WeakMap() };
  s.onBeforeRender = declutter;
  return s;
}

export class KartView {
  constructor(kart, scene, fx, { shadow = true, batch = false, items = null, who = whoIs } = {}) {
    this.kart = kart; this.fx = fx; this.items = items;   // items: where held-item models come from and go back to (the race view's spares)
    const rig = this.rig = buildKart(kart.racer, { shadow });
    scene.add(rig.root);
    this.prev = { x: kart.x, y: kart.y, z: kart.z, yaw: kart.yaw, pitch: 0, roll: 0 };
    this.pos = new THREE.Vector3(kart.x, kart.y, kart.z); this.yaw = kart.yaw;
    this.driftVis = 0; this.leanVis = 0; this.wheelAngle = 0; this.steerVis = 0;
    this.bob = { x: 0, vx: 0, z: 0, vz: 0, y: 0, vy: 0 };       // head spring (pitch, roll, yaw)
    this.susp = { y: 0, v: 0 }; this.squash = 0; this.stretch = 0; this.scale = 1; this.flat = 1;
    this.lastFwd = 0; this.t = Math.random() * 10; this.trailMesh = null; this.trailType = null; this.orbit = [];
    this.ghost = false; this.origMats = null;
    // per-kart paint so the hype-cycle star can flash it
    this.paint = rig.mainMat.clone(); this.baseColor = this.paint.color.clone();
    rig.bodyMesh.traverse(o => { if (o.isMesh && o.material === rig.mainMat) o.material = this.paint; });
    if (batch) batchKart(rig, this.paint, shadow);
    // name tag
    this.tag = nameTag(); this.setWho(who(kart));
    this.tag.position.set(0, TAG_Y, 0); this.tag.layers.set(kart.isPlayer ? TAG_LAYER + 1 + kart.playerIndex : TAG_LAYER);
    rig.root.add(this.tag); this.tag.userData.view = this; TAGS.add(this);
    // RaceView disposes the subtree, not KartView. Drop the tag now, before the next race needs the memory.
    this.tag.userData.dispose = () => { TAGS.delete(this); this.tag.material.dispose(); };
    // soft contact shadow, used when real shadows are off (low quality, or three or more split-screen views)
    this.blob = new THREE.Mesh(BLOB_GEO, BLOB_MAT); this.blob.rotation.x = -Math.PI / 2; this.blob.renderOrder = 3; this.blob.visible = false; scene.add(this.blob);
    // spinning rainbow halo on the ground while the hype-cycle star is active — readable from any camera, at any size
    this.halo = new THREE.Mesh(HALO_GEO, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
    this.halo.rotation.x = -Math.PI / 2; this.halo.renderOrder = 4; this.halo.visible = false; scene.add(this.halo);
    // drift flares on the rear wheels
    this.flareMat = new THREE.SpriteMaterial({ map: flareTex(), color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.coreMat = new THREE.SpriteMaterial({ map: flareTex(), color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    // each rear wheel: a tier-coloured glow and a small white-hot core, just behind the tyre where the sparks come from
    this.flares = rig.rearWheelsFx.flatMap(a => [this.flareMat, this.coreMat].map((m, i) => { const sp = new THREE.Sprite(m); sp.position.set(0, 0.14, -0.4); sp.visible = false; sp.renderOrder = 21 + i; sp.userData.core = i === 1; a.add(sp); return sp; }));
    this.flareKick = 0; this.flameKick = 0; this.mtTier = 1;
    // boost glow at the exhausts
    this.flames = rig.exhausts.map(a => {
      // one pass for both faces: additive light adds up the same in any order, and three.js's two-pass drawing of a
      // see-through double-sided mesh works out its shader twice every draw
      const m = new THREE.Mesh(FLAME_GEO, new THREE.MeshBasicMaterial({ color: 0xffa040, vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
      m.rotation.x = -Math.PI / 2 + 0.1; m.visible = false; a.add(m); return m;   // straight back from the exhaust, tipped up a touch
    });
    // Elon's flamethrower pilot flame (#208): only his driver rig carries one. The view flares
    // it from the nozzle while he boosts; its materials are his own instances, brightened in step.
    this.flameRig = rig.driver?.userData?.flame ?? null;
    this.flameMats = this.flameRig?.userData?.mats ?? null;
    this.flameAmt = 0;
  }

  /** Who is at the wheel (src/game/who.js): the tag is drawn again only when that changes. */
  setWho(who) {
    const key = [who.symbol, who.first, who.second, who.color, who.person, who.away].join('\n'); this.who = who;
    if (key === this._whoKey) return;
    this._whoKey = key;
    const mat = this.tag.material, c = tagArt(who), tex = new THREE.CanvasTexture(c), had = mat.map;
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.minFilter = THREE.LinearMipmapLinearFilter;
    // The staged upload can release the canvas. Repaint after context loss from the same short list of fields.
    mat.map = canGo(tex, g => tagArt(who, g.canvas));
    if (!had) mat.needsUpdate = true;
    had?.dispose();
    this.tagW = c.width / TAG_PX; this.tagH = c.height / TAG_PX; this.tag.scale.set(this.tagW, this.tagH, 1);
  }

  /** Call right before each sim step. */
  snapshot() { const k = this.kart, p = this.prev; p.x = k.x; p.y = k.y; p.z = k.z; p.yaw = k.yaw; p.pitch = k.pitch; p.roll = k.roll; }

  /** React to a sim event with a one-shot animation impulse. */
  onEvent(e) {
    const b = this.bob;
    switch (e.type) {
      case 'hit': b.vx += 9; b.vz += (Math.random() - 0.5) * 16; break;
      case 'land': b.vx += clamp(e.data * 0.5, 1, 7); this.susp.v -= clamp(e.data * 0.35, 1, 6); break;
      case 'boost': b.vx -= 7; this.stretch = 1; this.flameKick = 1; break;
      case 'miniTurbo': this.mtTier = e.data; break;
      case 'driftTier': this.flareKick = 1; break;
      case 'bump': b.vz += (Math.random() < 0.5 ? -1 : 1) * clamp(e.data.v, 2, 8); break;
      case 'wall': b.vz += e.data.side * 8; this.susp.v += 2; break;
      case 'hop': this.susp.v += 2.5; break;
      case 'itemReady': b.vx -= 3; break;
    }
  }

  update(dt, alpha, time) {
    const k = this.kart, rig = this.rig, p = this.prev, fx = this.fx;
    this.t += dt;
    // interpolated transform
    const x = lerp(p.x, k.x, alpha), y = lerp(p.y, k.y, alpha), z = lerp(p.z, k.z, alpha);
    const yaw = p.yaw + wrapAngle(k.yaw - p.yaw) * alpha;
    this.pos.set(x, y, z); this.yaw = yaw;
    rig.root.position.set(x, y, z);

    // drift attitude: nose swings further into the corner, body leans
    const dv = k.drifting ? -k.driftDir * 0.26 : 0;
    this.driftVis = damp(this.driftVis, dv, 9, dt);
    const leanTarget = k.drifting ? k.driftDir * 0.1 : clamp(-k.steer * 0.05 * clamp(k.speed / 20, 0, 1), -0.07, 0.07) * -1;
    this.leanVis = damp(this.leanVis, leanTarget, 8, dt);

    // spin-outs and tumbles
    let extraYaw = 0, flip = 0, hitLift = 0;
    if (k.hitT > 0 && k.hitDur > 0) {
      const t = 1 - k.hitT / k.hitDur;
      if (k.hitKind === 'spin') extraYaw = easeOutCubic(t) * Math.PI * 4;
      else if (k.hitKind === 'tumble') { flip = easeOutCubic(t) * Math.PI * 4; extraYaw = t * Math.PI * 2; hitLift = Math.sin(t * Math.PI) * 0.5; }
      else if (k.hitKind === 'burnout') extraYaw = Math.sin(this.t * 40) * 0.05;
      else if (k.hitKind === 'zap') extraYaw = Math.sin(this.t * 60) * 0.12;
    }
    const trickRot = k.trick ? Math.min(1, k.trickSpin / 0.55) : 0;
    rig.root.rotation.set(0, yaw + this.driftVis + extraYaw + (k.trick && k.trickDir !== 0 ? -k.trickDir * easeOutCubic(trickRot) * Math.PI * 2 : 0), 0);
    const pitch = lerp(p.pitch, k.pitch, alpha), roll = lerp(p.roll, k.roll, alpha);
    rig.tilt.rotation.set(-pitch + flip + (k.trick && k.trickDir === 0 ? -easeOutCubic(trickRot) * Math.PI * 2 : 0), 0, roll + this.leanVis);
    rig.tilt.position.y = hitLift + (k.rescueT > 0 ? Math.sin(this.t * 3) * 0.08 : 0);

    // squash and stretch
    this.squash = damp(this.squash, k.landed > 0 ? k.landed : 0, 14, dt);
    this.stretch = damp(this.stretch, 0, 5, dt);
    const targetScale = k.shrinkT > 0 ? 0.55 : 1;
    this.scale = damp(this.scale, targetScale, 9, dt);
    this.flat = damp(this.flat, k.squashT > 0 ? 0.32 : 1, 12, dt);
    const sq = this.squash * 0.22, st = this.stretch * 0.1;
    const starPulse = k.starT > 0 ? 1 + Math.sin(this.t * 17) * 0.03 : 1;   // a starred kart visibly throbs with the music's beat
    rig.tilt.scale.set(this.scale * starPulse * (1 + sq * 0.6 - st * 0.4), this.scale * starPulse * (1 - sq) * this.flat, this.scale * starPulse * (1 + sq * 0.4 + st));

    // suspension bounce and surface rumble
    const s = this.susp;
    s.v += (-s.y * 220 - s.v * 16) * dt; s.y += s.v * dt;
    const rumble = k.grounded ? (k.surface.rumble || 0) * clamp(k.speed / 25, 0, 1) : 0;
    rig.body.position.y = clamp(s.y, -0.12, 0.2) + (rumble ? Math.sin(this.t * 55) * 0.018 * rumble : 0) + Math.sin(this.t * 31) * 0.004 * clamp(k.speed / 30, 0.2, 1);
    rig.body.rotation.z = rumble ? Math.sin(this.t * 47) * 0.012 * rumble : 0;

    // wheels
    this.wheelAngle += (k.fwd / 0.34) * dt;
    for (const w of rig.wheels) w.rotation.x = this.wheelAngle;
    if (rig.spinners) for (const r of rig.spinners) r.rotation.z += dt * (6 + Math.abs(k.speed) * 1.4);   // cooling fans and propellers
    this.steerVis = damp(this.steerVis, k.drifting ? -k.driftDir * (0.25 - k.steer * k.driftDir * 0.3) : k.steer, 14, dt);
    for (const pv of rig.steerPivots) { pv.rotation.y = -this.steerVis * 0.5; pv.position.y = pv.userData.baseY - clamp(s.y, -0.05, 0.08) * 0.3; }
    rig.steering.rotation.z = -this.steerVis * 1.3;

    // driver: lean into turns, bobblehead on a spring
    const accel = (k.fwd - this.lastFwd) / Math.max(dt, 1e-3); this.lastFwd = k.fwd;
    const b = this.bob, K = 150, D = 9;
    const tx = clamp(-accel * 0.006, -0.22, 0.3) + (k.boosting ? -0.16 : 0), tz = clamp((k.yawRate || 0) * k.speed * 0.0045, -0.3, 0.3);
    b.vx += ((tx - b.x) * K - b.vx * D) * dt; b.x += b.vx * dt;
    b.vz += ((tz - b.z) * K - b.vz * D) * dt; b.z += b.vz * dt;
    const hy = clamp(-this.steerVis * 0.4, -0.5, 0.5);
    b.y = damp(b.y, hy, 7, dt);
    const dizzy = k.hitT > 0 ? Math.sin(this.t * 22) * 0.25 : 0;
    for (const head of [rig.head, rig.head2]) { if (!head) continue; head.rotation.set(clamp(b.x, -0.6, 0.6), b.y + dizzy, clamp(b.z, -0.6, 0.6)); }
    rig.torso.rotation.z = clamp(this.steerVis * -0.1 + b.z * 0.25, -0.25, 0.25);
    rig.torso.rotation.x = clamp(b.x * 0.3, -0.15, 0.2);
    if (k.finished && k.finishRank <= 3) { rig.torso.rotation.x = -0.12 + Math.sin(this.t * 9) * 0.05; }

    // flamethrower flare: while Elon boosts, the pilot flame stretches from the nozzle to twice
    // its length, eases back over ~0.15 s when the boost ends, and flickers about the target;
    // at rest the scale is exactly 1 and the materials sit at exactly their base intensity
    if (this.flameRig) {
      const on = k.boostT > 0;
      this.flameAmt = damp(this.flameAmt, on ? 1 : 0, 20, dt);
      if (!on && this.flameAmt < 0.002) this.flameAmt = 0;
      const a = this.flameAmt;
      this.flameRig.scale.y = 1 + a * (1 + (Math.random() * 2 - 1) * 0.08);
      for (const m of this.flameMats) m.emissiveIntensity = a === 0 ? m.userData.baseIntensity : m.userData.baseIntensity * (1 + a * 0.6);
    }

    // visibility states
    const blink = k.invulnT > 0 && k.hitT <= 0 && k.rescueT <= 0 && Math.floor(this.t * 16) % 2 === 0;
    rig.tilt.visible = !blink;
    this._ghost(k.ghostT > 0);
    // hype-cycle rainbow: fast cycle, and a blink in the last 1.6 s so the expiry never surprises (Mario Kart warns the same way)
    if (k.starT > 0) { _c.setHSL((this.t * 2.2) % 1, 1, 0.55); this.paint.color.copy(_c); this.paint.emissive.copy(_c); this.paint.emissiveIntensity = k.starT < 1.6 ? (Math.floor(this.t * 10) % 2 ? 0.95 : 0.2) : 0.95; }
    else if (this.paint.emissiveIntensity > 0) { this.paint.color.copy(this.baseColor); this.paint.emissive.setRGB(0, 0, 0); this.paint.emissiveIntensity = 0; }
    // the halo rides the ground under the kart, pulsing; it blinks with the paint as the star runs out
    if (k.starT > 0) {
      this.halo.visible = true;
      this.halo.position.set(x, k.gy + 0.09, z);
      this.halo.rotation.z = -this.t * 2.6;
      const hs = this.scale * (1.12 + Math.sin(this.t * 10) * 0.07);
      this.halo.scale.set(hs, hs, 1);
      this.halo.material.opacity = (k.starT < 1.6 && Math.floor(this.t * 10) % 2 === 0 ? 0.25 : 0.62);
    } else this.halo.visible = false;

    if (this.blob.visible) { const h = clamp(k.y - k.gy, 0, 6), sc = this.scale * (1 + h * 0.12); this.blob.position.set(x, k.gy + 0.06, z); this.blob.scale.set(sc * 1.25, sc * 1.6, 1); this.blob.rotation.z = -yaw; this.blob.material.opacity = 0.42; }
    this._trail(dt);
    this._particles(dt);
    this.tag.position.y = TAG_Y * this.scale;
    void time;
  }

  /** For one camera, just before it draws: how visible the tag is, how large, and kept inside the picture. paneW and
      paneH: the size of that camera's pane in CSS pixels. */
  prepareTag(camera, paneW = 1280, paneH = 720) {
    const tag = this.tag, d = camera.position.distanceTo(this.pos);
    const opacity = clamp((60 - d) / 20, 0, 1) * clamp((d - 9) / 5, 0, 1) * 0.92 * (this.kart.rescueT > 0 ? 0.3 : 1);
    tag.userData.base = opacity;
    tag.material.opacity = opacity;
    tag.visible = opacity > 0.02;
    if (!tag.visible) return;
    // a name is one readable size on the screen, near or far, as long as it can be: a person's larger, and for longer
    const person = this.who.person, px = paneH * camera.projectionMatrix.elements[5] / 2 / Math.max(d, 1) / TAG_PX;   // one pixel of the tag's canvas, in CSS pixels
    const want = clamp(Math.min(paneW, paneH) * 0.021, 13, 24) * (person ? 1 : 0.8) / 36, k = clamp(want / px, 0.65, person ? 2.6 : 1.5);
    tag.scale.set(this.tagW * k, this.tagH * k, 1);
    // beside the edge of the picture it slides in, as long as the kart itself can be seen
    tag.center.x = 0.5;
    const r = tagRect(camera, this.pos.x, this.pos.y + tag.position.y, this.pos.z, tag.scale.x / 2, tag.scale.y / 2, _edge, 0.5, 0);
    if (!r || Math.abs(r.x) >= 1 || r.t > 1 || r.b < -1) { tag.visible = false; return; }
    // Fit even sixteen wide letters on a narrow split. The kart itself anchors the plate at the nearest edge.
    const width = Math.min(r.r - r.l, 1.96);
    if (width < r.r - r.l) tag.scale.multiplyScalar(width / (r.r - r.l));
    const left = clamp(r.x - width / 2, -0.98, 0.98 - width);
    tag.center.x = (r.x - left) / width;
  }

  _ghost(on) {
    if (on === this.ghost) return;
    this.ghost = on;
    if (on) { this.origMats = new Map(); this.rig.tilt.traverse(o => { if (o.isMesh && o.material !== ghostMat) { this.origMats.set(o, [o.material, o.castShadow]); o.material = ghostMat; o.castShadow = false; } }); }
    else if (this.origMats) { for (const [o, [m, cast]] of this.origMats) { o.material = m; o.castShadow = cast; } this.origMats = null; }
  }

  /** A held item goes back to the spares. If this kart is a ghost just now, the item was ghosted with it: give it
      its own look back first, or the next kart to hold it would get a ghost. */
  _putAway(m) {
    if (this.origMats) m.traverse(o => { const was = this.origMats.get(o); if (was) { o.material = was[0]; o.castShadow = was[1]; this.origMats.delete(o); } });
    if (this.items) this.items.giveItem(m); else this.rig.tilt.remove(m);
  }

  /** Show the held item trailing behind (or circling, for triples). */
  _trail(dt) {
    const k = this.kart, type = k.item ? TRAIL_MODEL[k.item] : null, n = type ? (k.item === 'subpoena3' ? k.itemUses : 1) : 0;
    const key = type ? type + ':' + n : null;
    if (key !== this.trailType) {
      for (const m of this.orbit) this._putAway(m);
      this.orbit = [];
      for (let i = 0; i < n; i++) { const m = this.items ? this.items.takeItem(type) : buildItemModel(type); m.scale.setScalar(type === 'leak' ? 0.8 : 0.7); this.rig.tilt.add(m); this.orbit.push(m); }
      this.trailType = key; this.orbitT = 0;
    }
    if (!this.orbit.length) return;
    this.orbitT += dt;
    if (k.item === 'subpoena3') {
      this.orbit.forEach((m, i) => { const a = this.orbitT * 4 + (i / 3) * Math.PI * 2; m.position.set(Math.sin(a) * 1.7, 0.25, Math.cos(a) * 1.7); m.rotation.y = a + Math.PI / 2; if (m.userData.spin) m.userData.spin.rotation.x = this.orbitT * 12; });
    } else {
      const m = this.orbit[0];
      m.position.set(Math.sin(this.orbitT * 6) * 0.06 - this.steerVis * 0.25, 0.05 + Math.abs(Math.sin(this.orbitT * 9)) * 0.06, -2.0);
      if (m.userData.wings) for (const w of m.userData.wings) w.rotation.z = Math.sin(this.orbitT * 18) * 0.7 * Math.sign(w.scale.x);
    }
  }

  _particles(dt) {
    const k = this.kart, fx = this.fx, rig = this.rig;
    if (k.rescueT > 0) return;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const sp = k.speed;
    // rear wheel positions in the world
    const rear = side => { rig.rearWheelsFx[side].getWorldPosition(_v); return _v; };
    // drifting: sparks in the colour of the charge tier, plus tyre smoke
    if (k.drifting && k.grounded) {
      const tier = k.driftTier, col = TIER_RGB[tier];
      // charge paused on the dirt (#147: the drift survives offroad, the charge does not
      // grow) — flicker the sparks between the tier colour and a dull grey so the pause
      // reads at a glance instead of looking like the drift died
      const sparkCol = k.driftPaused && Math.sin(this.t * 26) > -0.25 ? [0.42, 0.42, 0.46] : col;
      // sparks are born white-hot and cool to the tier colour as they fly, so each one reads as a spark, not a soft dot
      const core = [0.55 + sparkCol[0] * 0.45, 0.55 + sparkCol[1] * 0.45, 0.55 + sparkCol[2] * 0.45];
      for (let sd = 0; sd < 2; sd++) {
        const w = rear(sd);
        const n = fx.count(tier ? 60 + tier * 35 : 18, dt);
        for (let i = 0; i < n; i++) {
          const up = 2.5 + Math.random() * (3 + tier * 1.8), side = (Math.random() - 0.5) * (4 + tier * 1.5);
          (tier ? fx.glint : fx.add).emit({ x: w.x, y: w.y + 0.05, z: w.z, vx: -sy * sp * 0.25 + side * cy + cy * k.driftDir * 3, vy: up, vz: -cy * sp * 0.25 - side * sy - sy * k.driftDir * 3, color: tier ? core : sparkCol, color2: sparkCol, size: tier ? 0.2 + tier * 0.06 : 0.1, life: 0.2 + tier * 0.05 + Math.random() * 0.1, gravity: 16, drag: 1.4, alpha: 1.4, spin: (Math.random() - 0.5) * 20 });
        }
        if (fx.count(26, dt)) fx.dust(w.x, w.y + 0.1, w.z, -sy * 2, 0.8, -cy * 2, [0.85, 0.85, 0.88], 0.7, 0.55, 0.28);
      }
    }
    // drift flares: grow a size with each tier, flicker, and swell on the tier change; dull grey while the charge pauses
    this.flareKick = Math.max(0, this.flareKick - dt * 4);
    const flareOn = k.drifting && k.grounded && k.driftTier > 0;
    for (const f of this.flares) f.visible = flareOn;
    if (flareOn) {
      const tier = k.driftTier, paused = k.driftPaused && Math.sin(this.t * 26) > -0.25, col = paused ? [0.42, 0.42, 0.46] : TIER_RGB[tier];
      this.flareMat.color.setRGB(col[0], col[1], col[2]);
      this.flareMat.opacity = 0.85 + Math.random() * 0.15;
      const sz = (0.75 + tier * 0.35) * (0.85 + Math.random() * 0.3) * (1 + this.flareKick * 1.2);
      for (const f of this.flares) { const c = f.userData.core ? 0.42 : 1; f.scale.set(sz * c, sz * c, 1); }
      this.flareMat.rotation = this.t * 7; this.coreMat.rotation = -this.t * 5;
    }
    // dizzy stars circling the driver's head after a spin or tumble
    if (k.hitT > 0 && (k.hitKind === 'spin' || k.hitKind === 'tumble' || k.hitKind === 'squash') && rig.head) {
      rig.head.getWorldPosition(_v);
      for (let i = 0; i < 3; i++) { const a = this.t * 7 + i * 2.094; fx.glint.emit({ x: _v.x + Math.cos(a) * 0.72, y: _v.y + 0.7 + Math.sin(a * 2) * 0.08, z: _v.z + Math.sin(a) * 0.72, color: [1, 0.95, 0.5], color2: [1, 0.8, 0.2], size: 0.34, life: 0.1, alpha: 1.3, rot: a }); }
    }
    // dust off the road
    const dustHex = k.surface.dust;
    if (dustHex && k.grounded && sp > 5) {
      const c = rgbOf(dustHex), rate = (k.surface.offroad ? 60 : 16) * clamp(sp / 20, 0.2, 1.2);
      for (let sd = 0; sd < 2; sd++) { const n = fx.count(rate, dt); if (!n) continue; const w = rear(sd); for (let i = 0; i < n; i++) fx.dust(w.x, w.y + 0.1, w.z, -sy * sp * 0.2 + (Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, -cy * sp * 0.2 + (Math.random() - 0.5) * 2, c, 0.8 + Math.random() * 0.6, 0.7, k.surface.offroad ? 0.5 : 0.3); }
    }
    // boost flames
    const boosting = k.boostT > 0 || k.bulletT > 0;
    const tierCol = k.boostKind === 'mini' ? null : null;
    void tierCol;
    // a boost opens with a flare-up: the flame jumps long and settles (flameKick); a mini-turbo burns in its tier's colour
    this.flameKick = Math.max(0, this.flameKick - dt * 3.2);
    const mt = clamp(this.mtTier, 1, 3) - 1;
    for (let i = 0; i < 2; i++) {
      const f = this.flames[i]; f.visible = boosting;
      if (boosting) {
        const len = (0.7 + Math.random() * 0.35 + (k.boostMul - 1) * 1.2) * (1 + this.flameKick * 0.9), wid = 1 + Math.random() * 0.2 + this.flameKick * 0.35; f.scale.set(wid, len, wid);
        f.material.color.setHex(k.starT > 0 ? 0xffffff : k.boostKind === 'mini' ? MT_HEX[mt] : k.boostKind === 'draft' ? 0xbfe8ff : 0xffa040);
        rig.exhausts[i].getWorldPosition(_v);
        const n = fx.count(45 + this.flameKick * 60, dt);
        const col = k.boostKind === 'mini' ? MT_RGB[mt] : [1, 0.62, 0.18];
        for (let j = 0; j < n; j++) fx.flame(_v.x, _v.y, _v.z, -sy * 6 + (Math.random() - 0.5) * 2, 0.5 + Math.random(), -cy * 6 + (Math.random() - 0.5) * 2, col, 0.3 + Math.random() * 0.2, 0.16 + Math.random() * 0.1);
      }
    }
    // idle and accelerating exhaust puffs
    if (!boosting && k.grounded && sp < 8 && fx.count(7, dt)) { rig.exhausts[Math.random() < 0.5 ? 0 : 1].getWorldPosition(_v); fx.dust(_v.x, _v.y, _v.z, -sy * 1.5, 0.8, -cy * 1.5, [0.6, 0.62, 0.66], 0.28, 0.4, 0.16); }
    // slipstream streaks
    if (k.drafting && k.draftT > 0.2) { const n = fx.count(40, dt); for (let i = 0; i < n; i++) { const ox = (Math.random() - 0.5) * 2.2, oy = 0.3 + Math.random() * 1.4; fx.add.emit({ x: this.pos.x + cy * ox + sy * 2.5, y: this.pos.y + oy, z: this.pos.z - sy * ox + cy * 2.5, vx: -sy * sp * 0.7, vy: 0, vz: -cy * sp * 0.7, color: [0.8, 0.95, 1], size: 0.14, life: 0.22, alpha: 0.8 }); } }
    // hype-cycle sparkles: a dense rainbow wake streaming behind the kart, not a faint halo of dust
    if (k.starT > 0) { const n = fx.count(110, dt); for (let i = 0; i < n; i++) { _c.setHSL(Math.random(), 1, 0.62); fx.add.emit({ x: this.pos.x + (Math.random() - 0.5) * 1.8, y: this.pos.y + 0.2 + Math.random() * 1.8, z: this.pos.z + (Math.random() - 0.5) * 1.8, vx: -sy * sp * 0.35 + (Math.random() - 0.5) * 1.5, vy: 0.9, vz: -cy * sp * 0.35 + (Math.random() - 0.5) * 1.5, color: [_c.r, _c.g, _c.b], size: 0.21, life: 0.5, alpha: 1.1 }); } }
    // revving on the grid
    if (k.revving && fx.count(22, dt)) { rig.exhausts[Math.random() < 0.5 ? 0 : 1].getWorldPosition(_v); fx.dust(_v.x, _v.y, _v.z, -sy * 3 + (Math.random() - 0.5) * 2, 1.2, -cy * 3 + (Math.random() - 0.5) * 2, [0.62, 0.63, 0.66], 0.45, 0.5, 0.3); }
    void TIER_HEX; void KART; void smoothstep;
  }

  dispose(scene) { this.flareMat.dispose(); this.coreMat.dispose(); TAGS.delete(this); scene.remove(this.rig.root); scene.remove(this.blob); scene.remove(this.halo); this.halo.material.dispose(); this.paint.dispose(); this.tag.material.map.dispose(); this.tag.material.dispose(); }
}
