/* A picture that does not come back, inside an app (capability 'graphicsLost'). The browser hands back a drawing surface it
   took away within a second or two, and the game draws on. When it has not after eight seconds that somebody could
   have seen, the app is told, and loads the game again (apps/desktop/graphics.js).
   Loaded only by an app that can do something about it (src/main.js). */
import { notify } from './bridge.js';

const PATIENCE = 8;   // seconds

export function watchGraphics(canvas) {
  let timer = 0;
  canvas.addEventListener('webglcontextlost', () => {
    clearInterval(timer);
    let seen = 0;
    timer = setInterval(() => {
      if (document.hidden || ++seen < PATIENCE) return;
      clearInterval(timer);
      notify('app.graphicsLost');
    }, 1000);
  });
  canvas.addEventListener('webglcontextrestored', () => clearInterval(timer));
}
