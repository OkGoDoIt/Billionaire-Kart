/* The App Store edition's marks, in place of src/models/driver-marks.js: a bread roll glowing on Baker's laptop lid, a
   floppy disk, a cloud, and a robot's head on the three banners, and a chess knight on the pendant. Each racer wears the same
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

/** A robot's head: one round eye that is nearly a person's, one square one that is not, and a speaker for a mouth. */
const robot = tex(256, 256, g => {
  const blue = '#1f78e0', dark = '#10151f';
  line(g, blue, 11, 'M128 60V34'); fill(g, blue, 'M114 24a14 14 0 1 0 28 0a14 14 0 1 0 -28 0');
  fill(g, blue, 'M22 116Q22 108 30 108H42V166H30Q22 166 22 158ZM234 116Q234 108 226 108H214V166H226Q234 166 234 158Z');
  fill(g, blue, 'M48 90Q48 60 78 60H178Q208 60 208 90V190Q208 220 178 220H78Q48 220 48 190Z');
  fill(g, '#ffffff', 'M66 120a27 27 0 1 0 54 0a27 27 0 1 0 -54 0M140 95H190V145H140Z'); fill(g, dark, 'M82 122a13 13 0 1 0 26 0a13 13 0 1 0 -26 0'); fill(g, '#ff5a4d', 'M153 108H177V132H153Z');
  fill(g, '#ffffff', 'M78 172Q78 166 84 166H172Q178 166 178 172V194Q178 200 172 200H84Q78 200 78 194Z'); line(g, blue, 7, 'M103 168V198M128 168V198M153 168V198');
});

export const LID = { map: roll, w: 0.36, h: 0.36 };
export const BANNERS = {
  bill: { map: floppy, w: 0.76, h: 0.57, top: 1.4 },
  satya: { map: cloud, w: 0.72, h: 0.54, top: 1.4, backing: 'cloth' },
  zuck: { map: robot, w: 0.62, h: 0.62, x: 0.44, top: 1.4, backing: 'cloth' },
};

const KNIGHT = [[-9, 13.4], [-9, 10.8], [-6.8, 9], [-5.6, 4.6], [-2.6, 1.6], [-1.8, -0.8], [-4.6, 0.9], [-7.6, 2.4], [-9.6, 3], [-11, 1.6], [-10.2, -1.6], [-8, -5.4], [-6.2, -8.8],
  [-3.4, -10.6], [-3.6, -13.8], [-0.4, -11.8], [4.4, -10.6], [7.8, -6.6], [9, -0.6], [8.6, 4], [7.4, 9], [9.4, 10.8], [9.4, 13.4]];
/** The chess knight on Demos's pendant, at p on its front. */
export function pendantFace(b, p) {
  b.add('white', new THREE.ShapeGeometry(new THREE.Shape(KNIGHT.map(([x, y]) => new THREE.Vector2(x * 0.0029, -y * 0.0029)))), { p, r: [-0.2, 0, 0] });
}
