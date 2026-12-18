/* The live reader consumes one frame at a time and expects text or null.
   A chosen photo gets another pass to check for ambiguous invitations. */
importScripts('../../vendor/jsqr/jsQR.js');
let failures = 0;
self.onmessage = e => {
  const { data, width, height, photo } = e.data;
  const pixels = new Uint8ClampedArray(data);
  let text = null;
  try {
    if (photo) return self.postMessage(readPhoto(pixels, width, height));
    text = self.jsQR(pixels, width, height, { inversionAttempts: 'dontInvert' })?.data || null;
    failures = 0;
  } catch (error) {
    if (photo) return self.postMessage({ reason: 'unreadable' });
    if (++failures >= 3) throw error;
  }
  self.postMessage(text);
};

function readPhoto(pixels, width, height) {
  const scan = () => self.jsQR(pixels, width, height);
  const code = scan();
  if (!code) {
    // Two well aligned QR codes can confuse the finder. Check each side
    // separately before telling the player there wasn't a readable QR code.
    const wide = width > height, half = Math.floor((wide ? width : height) / 2);
    if (!half) return { reason: 'missing' };
    const side = n => {
      if (!wide) return self.jsQR(pixels.subarray(n * width * half * 4, (n + 1) * width * half * 4), width, half);
      const data = new Uint8ClampedArray(half * height * 4);
      for (let y = 0; y < height; y++) {
        const start = (y * width + n * half) * 4;
        data.set(pixels.subarray(start, start + half * 4), y * half * 4);
      }
      return self.jsQR(data, half, height);
    };
    return { reason: side(0) && side(1) ? 'multiple' : 'missing' };
  }
  // jsQR returns just one result. Hide that code and look for another one
  // before letting a screenshot choose a room or pair a controller.
  const { topLeftCorner, topRightCorner, bottomRightCorner, bottomLeftCorner } = code.location;
  const corners = [topLeftCorner, topRightCorner, bottomRightCorner, bottomLeftCorner];
  const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(width, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(height, Math.ceil(Math.max(...ys)));
  for (let y = y0; y < y1; y++) pixels.fill(255, 4 * (y * width + x0), 4 * (y * width + x1));
  return scan() ? { reason: 'multiple' } : { text: code.data };
}
