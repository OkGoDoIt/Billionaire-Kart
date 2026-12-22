import { locale, t } from './index.js';
import { translatedSign } from '../render/sign-text.js';

// The home poster and wide game splash use exactly the same 1913 × 822
// composition. Paint just the two sign faces in the 1200px poster coordinates.
// The portrait illustration has no signs. Keep the original if a line is absent.
export function bridgeSigns(podium = false) {
  if (locale === 'en') return;
  const left = podium ? 'MOVE FAST. BREAK LAWS.' : 'IGNORE PREVIOUS INSTRUCTIONS. HONK.';
  const right = podium ? 'THOUGHT FOR 47 SECONDS. STILL WRONG.' : 'ENJOY THE VIEW. WE OWN IT.';
  if (t(left) === left && t(right) === right) return;
  const layer = document.createElement('canvas');
  layer.width = podium ? 1536 : 1913;
  layer.height = podium ? 1024 : 822;
  const g = layer.getContext('2d');
  if (!g) return;
  g.scale(layer.width / (podium ? 840 : 1200), layer.height / (podium ? 560 : 516));
  g.direction = locale === 'ar' ? 'rtl' : 'ltr';
  function sign(source, pts, x, y, skew, width, height, bg, color, lines = 2) {
    if (t(source) === source) return;
    g.save();
    g.beginPath();
    for (const [a,b] of pts) g.lineTo(a,b);
    g.closePath();
    g.fillStyle = bg;
    g.fill();
    g.translate(x,y);
    g.transform(1,skew,0,1,0,0);
    g.shadowColor = color;
    g.shadowBlur = 2;
    translatedSign(g, source, 0, 0, width, height, podium ? 15 : 21, 'monospace, sans-serif', lines, color, null, 0, 1.14);
    g.restore();
  }
  if (podium) {
    sign(left, [[63,231],[157,245],[155,284],[55,278]], 108,258,.10,91,35,'#221718','#ffb443');
    sign(right, [[672,230],[779,220],[779,266],[672,270]], 725,247,-.06,101,39,'#0c26ae','#e4f4ff',3);
  } else {
    sign(left, [[87,184],[213,209],[211,267],[84,254]], 149,227,.15,116,48,'#1e1614','#ffc24b');
    sign(right, [[987,230],[1133,214],[1135,252],[988,264]], 1061,240,-.09,137,32,'#02259b','#e4f4ff');
  }
  try {
    document.documentElement.style.setProperty(podium ? '--podium-signs' : '--bridge-signs', 'url(' + layer.toDataURL() + ')');
  } catch { /* An embedded browser can disable canvas export. Keep the original illustration. */ }
}
