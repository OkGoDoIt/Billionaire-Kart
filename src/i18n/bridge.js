import { locale, t } from './index.js';
import { translatedSign } from '../render/sign-text.js';

// The home poster and wide game splash use exactly the same 1913 × 822
// composition. Paint just the two sign faces in the 1200px poster coordinates.
// The portrait illustration has no signs. Keep the original if a line is absent.
export function bridgeSigns() {
  if (locale === 'en') return;
  const left = 'IGNORE PREVIOUS INSTRUCTIONS. HONK.', right = 'ENJOY THE VIEW. WE OWN IT.';
  if (t(left) === left && t(right) === right) return;
  const layer = document.createElement('canvas');
  layer.width = 1913;
  layer.height = 822;
  const g = layer.getContext('2d');
  if (!g) return;
  g.scale(1913 / 1200, 822 / 516);
  g.direction = locale === 'ar' ? 'rtl' : 'ltr';
  function sign(source, pts, x, y, skew, width, height, bg, color) {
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
    translatedSign(g, source, 0, 0, width, height, 21, 'monospace, sans-serif', 2, color, null, 0, 1.14);
    g.restore();
  }
  sign(left, [[87,184],[213,209],[211,267],[84,254]], 149,227,.15,116,48,'#1e1614','#ffc24b');
  sign(right, [[987,230],[1133,214],[1135,252],[988,264]], 1061,240,-.09,137,32,'#02259b','#e4f4ff');
  try {
    document.documentElement.style.setProperty('--bridge-signs', 'url(' + layer.toDataURL() + ')');
  } catch { /* An embedded browser can disable canvas export. Keep the original illustration. */ }
}
