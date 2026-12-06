/* Rooftop maintenance Easter eggs (#412): three small service-fixture jokes.
   Each is built to be caught on a different lap: bold silhouette first,
   one short line of text, and a prop detail that rewards a second look.
   Lineup per the owner's steer on #412 and the lead's review pass: the
   battery-parole cage and the power-button calibration crew on the
   CP51-53 stretch, and the trash-can Mac Pro moved up-roof to CP42.15. */
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { canvasTex, fitText } from '../render/textures.js';
import { ModelBuilder, box, cyl, glow, plastic, sphere, torus, tube } from './build.js';

const materials = {
  case: plastic(0xf8f7ee, 0.47), metal: plastic(0xb8bdc1, 0.34, 0.54),
  dark: plastic(0x192b3c, 0.59), rail: plastic(0x526c7e, 0.57),
  cells: plastic(0x263c71, 0.32, 0.34), peach: plastic(0xffa774, 0.69),
  gloss: plastic(0x0e0f12, 0.27, 0.55), paper: plastic(0xf2f0e9, 0.95),
  green: glow(0xa7e83a, 1.04), cyan: glow(0x36dcee, 1.08),
  warm: glow(0xffc56b, 1.12), red: glow(0xff355d, 1.1),
};
const font = '"Arial Black", Fredoka, Arial, sans-serif';

function solid(builder) {
  return builder.build(materials, { cast: false });
}

function block(builder, material, dimensions, p, bevel = 0.1, r) {
  builder.add(material, box(...dimensions, bevel, 1), { p, r });
}

function ball(builder, material, p, s) {
  builder.add(material, sphere(1, 14, 9), { p, s });
}

function label(group, title, sub, [x, y, z], width, height, accent) {
  const texHeight = Math.round(1024 * height / width);
  const texture = canvasTex(1024, texHeight, (g, w, h) => {
    g.fillStyle = '#132032';
    g.fillRect(0, 0, w, h);
    g.fillStyle = accent;
    g.fillRect(0, 0, w, h * 0.055);
    fitText(g, title, w / 2, h * (sub ? 0.35 : 0.53), w - 60, h * 0.57, h * 0.5, font);
    if (sub) fitText(g, sub, w / 2, h * 0.77, w - 60, h * 0.32, h * 0.31, font, { fill: accent });
  }, { repeat: false });
  const face = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: texture, toneMapped: false }));
  face.name = title;
  face.position.set(x, y, z);
  group.add(face);
}

/* A headline long enough that one line would shrink it: fitText's two-line
   mode keeps both lines at one size, so the whole sentence stays big. */
function headline(group, text, [x, y, z], width, height, accent) {
  const texHeight = Math.round(1024 * height / width);
  const texture = canvasTex(1024, texHeight, (g, w, h) => {
    g.fillStyle = '#132032';
    g.fillRect(0, 0, w, h);
    g.fillStyle = accent;
    g.fillRect(0, 0, w, h * 0.05);
    fitText(g, text, w / 2, h * 0.54, w - 60, h * 0.86, h * 0.52, font, { lines: 2 });
  }, { repeat: false });
  const face = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: texture, toneMapped: false }));
  face.name = text;
  face.position.set(x, y, z);
  group.add(face);
}

/* A small bright badge worn on a prop — here, the parolee's number. */
function badge(group, text, [x, y, z], width, height, accent, r) {
  const texHeight = Math.round(256 * height / width);
  const texture = canvasTex(256, texHeight, (g, w, h) => {
    g.fillStyle = '#132032';
    g.fillRect(0, 0, w, h);
    fitText(g, text, w / 2, h * 0.54, w - 16, h * 0.8, h * 0.72, font, { fill: accent });
  }, { repeat: false });
  const face = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: texture, toneMapped: false }));
  face.name = text;
  face.position.set(x, y, z);
  if (r) face.rotation.set(r[0], r[1], r[2]);
  group.add(face);
}

function display(builder, x, y, z, width, height) {
  block(builder, 'dark', [width + 0.15, height + 0.15, 0.24], [x, y, z - 0.14], 0.14);
}

function pedestal(builder, width, depth) {
  block(builder, 'rail', [width, 0.44, depth], [0, 0.22, 0], 0.18);
  block(builder, 'case', [width - 0.23, 0.12, depth - 0.2], [0, 0.48, 0], 0.05);
}

/* The battery cage: worn batteries locked behind bars until their health
   drops under Apple's 80% service line — then they're paroled. The floor
   slab has a real hatch cut in it, and this year's parolee (79%, and
   proud of it) is halfway out through the hole. */
function batteryCage() {
  const b = new ModelBuilder();
  pedestal(b, 9.6, 4.8);
  // Cage legs and floor, high enough for the underside to be the story.
  for (const x of [-1.9, 1.9]) for (const z of [-1.1, 1.1]) {
    block(b, 'metal', [0.22, 1.25, 0.22], [x, 1.16, z], 0.05);
  }
  // The floor slab, built as four pieces around an actual hatch opening
  // (x -0.28..1.72, z -0.8..0.6) instead of one solid plate.
  block(b, 'metal', [2.02, 0.18, 3.0], [-1.29, 1.82, 0], 0.06);
  block(b, 'metal', [0.58, 0.18, 3.0], [2.01, 1.82, 0], 0.06);
  block(b, 'metal', [2.0, 0.18, 0.7], [0.72, 1.82, -1.15], 0.06);
  block(b, 'metal', [2.0, 0.18, 0.9], [0.72, 1.82, 1.05], 0.06);
  // Corner posts, top frame and roof plate.
  for (const x of [-2.2, 2.2]) for (const z of [-1.4, 1.4]) {
    block(b, 'dark', [0.17, 2.2, 0.17], [x, 2.95, z], 0.04);
  }
  block(b, 'dark', [4.7, 0.17, 3.1], [0, 4.1, 0], 0.05);
  block(b, 'metal', [4.85, 0.13, 3.25], [0, 4.26, 0], 0.05);
  // Bars: front and back every ~0.55 m, sides every ~0.7 m.
  for (let i = -3; i <= 3; i++) {
    if (i === -3 || i === 3) continue;
    for (const z of [-1.4, 1.4]) block(b, 'metal', [0.07, 2.05, 0.07], [i * 0.63, 2.95, z], 0.02);
  }
  for (const x of [-2.2, 2.2]) for (const z of [-0.7, 0, 0.7]) {
    block(b, 'metal', [0.07, 2.05, 0.07], [x, 2.95, z], 0.02);
  }
  // The prisoners: a battery slab with charge bars, a phone leaning on it.
  block(b, 'dark', [1.5, 1.7, 0.5], [0.72, 2.78, -0.2], 0.09);
  for (let i = 0; i < 3; i++) block(b, 'green', [0.95, 0.16, 0.05], [0.72, 2.25 + i * 0.42, 0.07], 0.02);
  block(b, 'case', [0.88, 1.72, 0.13], [-1.05, 2.76, 0.25], 0.06, [0, 0, 0.13]);
  block(b, 'dark', [0.74, 1.5, 0.04], [-1.08, 2.78, 0.33], 0.03, [0, 0, 0.13]);
  // The cut-out hatch door itself, swung down from the hole's front edge.
  block(b, 'metal', [2.0, 0.09, 1.4], [0.72, 1.28, 0.95], 0.03, [-0.95, 0, 0]);
  block(b, 'dark', [0.5, 0.07, 0.12], [0.72, 0.92, 1.52], 0.03, [-0.95, 0, 0]);
  // The parolee: a big bright battery halfway through the hatch, tilted
  // up into the daylight, wearing its number where the road can read it.
  block(b, 'case', [1.7, 1.45, 0.6], [0.72, 1.95, -0.1], 0.09, [-0.28, 0, 0.06]);
  for (let i = 0; i < 3; i++) block(b, 'green', [1.3, 0.2, 0.06], [0.72, 1.62 + i * 0.38, 0.24], 0.02, [-0.28, 0, 0.06]);
  // Sign board on tall posts over the front, sized so the title stands
  // ~0.85 m tall: inside the sight gate's checked set, not under it.
  for (const x of [-4.55, 4.55]) block(b, 'rail', [0.2, 5.2, 0.2], [x, 3.1, 1.5], 0.05);
  display(b, 0, 5.78, 1.5, 10.6, 2.3);
  const group = solid(b);
  label(group, 'PAROLE BELOW 80%', 'TIME SERVED', [0, 5.78, 1.5], 10.6, 2.3, '#a7e83a');
  badge(group, '79%', [0.72, 2.02, 0.27], 1.15, 0.78, '#a7e83a', [-0.28, 0, 0.06]);
  return group;
}

/* The solar power button: a tilted panel on a service frame, and underneath
   its low edge — where else — the power button, glowing amber while two
   technicians calibrate it. One kneels and reaches under; the other holds
   the tablet and points, which is the whole job. */
function powerButton() {
  const b = new ModelBuilder();
  pedestal(b, 9.6, 4.8);
  // Panel frame: two A-legs and a crossbeam, panel tilted over them.
  for (const x of [-2.6, 2.6]) {
    block(b, 'rail', [0.24, 3.3, 0.24], [x + 0.7, 2.05, -1.55], 0.06, [0.5, 0, 0]);
    block(b, 'rail', [0.24, 1.7, 0.24], [x + 0.7, 1.3, 0.62], 0.06, [-0.42, 0, 0]);
  }
  block(b, 'rail', [5.9, 0.26, 0.26], [0.7, 3.32, -1.98], 0.06);
  // The panel itself, low edge tipped toward the road so the racers see
  // the underside — and the button mounted under it — as they approach.
  const tilt = -0.52;
  block(b, 'metal', [6.6, 0.18, 3.9], [0.7, 2.62, -0.62], 0.08, [tilt, 0, 0]);
  block(b, 'cells', [6.25, 0.1, 3.55], [0.7, 2.74, -0.62], 0.05, [tilt, 0, 0]);
  for (const gx of [-2.08, 0, 2.08]) block(b, 'rail', [0.05, 0.05, 3.5], [0.7 + gx, 2.83, -0.62], 0.01, [tilt, 0, 0]);
  for (const gz of [-1.18, 0, 1.18]) block(b, 'rail', [6.2, 0.05, 0.05], [0.7, 2.83, -0.62 + gz], 0.01, [tilt, 0, 0]);
  // Technician one: kneeling at the low edge, arm reaching underneath.
  block(b, 'dark', [0.52, 0.62, 0.9], [-1.15, 0.85, 1.28], 0.1, [0.35, 0, 0]);       // folded legs
  block(b, 'case', [0.62, 0.95, 0.4], [-1.15, 1.5, 1.05], 0.12, [0.3, 0, 0]);        // coat torso, leaning in
  ball(b, 'peach', [-1.15, 2.14, 0.86], [0.27, 0.3, 0.27]);                          // head
  block(b, 'case', [0.16, 0.16, 0.85], [-0.92, 1.62, 0.5], 0.06, [0.75, 0, -0.3]);   // arm reaching under
  // Technician two: standing, tablet up, pointing at the button.
  for (const x of [-0.18, 0.18]) block(b, 'dark', [0.2, 0.85, 0.24], [1.95 + x, 0.96, 0.95], 0.07);
  block(b, 'case', [0.66, 0.95, 0.4], [1.95, 1.86, 0.95], 0.12);
  ball(b, 'peach', [1.95, 2.62, 0.95], [0.27, 0.3, 0.27]);
  block(b, 'case', [0.16, 0.8, 0.16], [1.58, 1.95, 0.8], 0.06, [0.5, 0, 0.35]);      // arm holding the tablet up
  block(b, 'dark', [0.5, 0.68, 0.07], [1.38, 2.3, 0.55], 0.03, [0.5, 0.25, 0]);      // the tablet
  block(b, 'case', [0.16, 0.16, 0.8], [2.3, 1.95, 0.55], 0.06, [0.85, 0, -0.25]);    // arm pointing under the panel
  // Open tool case on the deck, cable snaking from it to the panel.
  block(b, 'red', [1.15, 0.3, 0.75], [3.35, 0.69, 1.7], 0.08);
  block(b, 'red', [1.15, 0.75, 0.12], [3.35, 1.05, 1.36], 0.06, [-0.5, 0, 0]);
  block(b, 'dark', [0.95, 0.08, 0.55], [3.35, 0.86, 1.68], 0.03);
  b.add('dark', tube([[-0.2, 0.62, 1.35], [0.9, 0.58, 1.75], [2.2, 0.6, 1.85], [3.0, 0.68, 1.78]], 0.055, 12, 6));
  // The button's bracket: a mounting rail under the panel's low edge and
  // two struts down to the plate, so the button visibly hangs off the
  // panel instead of floating near it.
  block(b, 'dark', [1.9, 0.12, 0.3], [0.1, 2.08, 0.4], 0.04, [0.52, 0, 0]);
  for (const x of [-0.55, 0.75]) block(b, 'metal', [0.13, 0.6, 0.13], [x, 1.95, 0.45], 0.04, [0.3, 0, 0]);
  // Gantry board on tall front posts, above the sightline to the crew so
  // the panel and both technicians stay visible underneath it. The
  // headline runs two lines at full size — one line would shrink it —
  // on a 13.4x3.0 m board, so the read clears the 20 m bar with margin.
  for (const x of [-6.45, 6.45]) block(b, 'rail', [0.2, 5.7, 0.2], [x, 3.34, 1.6], 0.05);
  display(b, 0, 4.68, 1.6, 13.4, 3.0);
  const group = solid(b);
  headline(group, 'PLEASE TURN THE ROOF OVER', [0, 4.68, 1.6], 13.4, 3.0, '#ffc56b');

  // The button itself: a glowing amber power symbol, ring oversized and
  // the plate raised on its bracket so the symbol clears the roof rail
  // from the kart, throbbing gently while the calibration runs.
  const btn = new ModelBuilder();
  block(btn, 'dark', [1.9, 0.14, 1.9], [0, 0, 0], 0.05);
  btn.add('warm', torus(0.66, 0.12, 8, 28, Math.PI * 1.5), { p: [0, -0.12, 0], r: [Math.PI / 2, 0, Math.PI * 0.75] });
  block(btn, 'warm', [0.2, 0.74, 0.2], [0, -0.12, -0.44], 0.04);
  const buttonPlate = solid(btn);
  buttonPlate.position.set(0.1, 1.74, 1.0);
  buttonPlate.rotation.x = 0.58;
  group.add(buttonPlate);
  group.userData.animate = time => {
    const pulse = 1 + 0.07 * Math.sin(time * 2.6);
    buttonPlate.scale.set(pulse, 1, pulse);
  };
  return group;
}

/* The 2013 Mac Pro, retired to roof duty as an actual trash can, parked
   up-roof at CP42.15 away from the Pocket boards. One crumpled paper
   ball made it in. The others tell the usual story. */
function trashCanPro() {
  const b = new ModelBuilder();
  pedestal(b, 9.0, 4.6);
  // A tall service stand, so the cylinder towers over its own name board.
  b.add('metal', cyl(1.55, 1.78, 1.5, 28), { p: [0, 1.29, -0.3] });
  // The cylinder itself, with its recessed top vent.
  b.add('gloss', cyl(1.4, 1.4, 2.55, 36), { p: [0, 3.32, -0.3] });
  b.add('gloss', torus(1.4, 0.09, 8, 36), { p: [0, 4.52, -0.3], r: [Math.PI / 2, 0, 0] });
  b.add('dark', cyl(1.02, 1.02, 0.07, 28), { p: [0, 4.57, -0.3] });
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    block(b, 'metal', [0.11, 0.05, 0.62], [Math.sin(a) * 0.68, 4.62, -0.3 + Math.cos(a) * 0.68], 0.02, [0, a, 0]);
  }
  b.add('cyan', torus(1.13, 0.035, 6, 32), { p: [0, 4.48, -0.3], r: [Math.PI / 2, 0, 0] });
  // Crumpled paper: one in, two on the deck where they landed.
  ball(b, 'paper', [0.55, 4.72, -0.05], [0.34, 0.29, 0.31]);
  ball(b, 'paper', [3.35, 0.86, 0.35], [0.36, 0.31, 0.33]);
  ball(b, 'paper', [4.35, 0.31, 2.7], [0.33, 0.28, 0.3]);
  // The sorting action, frozen mid-flight above the lettering: a dotted
  // arc of paper balls from the can's mouth to the little sorting bin
  // beside the board, so the throw reads as a silhouette, not a detail.
  const arc = [[0.75, 4.85, 0.1], [1.7, 5.35, 0.55], [2.75, 5.3, 0.85], [3.6, 4.55, 1.0], [3.95, 3.5, 1.05]];
  b.add('rail', tube(arc, 0.035, 20, 5));
  ball(b, 'paper', arc[1], [0.3, 0.26, 0.28]);
  ball(b, 'paper', arc[2], [0.32, 0.28, 0.3]);
  ball(b, 'paper', arc[3], [0.3, 0.26, 0.28]);
  // The sorting bin the arc is aiming at: an open crate on the deck.
  block(b, 'cells', [1.35, 0.14, 1.15], [3.95, 0.62, 1.05], 0.04);
  for (const dz of [-0.5, 0.5]) block(b, 'cells', [1.35, 0.72, 0.1], [3.95, 0.98, 1.05 + dz], 0.04);
  for (const dx of [-0.62, 0.62]) block(b, 'cells', [0.1, 0.72, 1.15], [3.95 + dx, 0.98, 1.05], 0.04);
  ball(b, 'paper', [3.95, 1.5, 1.05], [0.34, 0.3, 0.32]);
  // Board on posts at the front of the pedestal, sized so the title
  // stands ~0.85 m: inside the sight gate's checked set, not under it.
  for (const x of [-4.2, 4.2]) block(b, 'rail', [0.18, 2.0, 0.18], [x, 1.3, 1.95], 0.05);
  display(b, 0, 1.85, 1.95, 9.4, 2.1);
  const group = solid(b);
  label(group, 'TRASH CAN', 'FORMERLY: MAC PRO', [0, 1.85, 1.95], 9.4, 2.1, '#c8deff');
  return group;
}

const rooftopEggs = { batteryCage, powerButton, trashCanPro };

export function appleParkRoofEggs(id) {
  const group = rooftopEggs[id]();
  group.name = id;
  return group;
}
