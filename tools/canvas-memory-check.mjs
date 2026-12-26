#!/usr/bin/env node
/* No GPU needed. Watch actual three.js disposal events with Safari's bitmap copy failing or succeeding. */
import assert from 'node:assert/strict';
import { BoxGeometry, CanvasTexture, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { releaseCanvases } from '../src/render/canvasmem.js';
import { batchKart } from '../src/render/kartbatch.js';
import { KartView } from '../src/render/kartview.js';
import { RaceView } from '../src/render/raceview.js';
import { Particles } from '../src/render/particles.js';
import { Sky } from '../src/render/sky.js';
import { makeChevronMaterial } from '../src/track/trackmesh.js';

globalThis.HTMLCanvasElement = class {
  width = 256;
  height = 256;
  getContext() { return { drawImage: bitmap => { this.restored = bitmap; } }; }
};
for (const mode of ['reject', 'throw', 'ok']) {
  const canvas = new HTMLCanvasElement(), bitmap = {}, root = new Group();
  let copies = 0;
  globalThis.createImageBitmap = () => {
    copies++;
    if (mode === 'throw') throw Error('out of memory');
    if (mode === 'reject') return Promise.reject(Error('out of memory'));
    return Promise.resolve(bitmap);
  };
  const shared = new CanvasTexture(canvas), other = new CanvasTexture(new HTMLCanvasElement());
  const disposed = new Set();
  for (const map of [shared, shared.clone(), other]) {
    root.add(new Mesh(undefined, new MeshBasicMaterial({ map })));
    map.addEventListener('dispose', () => disposed.add(map));
  }
  await releaseCanvases(root);
  assert.equal(disposed.size, 3, mode + ': release the clones and continue to the next picture');
  assert.equal(copies, 2, 'one copy per source');
  if (mode === 'ok') {
    await releaseCanvases(root);
    assert.equal(copies, 2, 'a second teardown must not restore a discarded canvas');
    assert.equal(canvas.width, 1);
    assert.equal(shared.image.restored, bitmap);
  }
  assert.equal(shared.image.width, 256, mode + ': pictures remain available on demand');
}
// Repeated triangle corners can share a vertex. A hard edge, painted seam, or separate joint cannot.
{
  const box = new BoxGeometry(), body = box.toNonIndexed(), corners = body.attributes.position.count;
  const colors = new Float32BufferAttribute(new Float32Array(corners * 3), 3);
  colors.setXYZ(3, 1, 0, 0); // Only the second triangle paints this corner red.
  body.setAttribute('color', colors);
  const rig = { root: new Group(), tilt: new Group(), body: new Group(), steering: new Group(), wheels: [],
    spinners: [], driver: new Group(), torso: new Group(), head: new Group() };
  rig.root.add(rig.tilt); rig.tilt.add(rig.body, rig.steering, rig.torso, rig.head);
  rig.body.add(new Mesh(body, new MeshStandardMaterial({ vertexColors: true })));
  const paint = new MeshStandardMaterial();
  rig.head.add(new Mesh(box, paint));
  batchKart(rig, paint, true);
  const mesh = rig.tilt.children.find(o => o.isSkinnedMesh), g = mesh.geometry;
  const bytes = [g.index, ...Object.values(g.attributes)].reduce((n, a) => n + a.array.byteLength, 0);
  assert.ok(bytes < 2 * corners * 96, 'smaller than expanded kart surfaces including the index');
  assert.equal(g.index.count, 2 * corners);
  assert.ok(g.attributes.position.count < corners + box.attributes.position.count, 'share repeated body corners');
  const attrs = g.toNonIndexed().attributes;
  for (const name of ['position', 'normal', 'color']) {
    assert.deepEqual(attrs[name].array.slice(0, corners * 3), body.attributes[name].array, name);
  }
  for (let i = 0; i < 2 * corners; i++) {
    const pivot = i < corners ? rig.body : rig.head;
    assert.equal(mesh.skeleton.bones[attrs.skinIndex.getX(i)], pivot);
    assert.equal(attrs.skinWeight.getX(i), 1);
    assert.equal(attrs.paintMask.getX(i), Number(pivot === rig.head));
  }
}
// Leaving a race during rescue must also release the hidden face and plate textures.
{
  const root = new Group(), tilt = new Group(), map = new Texture();
  let disposed = false;
  map.addEventListener('dispose', () => { disposed = true; });
  const gfx = { scene: new Scene(), setViews() {}, q: { shadow: 0 }, post: {}, setShadows() {}, forget() {} };
  gfx.scene.add(root); root.add(tilt); tilt.add(new Mesh(undefined, new MeshBasicMaterial({ map })));
  const kart = Object.assign(Object.create(KartView.prototype), { rig: { tilt } });
  kart._ghost(true);
  const view = Object.assign(Object.create(RaceView.prototype), { root, gfx, owned: [], karts: [kart] });
  await view.dispose();
  assert.ok(disposed, 'textures hidden during rescue');
}
// Particle buffers only send the live prefix, including the first effect after an idle spell.
{
  const ctx = {
    save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, arc() {}, fill() {}, fillRect() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    getImageData: (x, y, w, h) => ({ data: new Uint8Array(w * h * 4) }),
  };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const scene = new Group(), fx = new Particles(scene);
  const attrs = scene.children.flatMap(o => Object.values(o.geometry.attributes));
  const frame = (dt, count) => {
    const versions = attrs.map(a => a.version);
    fx.update(dt);
    let bytes = 0;
    for (const [i, a] of attrs.entries()) if (versions[i] !== a.version) {
      bytes += a.updateRanges.length ? a.updateRanges.reduce((n, r) => n + r.count, 0) * 4 : a.array.byteLength;
    }
    assert.equal(bytes, count * 9 * 4);
    assert.equal(scene.children.reduce((n, o) => n + (o.visible ? o.geometry.drawRange.count : 0), 0), count);
  };
  frame(0.1, 0);
  fx.bits.emit({ x: 1, y: 0, z: 0, life: 0.2 });
  fx.bits.emit({ x: 2, y: 0, z: 0, life: 0.5 });
  frame(0.1, 2); frame(0.2, 1); frame(1, 0);
  fx.add.emit({ x: 3, y: 0, z: 0 });
  frame(0.1, 1);

  // Renderer shader caches hold the materials and their uniform textures until disposal.
  const sky = new Sky(), pad = makeChevronMaterial();
  const materials = [...scene.children.map(o => o.material), pad, sky.mesh.material];
  const released = [];
  for (const m of materials) m.addEventListener('dispose', () => released.push(m));
  scene.add(new Mesh(undefined, pad), new Mesh(undefined, pad));
  const gfx = { scene: new Scene(), setViews() {}, q: { shadow: 0 }, post: {}, setShadows() {}, forget() {} };
  const view = Object.assign(Object.create(RaceView.prototype), { root: scene, gfx, owned: [], karts: [] });
  await view.dispose();
  sky.dispose();
  assert.equal(released.length, materials.length, 'release each race shader exactly once');
  assert.ok(materials.every(m => released.includes(m)), 'release sky, track, and particle shaders');
}
// Two karts taking the same line, as with online rivals about 100 ms apart at full speed.
{
  const karts = [0, 1].map(slot => {
    const paint = new MeshStandardMaterial(), rig = { root: new Group(), tilt: new Group() };
    rig.root.add(rig.tilt); rig.tilt.add(new Mesh(undefined, paint));
    return Object.assign(Object.create(KartView.prototype), {
      kart: { slot }, rig, paint, baseColor: paint.color.clone(), blob: new Group(), halo: new Group(),
      pos: new Vector3(0, 0, -3 * slot), scale: 1, prepareTag() {},
    });
  });
  const [, rival] = karts;
  const view = Object.assign(Object.create(RaceView.prototype), {
    karts, race: {}, gfx: { width: 844, height: 390, renderHeight: 390 }, fx: { setViewport() {} },
    viewOf: new Map(karts.map(k => [k.kart, k])),
  });
  const panes = karts.map(({ kart, pos }) => {
    const camera = new PerspectiveCamera();
    camera.position.set(0, 2.35, pos.z - 6.2);
    return { camera, cam: { mode: 'chase', kart }, rect: [0, 0, 1, 1] };
  });
  const check = (pane, why) => {
    view._beforeView(pane);
    for (const kv of karts) {
      assert.ok(kv.rig.root.visible && kv.rig.tilt.visible, why);
      const body = kv.rig.tilt.children[0].material;
      assert.ok(!body.transparent && body.opacity === 1, why);
      for (const o of [kv.blob, kv.halo]) assert.ok(pane.camera.layers.test(o.layers), why);
    }
  };
  const [first, second] = panes;
  check(first, 'a drafting rival stays solid even when blocking the driver');
  check(second, 'that rival is the driver in another pane');
  rival.pos.set(0, 0, -5); check(first, 'close to the lens');
  rival.pos.set(0.85, 0, -2); check(first, 'crossing the sightline');
  rival.pos.set(2, 0, 0); check(first, 'side by side');
  rival.pos.set(0, 0, 3); check(first, 'ahead');
  first.cam.rear = true; first.camera.position.z = 6.2; check(first, 'rear view');
  first.cam.rear = false; first.camera.position.z = -6.2;
  rival.pos.set(0, 5, -3); check(first, 'higher road at a crossing');
  rival.pos.y = 0; view.race.frozen = true; check(first, 'opening flyover and grid');
  view.race.frozen = false; first.cam.mode = 'orbit'; check(first, 'finish orbit');

  first.cam.mode = 'chase'; rival.pos.set(2, 0, 3);
  Object.assign(rival.kart, { hitT: 0, rescueT: 0 });
  let peak = 0;
  for (let i = 0; i < 96; i++) {
    rival.t = i / 60; rival.kart.invulnT = (96 - i) / 60;
    rival._updatePaint();
    check(first, 'a recovering rival stays visible');
    peak = Math.max(peak, rival.paint.emissiveIntensity);
  }
  assert.ok(peak > 0, 'paint signals hit protection');
  rival.kart.invulnT = 0; rival._updatePaint();
  assert.equal(rival.paint.emissiveIntensity, 0, 'normal paint returns after protection');
}
console.log('canvas-memory-check: ok');
