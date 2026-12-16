/* The App Store edition's marks, in place of src/models/driver-marks.js: a bread roll glowing on Baker's laptop lid, a
   floppy disk, a cloud, and a lizard on the three banners, and a chess knight on the pendant. Each racer wears the same
   one in his portrait (editions/store/files/assets/portraits). All are drawn here and belong to nobody. */
import * as THREE from 'three';
import { canvasTex } from '../render/textures.js';

const once = make => { let t = null; return () => t ??= make(); };
const tex = (w, h, draw) => once(() => canvasTex(w, h, draw, { repeat: false, aniso: 4 }));
const fill = (g, color, d, rule) => { g.fillStyle = color; g.fill(new Path2D(d), rule); };
const line = (g, color, width, d) => { g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(new Path2D(d)); };

/** A plump roll with three cuts across the crust, lit from inside like the lid's lamp. */
const roll = tex(256, 256, g => {
  fill(g, '#ffffff', 'M22 138C20 84 74 54 130 54C188 54 236 84 234 138C232 184 190 200 128 200C64 200 24 182 22 138Z');
  g.globalCompositeOperation = 'destination-out';
  line(g, '#000', 25, 'M72 92C88 100 95 118 95 138M124 82C140 90 147 110 147 130M176 90C190 98 197 114 197 132');
  g.globalCompositeOperation = 'source-over';
});

/** A floppy disk on a stitched cream cloth. */
const floppy = tex(256, 192, (g, w, h) => {
  g.fillStyle = '#f2ede0'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 20); g.fill();
  g.strokeStyle = '#b3a888'; g.lineWidth = 2; g.setLineDash([6, 5]); g.beginPath(); g.roundRect(13, 13, w - 26, h - 26, 14); g.stroke(); g.setLineDash([]);
  fill(g, '#1c3361', 'M58 30Q58 24 64 24H182L200 42V162Q200 168 194 168H64Q58 168 58 162Z');
  fill(g, '#2c4f92', 'M63 34Q63 29 68 29H180L195 44V158Q195 163 190 163H68Q63 163 63 158Z');
  fill(g, '#c9d0d8', 'M90 24H168V74Q168 78 164 78H94Q90 78 90 74Z'); fill(g, '#1c3361', 'M140 34H158V68H140Z');
  fill(g, '#fbf8ef', 'M76 98Q76 92 82 92H176Q182 92 182 98V163H76Z'); fill(g, '#d8473d', 'M76 98Q76 92 82 92H176Q182 92 182 98V108H76Z');
  line(g, '#aab6c8', 5, 'M88 124H170M88 138H170M88 152H140');
});

/** One fat cloud with a bright top edge. */
const cloud = tex(256, 192, g => {
  const d = 'M66 158C34 158 16 138 18 114C20 92 38 78 58 78C62 46 92 24 126 26C156 28 180 46 188 74C216 72 240 92 240 118C240 142 222 158 194 158Z';
  const sky = g.createLinearGradient(0, 26, 0, 158); sky.addColorStop(0, '#5cc0f5'); sky.addColorStop(1, '#1b7fd0');
  fill(g, sky, d); line(g, '#d8f1ff', 9, 'M84 78C90 60 108 50 128 52');
});

/** A lizard from above, legs out, tail curled. */
const lizard = tex(256, 256, g => {
  const blue = '#1f78e0';
  line(g, blue, 17, 'M122 150C126 190 148 220 182 214C214 208 216 168 190 164C170 162 162 180 172 190');
  line(g, blue, 15, 'M106 98L72 88L52 60M140 98L174 88L194 60M108 146L74 156L54 186M138 142L168 136L190 124');
  line(g, blue, 8, 'M52 60L36 58M52 60L50 42M194 60L210 58M194 60L196 42M54 186L38 188M54 186L60 202M190 124L206 128M190 124L202 112');
  fill(g, blue, 'M123 74C146 74 152 98 150 124C148 150 138 166 123 166C108 166 98 150 96 124C94 98 100 74 123 74Z');
  fill(g, blue, 'M123 14C150 14 162 36 154 56C148 72 138 82 123 82C108 82 98 72 92 56C84 36 96 14 123 14Z');
  fill(g, '#ffffff', 'M92 36a11 11 0 1 0 22 0a11 11 0 1 0 -22 0M132 36a11 11 0 1 0 22 0a11 11 0 1 0 -22 0'); fill(g, '#10151f', 'M98 35a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0M137 35a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0');
});

export const LID = { map: roll, w: 0.36, h: 0.36 };
export const BANNERS = {
  bill: { map: floppy, w: 0.76, h: 0.57, top: 1.4 },
  satya: { map: cloud, w: 0.72, h: 0.54, top: 1.4, backing: 'cloth' },
  zuck: { map: lizard, w: 0.62, h: 0.62, x: 0.44, top: 1.4, backing: 'cloth' },
};

const KNIGHT = [[-9, 13.4], [-9, 10.8], [-6.8, 9], [-5.6, 4.6], [-2.6, 1.6], [-1.8, -0.8], [-4.6, 0.9], [-7.6, 2.4], [-9.6, 3], [-11, 1.6], [-10.2, -1.6], [-8, -5.4], [-6.2, -8.8],
  [-3.4, -10.6], [-3.6, -13.8], [-0.4, -11.8], [4.4, -10.6], [7.8, -6.6], [9, -0.6], [8.6, 4], [7.4, 9], [9.4, 10.8], [9.4, 13.4]];
/** The chess knight on Demos's pendant, at p on its front. */
export function pendantFace(b, p) {
  b.add('white', new THREE.ShapeGeometry(new THREE.Shape(KNIGHT.map(([x, y]) => new THREE.Vector2(x * 0.0029, -y * 0.0029)))), { p, r: [-0.2, 0, 0] });
}
