/* The marks the drivers wear and fly, hand-drawn in code (#153): the glowing one on a laptop lid, the three on banners
   behind the seat, and the one on a pendant. They are in a file of their own because the App Store edition draws others
   (editions/store/files/src/models/driver-marks.js). */
import { torus } from './build.js';
import { canvasTex } from '../render/textures.js';

const PI = Math.PI;
const rr = (g, x, y, w, h, r) => {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
};

let t31 = null;
/** The 1992 flag: a black-framed window in perspective, waving, its four panes
    (red, green, blue, yellow) trailing motion streaks. Drawn as a warped grid of
    cells so the wave is in the drawing, not faked with a skew. */
const wavingFlag = () => t31 ??= canvasTex(256, 192, (g, w, h) => {
  g.fillStyle = '#f2ede0'; g.fillRect(0, 0, w, h);                            // the woven patch, which is the cloth itself
  g.strokeStyle = '#b3a888'; g.lineWidth = 2; g.setLineDash([6, 5]);
  rr(g, 13, 13, w - 26, h - 26, 14); g.stroke(); g.setLineDash([]);          // stitching
  const P = (u, v) => [92 + u * 140 - (v - 0.5) * 10 * u,
    94 + Math.sin(u * 3.2 + 0.4) * 9 + (v - 0.5) * 2 * (30 + 14 * u)];
  const quad = (u0, v0, u1, v1, inset) => {
    const c = P((u0 + u1) / 2, (v0 + v1) / 2);
    const pts = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => {
      const [x, y] = P(u, v); return [x + (c[0] - x) * inset, y + (c[1] - y) * inset];
    });
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < 4; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath(); g.fill();
  };
  const COLS = 12, ROWS = 8, panes = [['#ee3224', '#00a651'], ['#0072bc', '#ffd200']];
  g.fillStyle = '#101014';
  for (let i = 0; i < COLS; i++) for (let j = 0; j < ROWS; j++) quad(i / COLS, j / ROWS, (i + 1) / COLS, (j + 1) / ROWS, 0);
  for (let i = 0; i < COLS; i++) for (let j = 0; j < ROWS; j++) {
    const u = (i + 0.5) / COLS, v = (j + 0.5) / ROWS;
    g.fillStyle = panes[v < 0.5 ? 0 : 1][u < 0.5 ? 0 : 1];
    quad(i / COLS, j / ROWS, (i + 1) / COLS, (j + 1) / ROWS, 0.16);
  }
  g.fillStyle = '#101014';                                                    // motion streaks off the left edge
  for (let k = 0; k < 4; k++) {
    const [fx, fy] = P(0, (k + 0.5) / 4), len = 52 - k * 6, th = 5.5 - k * 0.7;
    g.beginPath();
    g.moveTo(fx - 2, fy - th / 2);
    g.lineTo(fx - len, fy - th / 2 + Math.sin(k * 1.3) * 2 + 1);
    g.lineTo(fx - len - 6, fy + 1);
    g.lineTo(fx - len, fy + th / 2 - 1);
    g.lineTo(fx - 2, fy + th / 2);
    g.closePath(); g.fill();
  }
}, { repeat: false, aniso: 4 });

let t11 = null;
/** The modern mark: four flat squares in Azure blues, dead level, no wave at
    all — the whole joke is that it is everything the 1992 flag is not. */
const flatGrid = () => t11 ??= canvasTex(256, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  const m = 26, gap = 20, s = (w - m * 2 - gap) / 2, cols = ['#00a4ef', '#0078d4'];
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    g.fillStyle = cols[i];
    rr(g, m + i * (s + gap), m + j * (s + gap), s, s, 12); g.fill();
  }
}, { repeat: false, aniso: 4 });

let tAp = null;
/** The apple: two lobes, a dimpled top, a leaf, and the bite out of the right side. */
const lidLogo = () => tAp ??= canvasTex(256, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#ffffff';
  g.beginPath();                                                              // the leaf
  g.moveTo(134, 62);
  g.bezierCurveTo(138, 30, 162, 14, 190, 12);
  g.bezierCurveTo(189, 40, 170, 60, 138, 66);
  g.closePath(); g.fill();
  g.beginPath();                                                              // the body
  g.moveTo(128, 70);
  g.bezierCurveTo(112, 52, 74, 48, 60, 84);
  g.bezierCurveTo(46, 118, 62, 172, 86, 202);
  g.bezierCurveTo(100, 220, 114, 214, 128, 212);
  g.bezierCurveTo(142, 214, 156, 220, 170, 202);
  g.bezierCurveTo(188, 180, 198, 152, 196, 124);
  g.bezierCurveTo(202, 92, 188, 56, 158, 50);
  g.bezierCurveTo(142, 47, 134, 58, 128, 70);
  g.closePath(); g.fill();
  g.globalCompositeOperation = 'destination-out';                             // the bite
  g.beginPath(); g.arc(200, 116, 27, 0, PI * 2); g.fill();
  g.globalCompositeOperation = 'source-over';
}, { repeat: false, aniso: 4 });

let tMe = null;
/** The loop: a lemniscate stroked fat in platform blue. */
const loop = () => tMe ??= canvasTex(256, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#1877f2'; g.lineWidth = 20; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  const a = 92, cx = 128, cy = 64;
  for (let i = 0; i <= 72; i++) {
    const t = i / 72 * PI * 2, d = 1 + Math.sin(t) ** 2;
    const x = cx + a * Math.cos(t) / d, y = cy + a * Math.sin(t) * Math.cos(t) / d * 1.05;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.closePath(); g.stroke();
}, { repeat: false, aniso: 4 });

/** Cook's laptop lid. */
export const LID = { map: lidLogo, w: 0.32, h: 0.32 };
/** The Microsoft men and Zuck fly their eras on a banner behind the seat (#153): Bill's is the waving 1992 flag on a
    stitched cream cloth, Satya's the flat modern grid on white, Zuck's the loop on white: same pole, different decade. */
export const BANNERS = {
  bill: { map: wavingFlag, w: 0.76, h: 0.57, top: 1.4 },
  satya: { map: flatGrid, w: 0.6, h: 0.6, top: 1.4, backing: 'cloth' },
  zuck: { map: loop, w: 0.84, h: 0.42, x: 0.48, top: 1.4, backing: 'cloth' },
};
/** The swirl on Demis's pendant, at p on its front. */
export function pendantFace(b, p) { b.add('white', torus(0.03, 0.006, 4, 16, PI * 1.4), { p, r: [-0.2, 0, 0] }); }
