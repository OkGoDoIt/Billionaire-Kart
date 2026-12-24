/* The sky of the wallpaper view on Bliss Hills, all the way round the dome, in two pictures: a sharp one for the part of the
   sky that the wallpaper shows, and a panorama for the rest. The sky shader shows them by direction (Sky.setDome), so from
   the reference viewpoint the sky lines up with the wallpaper, and from anywhere else it is simply the sky.
   tools/bliss-sky.mjs paints them. The game used to do that itself, on the graphics card, before every race: about 1,400
   random numbers for each pixel, in one go. A phone with an Adreno 619 lost its graphics at that point, four times out of
   four: Qualcomm's driver ends a job that takes more than two seconds. */
import * as THREE from 'three';
import { loadTexture } from './textures.js';

/** What the two pictures cover: `frameRect` in pixels of the 1920 x 1080 wallpaper, `el` in radians above the horizon, and the
    tangents of half the lens (40 degrees high). `white`: how bright their white is. They have the light of the sky before the
    renderer's tone curve, which goes a little above 1. */
const tanV = Math.tan(20 * Math.PI / 180);
export const DOME = { frameRect: [-180, -280, 2100, 560], el: [-3 * Math.PI / 180, 56 * Math.PI / 180], tan: [tanV * 16 / 9, tanV], white: 1.4 };

/** Show it on `sky` once both pictures are here. Resolves then, so that a race can wait for its first view, but after five
    seconds at the latest. When one cannot be had, the track's plain sky stays. */
export function showWallpaperSky(sky, shown) {
  const picture = name => new Promise((done, fail) => {
    const tex = loadTexture(`assets/backdrops/bliss-hills-${name}.webp`, done, fail);
    tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
    if (name === 'dome') tex.wrapS = THREE.RepeatWrapping;
  });
  const both = Promise.all([picture('sky'), picture('dome')]).then(([frame, pano]) => {
    if (shown()) sky.setDome({ ...DOME, frame, pano });
    else { frame.dispose(); pano.dispose(); }
  }, () => {});
  return Promise.race([both, new Promise(done => setTimeout(done, 5000))]);
}

/** A flat silhouette of far hills on the same picture plane: skyline points in picture pixels, colored top to bottom. */
export function farHills({ points, eye, fov = 40, frame = [1920, 1080], distance = 1470, exposure = 1, top = 0x22469c, bottom = 0x5d7dc4, base = 600 }) {
  const mPerPx = 2 * distance * Math.tan(fov * Math.PI / 360) / frame[1], pos = [], col = [], idx = [];
  const a = new THREE.Color(top), b = new THREE.Color(bottom), g = 1 / exposure, peak = Math.min(...points.map(p => p[1]));
  points.forEach(([px, py], i) => {
    for (const y of [py, base]) {
      pos.push(distance, (frame[1] / 2 - y) * mPerPx, (px - frame[0] / 2) * mPerPx);
      const k = Math.min(1, (y - peak) / 70), c = a.clone().lerp(b, k); col.push((c.r + 0.04) * g, (c.g + 0.04) * g, (c.b + 0.04) * g);   // +0.04: the tone curve's toe
    }
    if (i) { const o = (i - 1) * 2; idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
  });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  mesh.position.set(eye[0], eye[1], eye[2]); mesh.name = 'far-hills';
  return mesh;
}
