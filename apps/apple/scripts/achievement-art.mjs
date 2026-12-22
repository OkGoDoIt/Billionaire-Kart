#!/usr/bin/env node
/* Draws the Game Center picture of every achievement from the game's own art: its 3D models, the painted items and cups,
   its colors, and its lettering. The App Store edition's files win wherever it has its own.
     apps/apple/AppStore/achievements/bk.ach.<id>.png   1024 x 1024, no transparency; Game Center shows the circle in it

   node tools/with-slot.mjs node apps/apple/scripts/achievement-art.mjs            all of them
   node tools/with-slot.mjs node apps/apple/scripts/achievement-art.mjs <id> …     only these
   --sheet           also achievements-sheet.jpg, every picture as Game Center shows it
   --styles          only styles.jpg: the same four in the three frames (STYLES) that were tried
   --port <n>        default 5257
   --out <folder>    write somewhere else

   A new achievement needs one entry in PICTURES: [family, () => [layers]]. A layer is a picture or a model with a place;
   the frame, the light, the outline, and the shadow are the same for all. This file is both halves: Node serves the repo
   and saves, and the page it opens loads the same file and draws. */
const APPLE = 'apps/apple/', SELF = `/${APPLE}scripts/achievement-art.mjs`;
const FOUR = ['races_100', 'perfectly_legal', 'cup_unicorn', 'rocket_start'];
const INK = '#12142b', PAPER = '#fffdf5', GOLD = '#ffd23c';

/* The color of each family: [light middle, deep edge]. */
const FAMILY = {
  racing: ['#5fd0ff', '#0a5fd6'],
  items: ['#ff8a96', '#c4123f'],
  cups: ['#b58bff', '#4a1fb8'],
  skill: ['#6ff5c0', '#07875f'],
  friends: ['#ffc25a', '#dc5208'],
};

if (typeof window === 'undefined') await node(); else window.draw = await page();

/* ------------------------------------------------ in the page ------------------------------------------------ */
async function page() {
  const THREE = await import('three');
  const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
  const B = await import('/src/models/build.js');
  const { box, sphere, cyl, torus, cone, tube, paint, plastic, MAT, ModelBuilder } = B;
  const { buildKart } = await import('/src/models/kart.js');
  const { buildItemBoxes } = await import('/src/models/items.js');
  await document.fonts.load('100px "Luckiest Guy"');

  /* ---- canvases ---- */
  const canvas = (w, h = w) => Object.assign(document.createElement('canvas'), { width: Math.ceil(w), height: Math.ceil(h) });
  /** The part of a canvas that has something in it. */
  const trim = c => {
    const { width: w, height: h } = c, d = c.getContext('2d').getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const t = canvas(x1 - x0 + 1, y1 - y0 + 1);
    t.getContext('2d').drawImage(c, -x0, -y0);
    return t;
  };
  const load = async src => { const i = new Image(); i.src = src; await i.decode(); const c = canvas(i.width, i.height); c.getContext('2d').drawImage(i, 0, 0); return c; };
  /** A painted item without its night-blue backdrop: everything blue that can be reached from the corners goes, then every loose sparkle.
      `holes`: how far down every blue pixel inside it goes too,
      where the backdrop shows through: 1 all the way, 0 nowhere (a ghost or a bomb has blue light of its own). `thin`: anything thinner than twice this is a sparkle stuck to it. */
  const cut = async (name, { holes = 1, thin = 5 } = {}) => {
    const c = await load(`/assets/items/${name}.webp`), g = c.getContext('2d'), w = c.width, n = w * w, im = g.getImageData(0, 0, w, w), d = im.data;
    const flood = (from, ok) => { const seen = new Uint8Array(n), q = from.filter(ok); for (const p of q) seen[p] = 1; while (q.length) { const p = q.pop(), x = p % w; for (const t of [x && p - 1, x < w - 1 && p + 1, p - w, p + w]) if (t > 0 && t < n && !seen[t] && ok(t)) { seen[t] = 1; q.push(t); } } return seen; };
    const night = p => d[p * 4] < 62 && d[p * 4 + 2] - d[p * 4] > 11, back = flood([0, w - 1, n - w, n - 1], night);
    for (let p = 0; p < n * holes; p++) if (d[p * 4 + 2] - d[p * 4] > 11) back[p] = 1;
    // shave the edge and grow it back: what was thin does not return
    const spread = (from, k) => { const to = from.slice(); for (let y = k; y < w - k; y++) for (let x = k; x < w - k; x++) if (from[y * w + x]) for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) if (i * i + j * j <= k * k) to[(y + j) * w + x + i] = 1; return to; };
    if (thin) { const core = spread(back, thin).map(v => 1 - v), full = spread(core, thin + 1); for (let p = 0; p < n; p++) if (!full[p]) back[p] = 1; }
    let best = null, size = 0; const done = new Uint8Array(n);
    for (let p = 0; p < n; p += 7) if (!back[p] && !done[p]) { const s = flood([p], t => !back[t]); let k = 0; for (let t = 0; t < n; t++) if (s[t]) { done[t] = 1; k++; } if (k > size) { size = k; best = s; } }
    for (let p = 0; p < n; p++) if (!best[p]) d[p * 4 + 3] = 0;
    g.putImageData(im, 0, 0);
    return trim(c);
  };
  const pic = async path => trim(await load(path));

  /* ---- 3D: the models of the game, lit like its showroom, on nothing ---- */
  const R = 1600, gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  gl.setSize(R, R); gl.toneMapping = THREE.NeutralToneMapping; gl.toneMappingExposure = 0.92;
  const scene = new THREE.Scene(); scene.environment = new THREE.PMREMGenerator(gl).fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.5;
  const key = new THREE.DirectionalLight(0xfff4e0, 2.3); key.position.set(-4, 7, 6);
  const rim = new THREE.DirectionalLight(0xbfe0ff, 1.7); rim.position.set(5, 3, -5);
  scene.add(key, rim, new THREE.HemisphereLight(0xffffff, 0x6a70a8, 0.55));
  /** A picture of a model, seen from `yaw` and `pitch` degrees and turned by `roll`. */
  const shot = (model, { yaw = 0, pitch = 0, roll = 0, fov = 24 } = {}) => {
    const holder = new THREE.Group(), rad = Math.PI / 180; holder.add(model); scene.add(holder);
    model.updateMatrixWorld(true);
    const ball = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
    const cam = new THREE.PerspectiveCamera(fov, 1, 0.01, 1e4), far = ball.radius / Math.sin(fov / 2 * rad) * 1.02;
    cam.position.set(Math.sin(yaw * rad) * Math.cos(pitch * rad), Math.sin(pitch * rad), Math.cos(yaw * rad) * Math.cos(pitch * rad)).multiplyScalar(far).add(ball.center);
    cam.lookAt(ball.center); cam.rotateZ(roll * rad);
    gl.render(scene, cam); scene.remove(holder);
    const c = canvas(R); c.getContext('2d').drawImage(gl.domElement, 0, 0);
    return trim(c);
  };
  const build = (mats, fn) => { const b = new ModelBuilder(); fn(b); return b.build(mats); };
  const red = paint(0xe3222c), white = paint(0xffffff), gold = paint(0xffb30f, { rough: 0.25, metal: 0.2, clear: 0.9 });
  const mesh = (geo, mat, p = [0, 0, 0]) => { const m = new THREE.Mesh(geo, mat); m.position.set(...p); return m; };
  const group = (...parts) => { const g = new THREE.Group(); g.add(...parts); return g; };
  /** The game's standard kart with nobody in it, on the icon's yellow rims. */
  const kart = (color = 0xe3222c, second = 0xffffff) => {
    const k = buildKart({ id: 'art', name: '', color, color2: second, look: { skin: 0, hair: 'short', hairColor: 0, outfit: 'tee', top: 0, accent: 0, kit: 'tee', kart: 'standard' } });
    k.driver.removeFromParent(); k.plate.removeFromParent();
    for (const w of k.wheels) w.children.slice(1).forEach((m, i) => { m.material = i ? MAT.steel : gold; });
    return k;
  };
  const wheel = () => { const w = kart().wheels[2]; w.removeFromParent(); return group(w); };
  const CAR = { yaw: -52, pitch: 16 };                                                   // a kart that drives to the right
  const car = (o = CAR, ...colors) => shot(kart(...colors).root, o);
  const ghostCar = o => { const k = kart(), m = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, emissive: 0x7fc4ff, emissiveIntensity: 0.35, roughness: 0.5 }); k.root.traverse(x => { if (x.isMesh) x.material = m; }); return shot(k.root, o); };   // the ghost of Time Trial: one pale color
  /** The start line's checker on a cloth in the wind. */
  const flag = () => {
    const t = new THREE.CanvasTexture(path(384, 256, (g, w, h) => { for (let i = 0; i < 24; i++) { g.fillStyle = (i + (i / 6 | 0)) % 2 ? '#1a1d36' : '#ffffff'; g.fillRect(i % 6 * 64, (i / 6 | 0) * 64, 64, 64); } }));
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const cloth = new THREE.PlaneGeometry(3, 2, 48, 24), v = cloth.attributes.position;
    for (let i = 0; i < v.count; i++) { const x = (v.getX(i) + 1.5) / 3; v.setZ(i, Math.sin(x * 6.6) * 0.3 * x ** 0.6); v.setY(i, v.getY(i) + Math.sin(x * 5.2 + 0.4) * 0.16 * x); }
    cloth.computeVertexNormals();
    return group(mesh(cloth, new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: 0.6 }), [1.56, 1, 0]), mesh(cyl(0.085, 0.085, 4.4, 20), gold, [0, -0.1, 0]), mesh(sphere(0.2), gold, [0, 2.16, 0]));
  };
  const puffs = (list, color) => build({ c: plastic(color, 0.85) }, b => { for (const [x, y, z, r] of list) b.add('c', sphere(r, 40, 28), { p: [x, y, z] }); });
  const cloud = (color = 0xffffff) => puffs([[-1.5, 0, 0, 0.75], [-0.6, 0.35, 0.1, 1.05], [0.55, 0.5, 0, 1.15], [1.55, 0.05, 0, 0.82], [0, -0.15, 0.4, 0.95], [-0.9, -0.2, 0.3, 0.7], [1, -0.2, 0.35, 0.75]], color);
  const crown = () => build({ gold, red, blue: paint(0x1f7bff), dark: paint(0xb3122a) }, b => {
    b.add('gold', cyl(1.12, 1.06, 0.5, 64, true), { p: [0, -0.5, 0] }); b.add('gold', torus(1.07, 0.1, 16, 64), { p: [0, -0.76, 0], r: [Math.PI / 2, 0, 0] }); b.add('gold', torus(1.13, 0.08, 16, 64), { p: [0, -0.24, 0], r: [Math.PI / 2, 0, 0] });
    b.add('dark', sphere(1.02, 40, 24), { p: [0, -0.35, 0], s: [1, 0.62, 1] });
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, at = (r, y) => ({ p: [Math.sin(a) * r, y, Math.cos(a) * r], r: [0, a, 0] });
      b.add('gold', cone(0.42, 1.05, 4), { ...at(1.17, 0.2), s: [1, 1, 0.28] }); b.add('gold', sphere(0.15), at(1.2, 0.8)); b.add(i % 2 ? 'blue' : 'red', sphere(0.15), { ...at(1.1, -0.5), s: [1, 1, 0.6] }); }
  });
  const stopwatch = () => {
    const face = new THREE.CanvasTexture(path(512, 512, g => { g.fillStyle = '#fffdf5'; g.fillRect(0, 0, 512, 512); g.translate(256, 256); g.fillStyle = '#ff4d6d'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 178, -Math.PI / 2, 0.35); g.fill();
      g.strokeStyle = INK; for (let i = 0; i < 12; i++) { g.lineWidth = i % 3 ? 12 : 24; g.beginPath(); g.moveTo(0, -236); g.lineTo(0, i % 3 ? -206 : -190); g.stroke(); g.rotate(Math.PI / 6); }
      g.rotate(0.35 + Math.PI / 2); g.lineWidth = 24; g.beginPath(); g.moveTo(0, 30); g.lineTo(0, -180); g.stroke(); g.fillStyle = INK; g.beginPath(); g.arc(0, 0, 32, 0, 7); g.fill(); }));
    face.colorSpace = THREE.SRGBColorSpace; face.anisotropy = 8;
    return group(build({ gold, red }, b => { const up = { r: [Math.PI / 2, 0, 0] };
      b.add('gold', cyl(1.2, 1.2, 0.5, 64), up); b.add('gold', torus(1.16, 0.17, 20, 80), { p: [0, 0, 0.22] }); b.add('gold', cyl(0.17, 0.17, 0.5, 24), { p: [0, 1.4, 0] }); b.add('red', cyl(0.34, 0.34, 0.3, 28), { p: [0, 1.76, 0] });
      for (const s of [1, -1]) b.add('red', cyl(0.17, 0.17, 0.34, 20), { p: [s * 0.95, 1.12, 0], r: [0, 0, -s * 0.7] }); }),
    mesh(new THREE.CircleGeometry(1.06, 64), new THREE.MeshStandardMaterial({ map: face, roughness: 0.5 }), [0, 0, 0.27]));
  };
  const globe = () => build({ sea: paint(0x0a62e6), line: plastic(0xffffff, 0.5) }, b => { b.add('sea', sphere(1, 64, 48)); const L = 0.032;
    for (let i = 0; i < 4; i++) b.add('line', torus(1, L, 10, 96), { r: [0, i * Math.PI / 4, 0] });
    for (const y of [-0.55, 0, 0.55]) b.add('line', torus(Math.sqrt(1 - y * y), L, 10, 96), { p: [0, y, 0], r: [Math.PI / 2, 0, 0] }); });
  /** A snail whose house is a kart's wheel. */
  const snail = () => { const w = wheel(); w.rotation.y = Math.PI / 2; w.scale.setScalar(2.5); w.position.set(-0.15, 1.12, 0);
    return group(w, build({ body: paint(0xff8a1f, { rough: 0.45 }), eye: MAT.white, dot: MAT.black }, b => {
      b.add('body', tube([[-1.9, 0.08, 0], [-1, 0.16, 0], [0.4, 0.18, 0], [1.2, 0.36, 0], [1.55, 1, 0], [1.75, 1.5, 0]], 0.3, 60, 24)); b.add('body', sphere(0.56), { p: [1.82, 1.6, 0] }); b.add('body', sphere(0.3), { p: [-1.9, 0.08, 0], s: [2.2, 1, 1] });
      for (const [x, z] of [[-0.34, 0.2], [0.34, -0.1]]) { b.add('body', tube([[1.82 + x * 0.4, 1.9, z], [1.84 + x * 0.8, 2.3, z], [1.84 + x, 2.6, z]], 0.085, 12, 12)); b.add('eye', sphere(0.29), { p: [1.84 + x, 2.78, z] }); b.add('dot', sphere(0.15), { p: [1.95 + x, 2.8, z + 0.19] }); }
    })); };
  const hook = () => build({ steel: plastic(0xe4ebf5, 0.2, 0.75) }, b => { b.add('steel', tube([[0, 3.2, 0], [0, 1.5, 0], [0, 0.5, 0], [0.25, -0.25, 0], [0.95, -0.55, 0], [1.6, -0.2, 0], [1.72, 0.45, 0]], 0.17, 90, 20)); b.add('steel', cone(0.34, 0.75, 20), { p: [1.72, 0.7, 0] }); b.add('steel', torus(0.36, 0.14, 14, 32), { p: [0, 3.55, 0] }); });
  /** The unicorn of Silicon Valley Circuit, from the side: white, gold horn, rainbow mane. */
  const unicorn = () => build({ white, gold, pink: paint(0xff9ccb), eye: MAT.black, c0: paint(0xff2f62), c1: paint(0xffb31a), c2: paint(0x19c98a), c3: paint(0x1f8bff), c4: paint(0x9b3cff) }, b => {
    b.add('white', tube([[-0.95, -2.1, 0], [-0.75, -1.2, 0], [-0.35, -0.3, 0], [0.05, 0.3, 0]], 0.78, 50, 32)); b.add('white', sphere(1, 48, 32), { p: [0.2, 0.5, 0], s: [1.05, 0.95, 0.85] });
    b.add('white', sphere(1, 48, 32), { p: [1.05, 0.05, 0], r: [0, 0, -0.5], s: [1.0, 0.64, 0.62] }); b.add('pink', sphere(1, 48, 32), { p: [1.6, -0.25, 0], r: [0, 0, -0.5], s: [0.56, 0.58, 0.6] });
    b.add('eye', sphere(0.17), { p: [0.72, 0.62, 0.72], s: [0.85, 1.25, 0.5] }); b.add('eye', sphere(0.08), { p: [1.86, -0.12, 0.46] });
    b.add('white', cone(0.3, 0.8, 24), { p: [-0.12, 1.55, 0.3], r: [0, 0, 0.2] }); b.add('gold', cone(0.27, 1.9, 32), { p: [1.02, 2.05, 0], r: [0, 0, -0.42] }); for (let i = 0; i < 4; i++) b.add('gold', torus(0.245 - i * 0.05, 0.05, 10, 32), { p: [0.8 + i * 0.145, 1.55 + i * 0.325, 0], r: [Math.PI / 2, 0.42, 0] });
    [[0.5, 1.45, 0.42], [-0.15, 1.35, 0.55], [-0.8, 0.95, 0.6], [-1.2, 0.25, 0.62], [-1.5, -0.5, 0.64], [-1.7, -1.3, 0.62], [-1.8, -2.05, 0.52]].forEach(([x, y, q], i) => b.add('c' + i % 5, sphere(q, 40, 28), { p: [x, y, 0.1], s: [1, 1, 0.9] }));
  });
  const bars = n => build({ c: paint(0xffc020) }, b => { for (let i = 0; i < n; i++) { const h = 0.7 + i * i * 0.34 + i * 0.25; b.add('c', box(0.9, h, 0.9, 0.08), { p: [i * 1.08, h / 2, 0] }); } });

  /* ---- drawn pieces, for light and smoke ---- */
  const path = (w, h, fn) => { const c = canvas(w, h), g = c.getContext('2d'); g.lineJoin = g.lineCap = 'round'; fn(g, w, h); return c; };
  /** A flame that points up: three shapes, hot inside. */
  const flame = (colors = ['#ff5a1f', '#ffa51f', '#fff1a0']) => path(600, 900, g => {
    colors.forEach((c, i) => { const s = 1 - i * 0.27; g.save(); g.translate(300, 880); g.scale(s, s * (1 - i * 0.06)); g.fillStyle = c; g.beginPath();
      g.moveTo(0, 0); g.bezierCurveTo(-330, -10, -330, -330, -190, -480); g.bezierCurveTo(-190, -390, -130, -370, -110, -400); g.bezierCurveTo(-150, -600, -20, -740, 50, -870);
      g.bezierCurveTo(40, -700, 140, -620, 150, -480); g.bezierCurveTo(180, -500, 200, -540, 200, -590); g.bezierCurveTo(320, -420, 330, -20, 0, 0); g.fill(); g.restore(); });
  });
  const text = (s, { fill = PAPER, size = 250 } = {}) => {
    const c = canvas(size * s.length * 0.8 + size, size * 1.5), g = c.getContext('2d');
    g.font = `${size}px "Luckiest Guy"`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.letterSpacing = `${size * 0.02}px`; g.fillStyle = fill; g.fillText(s, c.width / 2, c.height / 2);
    return trim(c);
  };

  /** Drift sparks: a hot dot with a four-point flare, as the game's particles draw them. */
  const glint = (color, hot = '#ffffff') => path(300, 300, g => { g.translate(150, 150); for (const [c, s] of [[color, 1], [hot, 0.55]]) { g.fillStyle = c; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = (i % 2 ? 38 : 148) * s; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); } });
  /** The hockey stick of every pitch deck, in the purple of a full drift. */
  const hockeyStick = () => path(700, 640, g => { for (const [c, w] of [['#a42bff', 92], ['#e08cff', 34]]) { g.strokeStyle = g.fillStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(60, 560); g.lineTo(330, 548); g.quadraticCurveTo(440, 540, 478, 420); g.lineTo(550, 190); g.stroke(); if (w > 50) { g.lineWidth = 30; g.beginPath(); g.moveTo(590, 30); g.lineTo(440, 190); g.lineTo(660, 250); g.closePath(); g.fill(); g.stroke(); } } });
  const round = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  const clipboard = () => path(620, 800, g => { g.fillStyle = '#b9651f'; round(g, 0, 60, 620, 740, 56); g.fillStyle = PAPER; round(g, 46, 130, 528, 624, 22); g.fillStyle = '#c9cede'; for (const [y, w] of [[230, 380], [290, 300]]) round(g, 100, y, w, 28, 14);
    g.fillStyle = '#8d96a6'; round(g, 165, 20, 290, 120, 30); g.fillStyle = '#dfe5ee'; round(g, 165, 20, 290, 84, 30); g.fillStyle = INK; g.beginPath(); g.arc(310, 58, 22, 0, 7); g.fill(); });
  const tick = () => path(560, 460, g => { for (const [c, w] of [['#12b76a', 124], ['#4be39a', 44]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(80, 240); g.lineTo(215, 375); g.lineTo(475, 85); g.stroke(); } });
  /** Four racers as the slices of a pie chart, one of them pulled out. */
  const pie = async ids => { const faces = await Promise.all(ids.map(id => load(`/assets/portraits/${id}.webp`)));
    return path(760, 760, g => faces.forEach((f, i) => { const sx = i % 2 ? 1 : -1, sy = i < 2 ? -1 : 1, gap = i === 1 ? 50 : 8; g.save(); g.translate(370 + sx * gap, 390 + sy * gap); g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 316, [Math.PI, -Math.PI / 2, Math.PI / 2, 0][i], [-Math.PI / 2, 0, Math.PI, Math.PI / 2][i]); g.closePath(); g.clip(); g.drawImage(f, 20, 0, 280, 280, sx < 0 ? -322 : -6, sy < 0 ? -322 : -6, 328, 328); g.restore(); })); };
  /** A picture broken in two along a crack. */
  const broken = c => [0, 1].map(side => { const h = canvas(c.width, c.height), g = h.getContext('2d'), m = c.width / 2, y = c.height; g.beginPath(); g.moveTo(side ? c.width : 0, 0); [[40, 0], [-34, 0.22], [36, 0.42], [-40, 0.62], [30, 0.8], [-10, 1]].forEach(([dx, t]) => g.lineTo(m + dx, t * y)); g.lineTo(side ? c.width : 0, y); g.clip(); g.drawImage(c, 0, 0); return trim(h); });
  const card = (color, suit) => path(420, 600, g => { g.fillStyle = PAPER; round(g, 0, 0, 420, 600, 46); g.strokeStyle = color; g.lineWidth = 16; g.beginPath(); g.roundRect(30, 30, 360, 540, 28); g.stroke(); const w = 300, h = w * suit.height / suit.width; g.drawImage(suit, 60, 300 - h / 2, w, h); });
  /** One screen, four players, four karts. */
  const tv = cars => path(900, 700, g => { g.fillStyle = '#39406a'; round(g, 300, 600, 300, 60, 10); round(g, 220, 640, 460, 60, 28); g.fillStyle = '#39406a'; round(g, 0, 0, 900, 620, 56);
    cars.forEach(([bg, c], i) => { const x = 34 + i % 2 * 421, y = 34 + (i >> 1) * 281; g.fillStyle = bg; round(g, x, y, 411, 271, 22); g.drawImage(c, x + 38, y + 30 + (200 - 335 * c.height / c.width) / 2, 335, 335 * c.height / c.width); }); });
  const rosette = () => path(640, 860, g => { g.fillStyle = '#c4123f'; for (const s of [1, -1]) { g.save(); g.translate(320, 420); g.rotate(s * 0.3); g.beginPath(); g.moveTo(-88, 0); g.lineTo(88, 0); g.lineTo(88, 420); g.lineTo(0, 350); g.lineTo(-88, 420); g.fill(); g.restore(); }
    g.translate(320, 320); g.fillStyle = '#ff4d6d'; for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; g.beginPath(); g.arc(Math.cos(a) * 252, Math.sin(a) * 252, 62, 0, 7); g.fill(); } g.beginPath(); g.arc(0, 0, 262, 0, 7); g.fill(); g.fillStyle = GOLD; g.beginPath(); g.arc(0, 0, 226, 0, 7); g.fill(); g.fillStyle = PAPER; g.beginPath(); g.arc(0, 0, 186, 0, 7); g.fill(); });

  /* ---- the pictures. A layer: [canvas, x, y, width, { rot, line, flip, alpha }], from the middle, in the pixels of the picture ---- */
  const number = (s, w, y = 250) => [text(s, { fill: GOLD }), 0, y, w, { line: 22 }];
  const cup = name => pic(`/assets/ui/${name}.webp`);
  const PICTURES = {
    first_race: ['racing', async () => [[shot(flag(), { yaw: -14, pitch: 6 }), 20, 10, 470, { rot: 8 }]]],
    first_win: ['racing', async () => [[rosette(), 0, 14, 560, {}], [text('1', { fill: INK }), -4, -96, 130, { line: 0 }]]],
    wins_25: ['racing', async () => [[await cut('golden'), 0, -62, 520, {}], number('25', 300)]],
    races_100: ['racing', async () => [[flame(), 0, -80, 480, {}], [shot(wheel(), { yaw: 68, pitch: 8 }), 0, 66, 316, {}], number('100', 390, 252)]],
    coins_1000: ['racing', async () => { const c = await pic('/assets/items/coin.webp'); return [[c, -196, -30, 270, { rot: -14 }], [c, 196, -30, 270, { rot: 12 }], [c, -100, -200, 270, { rot: -6 }], [c, 100, -200, 270, { rot: 8 }], [c, 0, -10, 330, { rot: -6 }], number('1,000', 520, 226)]; }],
    long_term_thinking: ['racing', async () => [[shot(snail(), { yaw: 14, pitch: 8 }), 0, 0, 690, {}]]],
    diversified: ['racing', async () => [[await pie(['bezos', 'holmes', 'dario', 'ellison']), 0, 0, 790, {}]]],

    takeovers_100: ['items', async () => [[await cut('bomb', { holes: 0.29 }), 20, -60, 500, {}], number('100', 390)]],
    lawsuits_100: ['items', async () => [[await cut('green'), 0, -50, 660, { rot: -14 }], number('100', 390)]],
    case_dismissed: ['items', async () => { const [l, r] = broken(await cut('blue')); return [[glint(GOLD), 0, 0, 640, {}], [l, -166, 10, 300, { rot: -16 }], [r, 166, 10, 290, { rot: 16 }]]; }],
    perfectly_legal: ['items', async () => [[await cut('boo', { holes: 0 }), -50, -30, 560, {}], [shot(buildItemBoxes(1), { yaw: 28, pitch: 18 }), 146, 160, 350, {}]]],
    too_big_to_fail: ['items', async () => { const k = kart(0x1f8bff); k.root.scale.y = 0.24; return [[shot(k.root, { yaw: -52, pitch: 24 }), 0, 220, 590, {}], [await cut('bailout'), 0, -80, 530, {}]]; }],
    spin_doctor: ['items', async () => { const s = await cut('star'); return [[await cut('horn', { thin: 0 }), 0, 80, 560, {}], [s, -240, -210, 190, { rot: -20 }], [s, 0, -290, 210, {}], [s, 240, -210, 190, { rot: 20 }]]; }],

    cup_seed: ['cups', async () => [[await cup('cup-seed'), 0, 0, 600, {}]]],
    cup_unicorn: ['cups', async () => [[await cup('cup-unicorn'), -20, 0, 540, {}]]],
    cup_offshore: ['cups', async () => [[await cup('cup-globe'), 0, 0, 620, {}]]],
    three_stars: ['cups', async () => { const s = await cut('star'); return [[s, -210, 90, 330, { rot: -14 }], [s, 210, 90, 330, { rot: 14 }], [s, 0, -90, 430, {}]]; }],
    cups_200: ['cups', async () => { const t = await cup('trophy-gold'); return [[t, -190, -40, 310, { rot: -8 }], [t, 190, -40, 310, { rot: 8 }], [t, 0, -80, 400, {}], number('200cc', 520, 220)]; }],

    trial_every_track: ['skill', async () => [[shot(stopwatch(), { yaw: -16, pitch: 8 }), 0, -10, 580, { rot: 8 }]]],
    beat_ghost: ['skill', async () => [[ghostCar(CAR), -110, -130, 440, { alpha: 0.88 }], [car(), 60, 100, 560, {}]]],
    rocket_start: ['skill', async () => [[flame(), -196, 186, 190, { rot: 234 }], [car(), 46, -36, 560, { rot: -36 }]]],
    stalled: ['skill', async () => [[shot(cloud(0x343a52)), 120, -230, 360, {}], [shot(cloud(0x4c536e)), -90, -150, 330, {}], [shot(cloud(0x707893)), 70, -50, 250, {}], [shot(kart().root, { yaw: 8, pitch: 20 }), 0, 130, 520, {}]]],
    purple_sparks: ['skill', async () => [[hockeyStick(), 60, -20, 620, {}], [shot(wheel(), { yaw: 62, pitch: 8 }), -230, 160, 240, {}], [glint('#b83cff'), 60, 240, 210, {}], [glint('#b83cff'), -60, 20, 180, {}], [glint('#b83cff'), 270, 160, 160, {}]]],
    clean_audit: ['skill', async () => [[clipboard(), -20, 0, 480, { rot: -6 }], [tick(), 50, 90, 480, {}]]],
    monopoly: ['skill', async () => [[shot(crown(), { pitch: 14, yaw: 0 }), 0, 0, 640, {}]]],
    hypergrowth: ['skill', async () => [[shot(bars(4), { yaw: -22, pitch: 12 }), -10, 80, 490, {}], [car(), 70, -170, 380, { rot: -22 }]]],
    cloud_native: ['skill', async () => [[car(), 10, -110, 540, { rot: -16 }], [shot(cloud()), 0, 170, 600, {}]]],
    strategic_review: ['skill', async () => [[car({ yaw: -70, pitch: 20 }), 30, 130, 600, { rot: -60 }], [shot(hook()), -10, -120, 280, {}]]],

    going_public: ['friends', async () => [[shot(flag(), { yaw: -14, pitch: 6 }), 100, -150, 330, { rot: 10 }], [shot(globe(), { pitch: 18, yaw: 20 }), -20, 100, 480, {}]]],
    board_meeting: ['friends', async () => [[tv([['#ffe07a', car()], ['#ff9db0', car(CAR, 0x1f8bff)], ['#9fdcff', car(CAR, 0xffc020, 0x12142b)], ['#93f0cb', car(CAR, 0x7c3cff)]]), 0, 0, 640, {}]]],
    challenge_beaten: ['friends', async () => [[card('#0a5fd6', await pic('/assets/items/coin.webp')), -214, 46, 270, { rot: -24 }], [card('#12142b', shot(flag(), { yaw: -14, pitch: 6 })), 214, 46, 270, { rot: 24 }], [card('#c4123f', await cut('star')), 0, -6, 290, {}]]],
    unicorn_status: ['friends', async () => [[shot(unicorn(), { yaw: 16, pitch: 4 }), 0, 0, 560, {}]]],
  };

  /* ---- the frames that were tried ---- */
  const disc = (g, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); };
  const radial = (g, stops, r, x = 0, y = 0) => { const f = g.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([at, c]) => f.addColorStop(at, c)); return f; };
  const rays = (g, r, n, color) => { g.fillStyle = color; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + 0.06, b = a + Math.PI / n * (i % 2 ? 0.75 : 1.15); g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, a, b); g.fill(); } };
  const STYLES = {
    slot: (g, [lite, deep]) => {                        // the item slot of the race screen
      g.fillStyle = '#0b0d20'; g.fillRect(-512, -512, 1024, 1024);
      disc(g, 482, lite); disc(g, 440, '#0b0d20');
      disc(g, 422, radial(g, [[0, lite], [0.5, deep], [1, '#171a36']], 470));
    },
    burst: (g, [lite, deep]) => {                       // the app icon's sky and speed rays, in a sticker's white edge
      g.fillStyle = INK; g.fillRect(-512, -512, 1024, 1024);
      disc(g, 488, PAPER); disc(g, 444, INK);
      g.save(); g.beginPath(); g.arc(0, 0, 428, 0, 7); g.clip();
      disc(g, 430, radial(g, [[0, lite], [1, deep]], 450)); rays(g, 430, 16, 'rgba(255,255,255,0.13)');
      g.restore();
    },
    coin: (g, [lite, deep]) => {                        // the game's coin, with the family's color as enamel
      g.fillStyle = '#7a3d00'; g.fillRect(-512, -512, 1024, 1024);
      const metal = g.createLinearGradient(-340, -400, 340, 400); [[0, '#fff3a6'], [0.3, '#ffcf3a'], [0.62, '#f09a0c'], [1, '#ffd861']].forEach(s => metal.addColorStop(...s));
      disc(g, 490, metal);
      g.strokeStyle = 'rgba(122,61,0,0.45)'; g.lineWidth = 7; for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * 462, Math.sin(a) * 462); g.lineTo(Math.cos(a) * 488, Math.sin(a) * 488); g.stroke(); }
      disc(g, 424, '#8a4700'); disc(g, 414, deep);
      g.save(); g.beginPath(); g.arc(0, 0, 414, 0, 7); g.clip(); disc(g, 440, radial(g, [[0, lite], [1, deep]], 450, 0, 60)); g.restore();
    },
  };
  const STYLE = 'burst', FIT = 388;   // the radius of every symbol; the frame begins at 428

  /** One picture, drawn at twice its size. */
  return async (id, { style = STYLE, size = 1024 } = {}) => {
    if (!PICTURES[id]) throw new Error(`no picture for the achievement "${id}": add one to PICTURES`);
    const [family, layers] = PICTURES[id], Z = 2, S = 1024 * Z, art = canvas(S), a = art.getContext('2d');
    a.imageSmoothingQuality = 'high';
    for (const [src, x, y, w, { rot = 0, line = 13, flip = false, alpha = 1 } = {}] of await layers()) {
      // the piece on a canvas of its own, then its outline in ink: its own shape, stamped all around
      const one = canvas(S), g = one.getContext('2d'), h = w * src.height / src.width;
      g.imageSmoothingQuality = 'high'; g.translate(S / 2 + x * Z, S / 2 + y * Z); g.rotate(rot * Math.PI / 180); g.scale(flip ? -Z : Z, Z); g.drawImage(src, -w / 2, -h / 2, w, h);
      if (line) {
        const ink = canvas(S), k = ink.getContext('2d'); k.drawImage(one, 0, 0); k.globalCompositeOperation = 'source-in'; k.fillStyle = INK; k.fillRect(0, 0, S, S);
        for (let i = 0; i < 40; i++) { const t = i / 40 * Math.PI * 2; a.drawImage(ink, Math.cos(t) * line * Z, Math.sin(t) * line * Z); }
      }
      a.globalAlpha = alpha; a.drawImage(one, 0, 0); a.globalAlpha = 1;
    }
    // every symbol is centred and sized by the smallest circle around it, so none is off centre and none reaches the frame
    const d = a.getImageData(0, 0, S, S).data, edge = []; let cx = S / 2, cy = S / 2, r = 0;
    for (let y = 0; y < S; y += 2) { let x0 = -1, x1 = 0; for (let x = 0; x < S; x += 2) if (d[(y * S + x) * 4 + 3] > 40) { if (x0 < 0) x0 = x; x1 = x; } if (x0 >= 0) edge.push([x0, y], [x1, y]); }
    for (let i = 1; i <= 600; i++) { let far = null; r = 0; for (const p of edge) { const t = Math.hypot(p[0] - cx, p[1] - cy); if (t > r) { r = t; far = p; } } cx += (far[0] - cx) / (i + 1); cy += (far[1] - cy) / (i + 1); }
    const fit = Math.min(FIT * Z / r, 1.25), place = (g, c, down = 0) => g.drawImage(c, -cx / Z * fit, -cy / Z * fit + down, 1024 * fit, 1024 * fit);
    const big = canvas(S), g = big.getContext('2d'); g.scale(Z, Z); g.translate(512, 512); STYLES[style](g, FAMILY[family]);
    const shade = canvas(S), s = shade.getContext('2d'); s.drawImage(art, 0, 0); s.globalCompositeOperation = 'source-in'; s.fillStyle = 'rgba(8,10,34,0.42)'; s.fillRect(0, 0, S, S);
    g.save(); g.beginPath(); g.arc(0, 0, 414, 0, 7); g.clip(); place(g, shade, 18); g.restore();
    place(g, art);
    const out = canvas(size), o = out.getContext('2d', { alpha: false }); o.imageSmoothingQuality = 'high'; o.drawImage(big, 0, 0, size, size);
    return { png: out.toDataURL('image/png'), scale: fit.toFixed(2) };
  };
}

/* ------------------------------------------------ in Node ------------------------------------------------ */
async function node() {
  const { createServer } = await import('node:http');
  const { readFile, mkdir } = await import('node:fs/promises');
  const { extname, join, normalize, resolve, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
  const { launchBrowser } = await import(join(REPO, 'tools/browser.mjs'));
  const { ACHIEVEMENTS } = await import(join(REPO, 'src/content/achievements.js'));
  const achievementId = id => `bk.ach.${id}`;   // as in gamekit.mjs, which writes its files when it is imported
  const args = process.argv.slice(2), take = (f, d) => { const i = args.indexOf(f); return i < 0 ? d : args.splice(i, 2)[1]; }, has = f => { const i = args.indexOf(f); return i >= 0 && !!args.splice(i, 1); };
  const port = +take('--port', 5257), OUT = resolve(take('--out', join(REPO, APPLE, 'AppStore/achievements'))), sheet = has('--sheet'), styles = has('--styles');
  const ids = args.length ? args : ACHIEVEMENTS.map(a => a.id), name = Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, a.name]));

  const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };
  const HTML = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>@font-face { font-family: "Luckiest Guy"; src: url(/assets/fonts/luckiestguy-latin.woff2); } @font-face { font-family: "Fredoka"; font-weight: 300 700; src: url(/assets/fonts/fredoka-latin.woff2); }</style>
<script type="importmap">{ "imports": { "three": "/vendor/three/build/three.module.js", "three/addons/": "/vendor/three/addons/" } }</script><script type="module" src="${SELF}"></script>`;
  const server = createServer(async (req, res) => {
    const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (p === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(HTML); }
    for (const root of ['editions/store/files', '.']) try { const d = await readFile(join(REPO, root, p)); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); return res.end(d); } catch { /* the edition has no file of its own */ }
    res.writeHead(404); res.end();
  });
  await new Promise((ok, no) => server.on('error', no).listen(port, '127.0.0.1', ok));
  const browser = await launchBrowser();
  try {
    await mkdir(OUT, { recursive: true });
    const tab = await browser.newPage({ viewport: { width: 2000, height: 1000 } });
    tab.on('pageerror', e => console.error('page:', e.message)); tab.on('console', m => m.type() === 'error' && console.error('page:', m.text()));
    await tab.goto(`http://127.0.0.1:${port}/`); await tab.waitForFunction('window.draw', null, { timeout: 60000 });
    const draw = (id, o) => tab.evaluate(([id, o]) => window.draw(id, o), [id, o]);
    /** A page of circles with a line of text under each, saved as a JPEG 2000 px wide at most. */
    const circles = async (file, cells, across, px) => {
      const view = await browser.newPage({ viewport: { width: across * (px + 30) + 40, height: 400 } });
      await view.goto(`http://127.0.0.1:${port}/`);
      await view.evaluate(([cells, across, px]) => { document.body.style.cssText = `margin:0;padding:20px;background:#eef0f6;font:600 17px/1.2 Fredoka;color:#12142b;display:grid;grid-template-columns:repeat(${across},1fr);gap:22px 10px;text-align:center`;
        document.body.innerHTML = cells.map(c => `<div><img src="${c.png}" style="width:${px}px;height:${px}px;border-radius:50%;display:block;margin:0 auto 8px"><div style="display:flex;align-items:center;justify-content:center;gap:10px"><img src="${c.png}" style="width:60px;height:60px;border-radius:50%;flex:none"><span>${c.text}</span></div></div>`).join(''); }, [cells, across, px]);
      await view.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode())]));
      await view.screenshot({ path: join(OUT, file), type: 'jpeg', quality: 90, fullPage: true }); await view.close(); console.log(`wrote ${file}`);
    };
    if (styles) {
      const cells = [];
      for (const [style, title] of [['slot', 'A. Item slot'], ['burst', 'B. Burst'], ['coin', 'C. Coin']]) for (const id of FOUR) cells.push({ png: (await draw(id, { style, size: 720 })).png, text: `${title}<br>${name[id]}` });
      await circles('styles.jpg', cells, 4, 360);
    } else {
      const cells = [], plain = await browser.newPage({ viewport: { width: 1024, height: 1024 } });   // a screenshot has no alpha channel, a canvas always does
      for (const id of ids) {
        const { png, scale } = await draw(id);
        await plain.setContent(`<body style="margin:0"><img src="${png}" style="display:block">`); await plain.evaluate(() => document.images[0].decode());
        await plain.screenshot({ path: join(OUT, `${achievementId(id)}.png`) });
        cells.push({ png, text: name[id] });
        console.log(`${achievementId(id)}.png  symbol x ${scale}`);
      }
      if (sheet) await circles('achievements-sheet.jpg', cells, 8, 200);
    }
  } finally { await browser.close(); server.close(); }
}
