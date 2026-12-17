/** An address as a QR code (an SVG): dark modules on white, with the quiet border that readers need. */
export async function qrSvg(url) {
  const { data, size } = (await import('../../vendor/uqr/uqr.js')).encode(url, { ecc: 'M', border: 2 });
  let d = ''; data.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x} ${y}h1v1h-1z`; }));
  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#12142b"/></svg>`;
}
