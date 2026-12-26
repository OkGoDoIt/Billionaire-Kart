/* A kart is two dozen small meshes, and the start grid puts the whole field in view (and in the shadow
   pass) at once; in a split race a kart can appear in every pane too. Draw rigid, untextured parts
   together; each vertex follows the original wheel, head, or body pivot. (Reflection strength needs no
   attribute: with the sky as scene.environment, three.js gives every standard material the scene's
   environmentIntensity, not its own envMapIntensity.) Faces, badges, glass, the plate,
   and effects keep their own materials and draw order. The paint follows the star uniforms. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function surfaceMaterial(side, paint) {
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, clearcoat: 1, clearcoatRoughness: 0.12, side });
  mat.onBeforeCompile = shader => {
    shader.uniforms.uPaint = { value: paint.color };
    shader.uniforms.uPaintEmission = { value: paint.emissive };
    shader.uniforms.uPaintPower = { value: paint.emissiveIntensity };
    mat.userData.shader = shader;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 finish; attribute vec3 emission; attribute float paintMask; uniform vec3 uPaint, uPaintEmission; uniform float uPaintPower; varying vec3 vFinish, vEmission;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish; vEmission = mix(emission, uPaintEmission * uPaintPower, paintMask); vColor.xyz = mix(vColor.xyz, uPaint, paintMask);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFinish, vEmission;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vEmission;')
      .replace('#include <lights_physical_fragment>', THREE.ShaderChunk.lights_physical_fragment.replace('material.clearcoat = clearcoat;', 'material.clearcoat = vFinish.z;'));
  };
  return mat;
}

// The model builder expands triangles. Share their corners again *before* adding the finish and skin
// attributes, which would otherwise be repeated for each touching triangle. Work within one rigid part
// at a time and match exact float bits, including normals at sharp edges and painted hair colors.
// Avoid mergeVertices' rounding and per-corner string allocations on the race loading path.
function indexPart(g) {
  if (g.index) return;
  const count = g.attributes.position.count, indices = new Uint32Array(count);
  // Only compact packed float triples. mergeGeometries requires an index on every part.
  if (Object.values(g.attributes).some(a => a.itemSize !== 3 || a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array))) {
    for (let i = 0; i < count; i++) indices[i] = i;
    g.setIndex(new THREE.BufferAttribute(indices, 1));
    return;
  }
  // Open addressing, at most half full. Zero marks an empty slot, so store vertex numbers plus one.
  const slots = new Uint32Array(THREE.MathUtils.ceilPowerOfTwo(count * 2)), mask = slots.length - 1;
  const words = a => new Uint32Array(a.array.buffer, a.array.byteOffset, a.array.length);
  const { position, normal, color } = g.attributes;
  const p = words(position), n = words(normal), c = color && words(color);
  const same = (a, i, j) => a[i] === a[j] && a[i + 1] === a[j + 1] && a[i + 2] === a[j + 2];
  const copy = (a, i, j) => { a[j] = a[i]; a[j + 1] = a[i + 1]; a[j + 2] = a[i + 2]; };
  let used = 0;
  for (let v = 0; v < count; v++) {
    const i = 3 * v, hash = Math.imul(p[i], 73856093) ^ Math.imul(p[i + 1], 19349663) ^ Math.imul(p[i + 2], 83492791);
    let slot = (hash ^ (hash >>> 16)) & mask;
    while (slots[slot]) {
      const j = (slots[slot] - 1) * 3;
      if (same(p, i, j) && same(n, i, j) && (!c || same(c, i, j))) break;
      slot = (slot + 1) & mask;
    }
    if (!slots[slot]) {
      const j = used * 3;
      copy(p, i, j); copy(n, i, j); if (c) copy(c, i, j);
      slots[slot] = ++used;
    }
    indices[v] = slots[slot] - 1;
  }
  // mergeGeometries copies just these prefixes into the final buffers.
  for (const [name, a] of Object.entries(g.attributes)) g.setAttribute(name, new THREE.BufferAttribute(a.array.subarray(0, used * 3), 3));
  g.setIndex(new THREE.BufferAttribute(indices, 1));
}

function fillAttribute(g, name, values, Type = Float32Array) {
  const count = g.attributes.position.count, components = values.length;
  const array = new Type(count * components);
  // Every vertex in this part has the same values. Double the filled prefix
  // instead of converting the same JS array once per vertex.
  if (count) array.set(values);
  for (let i = components; i < array.length; i *= 2) array.copyWithin(i, 0, i);
  g.setAttribute(name, new THREE.BufferAttribute(array, components));
}

export function batchKart(rig, paint, shadow) {
  const joints = [rig.body, rig.steering, ...rig.wheels, ...rig.spinners, rig.torso, rig.head];
  if (rig.driver2) joints.push(rig.driver2.userData.torso, rig.head2);
  const movingFlame = rig.driver.userData.flame;
  rig.root.updateMatrixWorld(true);
  const groups = new Map(), removed = [];
  rig.tilt.traverse(o => {
    const m = o.material;
    if (!o.isMesh || !m.isMeshStandardMaterial || m.transparent || m.map || m.emissiveMap) return;
    // The pilot flame changes length and emission independently of the torso.
    if (o.parent === movingFlame) return;
    let pivot = o.parent;
    while (pivot && !joints.includes(pivot)) pivot = pivot.parent;
    if (!pivot) return;
    // Copy only what the merged mesh uses. Copying the bounds would also
    // make applyMatrix4 recompute them for every part before we discard them.
    const g = new THREE.BufferGeometry(), source = o.geometry;
    if (source.index) g.setIndex(source.index.clone());
    for (const key of ['position', 'normal', 'color']) {
      if (source.attributes[key]) g.setAttribute(key, source.attributes[key].clone());
    }
    g.applyMatrix4(o.matrixWorld);
    indexPart(g);
    if (!m.vertexColors || !g.attributes.color) fillAttribute(g, 'color', m.color.toArray());
    fillAttribute(g, 'emission', m.emissive.clone().multiplyScalar(m.emissiveIntensity).toArray());
    fillAttribute(g, 'paintMask', [Number(m === paint)], Uint8Array);
    fillAttribute(g, 'finish', [m.roughness, m.metalness, m.clearcoat || 0]);
    fillAttribute(g, 'skinIndex', [joints.indexOf(pivot), 0, 0, 0], Uint8Array);
    fillAttribute(g, 'skinWeight', [1, 0, 0, 0], Uint8Array);
    if (!groups.has(m.side)) groups.set(m.side, []);
    groups.get(m.side).push(g);
    removed.push(o);
  });
  for (const o of removed) o.removeFromParent();
  const skeleton = new THREE.Skeleton(joints);
  for (const [side, geos] of groups) {
    const geometry = mergeGeometries(geos), material = surfaceMaterial(side, paint);
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = 'kart surfaces'; mesh.castShadow = shadow;
    mesh.onBeforeRender = () => { if (material.userData.shader) material.userData.shader.uniforms.uPaintPower.value = paint.emissiveIntensity; };
    mesh.bind(skeleton, new THREE.Matrix4());
    // Encloses the steering, head bob, spinning wheels, and suspension throughout their travel.
    geometry.computeBoundingSphere(); mesh.boundingSphere = geometry.boundingSphere.clone(); mesh.boundingSphere.radius += 0.5;
    mesh.userData.dispose = () => { geometry.dispose(); material.dispose(); skeleton.dispose(); };
    rig.tilt.add(mesh);
  }
  groups.clear(); removed.length = 0;   // the function above lives as long as the kart, and would keep every loose part with it
}
