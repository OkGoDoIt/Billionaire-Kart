#!/usr/bin/env node
/* No GPU needed. Watch actual three.js disposal events with Safari's bitmap copy failing or succeeding. */
import assert from 'node:assert/strict';
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { releaseCanvases } from '../src/render/canvasmem.js';
import { KartView } from '../src/render/kartview.js';
import { RaceView } from '../src/render/raceview.js';
import { Particles } from '../src/render/particles.js';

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
// Leaving a race during rescue must also release the hidden face and plate textures.
{
  const root = new Group(), tilt = new Group(), map = new Texture();
  let disposed = false;
  map.addEventListener('dispose', () => { disposed = true; });
  const gfx = { scene: new Scene(), setViews() {}, q: { shadow: 0 }, post: {}, setShadows() {} };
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
}
// Two karts taking the same line, as with online rivals about 100 ms apart at full speed.
{
  const karts = [0, 1].map(slot => ({
    kart: { slot }, rig: { root: new Group() }, blob: new Group(), halo: new Group(),
    pos: new Vector3(0, 0, -3 * slot), scale: 1, prepareTag() {},
  }));
  const [lead, rival] = karts;
  const view = Object.assign(Object.create(RaceView.prototype), {
    karts, race: {}, gfx: { width: 844, height: 390, renderHeight: 390 }, fx: { setViewport() {} },
    viewOf: new Map(karts.map(k => [k.kart, k])),
  });
  const panes = karts.map(({ kart, pos }) => {
    const camera = new PerspectiveCamera();
    camera.position.set(0, 2.35, pos.z - 6.2);
    return { camera, cam: { mode: 'chase', kart }, rect: [0, 0, 1, 1] };
  });
  const check = (pane, visible, why) => {
    view._beforeView(pane);
    assert.ok(lead.rig.root.visible, why);
    assert.equal(rival.rig.root.visible, visible, why);
    for (const o of [rival.blob, rival.halo]) assert.equal(pane.camera.layers.test(o.layers), visible, why);
  };
  const [first, second] = panes;
  check(first, false, 'the trailing kart cannot cover the driver');
  check(second, true, 'that rival is the driver in another pane');
  rival.pos.x = 1; check(first, false, 'a little motion at the edge stays hidden across panes');
  rival.pos.x = 2; check(first, true, 'pulling out to pass');
  rival.pos.x = 1; check(first, true, 'a little motion back stays visible');
  rival.pos.z = 0; check(first, true, 'side by side');
  rival.pos.set(0, 0, 3); check(first, true, 'ahead');
  first.cam.rear = true; first.camera.position.z = 6.2; check(first, true, 'rear view');
  first.cam.rear = false; first.camera.position.z = -6.2;
  rival.pos.set(0, 5, -3); check(first, true, 'higher road at a crossing');
  rival.pos.y = 0; view.race.frozen = true; check(first, true, 'opening flyover and grid');
  view.race.frozen = false; first.cam.mode = 'orbit'; check(first, true, 'finish orbit');
}
console.log('canvas-memory-check: ok');
