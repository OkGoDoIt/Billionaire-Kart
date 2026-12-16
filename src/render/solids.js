/* A prop from a ModelBuilder is one mesh per material, and most of those materials differ only in color and finish: a
   park full of exhibits is hundreds of draw calls that all run the same shader, and every call costs a slow processor
   the same whether it draws ten triangles or ten thousand. Join the plain-colored parts of each model into one mesh.
   Each vertex carries the number of its old material, and the shader reads that material's color, glow, and finish
   from a small table, so one material draws them all. Parts stay with their own model: what an animation moves, hides,
   or turns still does, and each model is still skipped when it is out of view. Textured, see-through, repainted,
   and fog-free parts are left alone. Split screen's simplifier (splitgeometry.js) passes the joined mesh by, as it did most of its parts. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { isShared, plastic } from '../models/build.js';
import { partsOf } from './scenery.js';

const WIDTH = 1024;   // materials the table can hold
const table = new THREE.DataTexture(new Float32Array(WIDTH * 2 * 4), WIDTH, 2, THREE.RGBAFormat, THREE.FloatType);
table.needsUpdate = true;
const rows = new Map(), surfaces = new Map();

/** The material's column in the table, or -1 when the table is full. Row 0 is color and roughness, row 1 glow and metalness. */
function column(m) {
  if (!rows.has(m)) {
    if (rows.size === WIDTH) return -1;
    const at = rows.size, glow = m.emissive.clone().multiplyScalar(m.emissiveIntensity), data = table.image.data;
    data.set([...m.color.toArray(), m.roughness], at * 4);
    data.set([...glow.toArray(), m.metalness], (WIDTH + at) * 4);
    table.needsUpdate = true; rows.set(m, at);
  }
  return rows.get(m);
}

function surface(side) {
  if (!surfaces.has(side)) {
    const m = new THREE.MeshStandardMaterial({ side });
    m.name = 'solids';
    m.onBeforeCompile = shader => {
      shader.uniforms.uSolids = { value: table };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float solid; uniform highp sampler2D uSolids; varying vec4 vSolid, vSolidGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nint solidAt = int(solid + 0.5); vSolid = texelFetch(uSolids, ivec2(solidAt, 0), 0); vSolidGlow = texelFetch(uSolids, ivec2(solidAt, 1), 0);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vSolid, vSolidGlow;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vSolid.rgb;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSolid.a;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSolidGlow.a;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vSolidGlow.rgb;');
    };
    surfaces.set(side, m);
  }
  return surfaces.get(side);
}

const plain = o => o.isMesh && o.userData.part && !o.children.length && o.visible && o.material.type === 'MeshStandardMaterial' && isShared(o.material)
  && o.material.fog && !o.material.map && !o.material.transparent && !o.material.vertexColors && !o.geometry.index && column(o.material) >= 0;

/** Join what can be joined in every model under root. Call it when a track's props are all placed. */
export function joinSolids(root) {
  const models = new Set(), joined = new Map();   // copies of one model share the joined mesh's geometry, as they shared the parts'
  root.traverse(o => { if (plain(o)) models.add(o.parent); });
  for (const model of models) {
    const groups = new Map();
    for (const o of model.children) if (plain(o)) {
      const key = `${o.material.side} ${o.castShadow} ${o.receiveShadow}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(o);
    }
    for (const parts of groups.values()) {
      if (parts.length < 2) continue;
      const key = parts.map(o => `${o.geometry.id}:${column(o.material)}`).join(' ');
      if (!joined.has(key)) joined.set(key, join(parts));
      const mesh = new THREE.Mesh(joined.get(key), surface(parts[0].material.side));
      mesh.name = 'solids'; mesh.castShadow = parts[0].castShadow; mesh.receiveShadow = parts[0].receiveShadow;
      for (const o of parts) o.removeFromParent();
      model.add(mesh);
    }
  }
}

function join(parts) {
  const total = parts.reduce((n, o) => n + o.geometry.attributes.position.count, 0), g = new THREE.BufferGeometry();
  const position = new Float32Array(total * 3), normal = new Float32Array(total * 3), solid = new Float32Array(total);
  let at = 0;
  for (const { geometry: { attributes }, material } of parts) {
    position.set(attributes.position.array, at * 3); normal.set(attributes.normal.array, at * 3);
    solid.fill(column(material), at, at += attributes.position.count);
  }
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('solid', new THREE.BufferAttribute(solid, 1));
  g.computeBoundingSphere();
  return g;
}

/** The same color and finish without the clear coat: a plain plastic, which joinSolids can join. */
export const matteOf = m => m.isMeshPhysicalMaterial ? plastic(m.color.getHex(), m.roughness, m.metalness) : m;

/** Take the clear coat off a prop's paint, so it can be joined with the plain parts. For props too far from the road for the gloss to show. */
export function matte(root) {
  root.traverse(o => { if (o.isMesh && !Array.isArray(o.material)) o.material = matteOf(o.material); });
  return root;
}

const foliage = new Map();
/** A plant as one instancing part, not one for each material: the bark, leaf, and flower colors go into the geometry. Use it in place of partsOf. */
export function plant(group) {
  const parts = partsOf(group), main = (parts.find(p => !isShared(p.material)) || parts[0]).material;   // the leaves' own finish (both sides, on a palm); bark and flowers are plain plastic
  for (const { geometry: g, material: m } of parts) {
    const n = g.attributes.position.count, was = g.attributes.color, color = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { color[i * 3] = m.color.r * (was ? was.getX(i) : 1); color[i * 3 + 1] = m.color.g * (was ? was.getY(i) : 1); color[i * 3 + 2] = m.color.b * (was ? was.getZ(i) : 1); }
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  }
  const key = `${main.roughness} ${main.side}`;
  if (!foliage.has(key)) foliage.set(key, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: main.roughness, side: main.side }));
  return [{ geometry: mergeGeometries(parts.map(p => p.geometry)), material: foliage.get(key) }];
}
