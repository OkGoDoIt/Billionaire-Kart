// Project the sampled road onto the guide and text-only maps. Apple Park is
// a point-to-point race. Stop at the roof and omit the return service road.
import { getTrack } from './tracks.mjs';

const round = Math.round;
export function courseMap(t, notes) {
  const tr = getTrack(t.id);
  const end = tr.lapLines ? tr.indexAtCp(t.lapLines.at(-1)) : tr.N;
  function point(i) {
    const j = i % tr.N;
    // A top-down view of the ring hides two of its three floors. Spread them
    // vertically using actual elevation so the stairs still join the loops.
    if (t.id === 'apple-park') return [tr.px[j] * 1.2, tr.pz[j] * .26 - tr.py[j] * 8];
    return [tr.px[j], tr.pz[j]];
  }
  const points = Array.from({ length: end + 1 }, (_, i) => point(i));
  const bounds = [0, 1].map(axis => {
    const values = points.map(p => p[axis]);
    const min = Math.min(...values), max = Math.max(...values);
    return { size: max - min, mid: (min + max) / 2 };
  });
  function project([x, z], width, height, aspect = 1) {
    const scale = Math.min(width / bounds[0].size, height * aspect / bounds[1].size);
    return [round((x - bounds[0].mid) * scale + width / 2), round((z - bounds[1].mid) * scale / aspect + height / 2)];
  }
  const marks = notes.map(([cp]) => {
    if (cp >= t.path.length) throw Error(t.id + ' note outside road');
    return point(tr.indexAtCp(cp));
  });
  // Integer coordinates and a short distance step are sufficient at phone sizes.
  const road = points.filter((p, i) => i % Math.ceil(end / 300) === 0 || i === end).map(p => project(p, 410, 264));
  const route = 'M' + road.join(' ') + (tr.lapLines ? '' : 'Z');
  const dots = marks.map((p, i) => {
    const [x, y] = project(p, 410, 264);
    // The fork and first climb share a short stretch of road in Silicon Valley.
    const offset = notes[i][3] ?? 0;
    return `<g transform="translate(${x} ${y + offset})"><circle r="20"/><text y="8" text-anchor="middle">${i + 1}</text></g>`;
  }).join('');
  const svg = `<svg id="route" class="road" viewBox="-28 -28 466 320" role="img" aria-label="${t.name} course map. ${notes.map(([, n], i) => (i + 1) + '. ' + n).join('. ')}">
<path d="${route}"/><path d="${route}" class="line"/>${dots}</svg>`;
  const text = Array.from({ length: 17 }, () => new Array(53).fill(' '));
  function plot(p, char) {
    const [x, y] = project(p, 52, 16, 2);
    text[y][x] = char;
  }
  for (const p of points) plot(p, '.');
  marks.forEach((p, i) => plot(p, String(i + 1)));
  return { svg, ascii: text.map(row => '    ' + row.join('')).join('\n').replace(/ +$/gm, '').replace(/^\n+|\n+$/g, '') };
}
