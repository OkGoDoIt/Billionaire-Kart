/* The browser of the checks that must also pass where there is no GPU (a CI runner): installed Chrome with the GPU on
   this Mac, and Playwright's Chromium with software rendering (SwiftShader) on CI and Linux. BK_SOFTWARE_GL=1 uses
   software rendering here too, to see what a runner sees: every frame is then slow, so a check must wait for a frame
   or an event, never for a length of time in which a frame should have been drawn.
   A check that never looks at the 3D picture passes { draw: false }: without a GPU the pages then skip the drawing itself
   (scenes, shaders, and frames are made as usual), which is most of what such a frame costs. */
import { chromium } from 'playwright';

const gpu = { channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] };
const software = { headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] };

const noDraw = () => { for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) if (C) for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) if (C.prototype[k]) C.prototype[k] = () => {}; };
const undrawn = browser => {
  const make = browser.newContext.bind(browser);
  browser.newContext = async o => { const ctx = await make(o); await ctx.addInitScript(noDraw); return ctx; };
  return browser;
};

export async function launchBrowser({ draw = true } = {}) {
  const launchSoftware = async o => { const b = await chromium.launch(o); return draw ? b : undrawn(b); };
  if (process.env.CI || process.platform === 'linux') return launchSoftware(software);
  if (process.env.BK_SOFTWARE_GL === '1') return launchSoftware({ channel: 'chrome', ...software });
  try { return await chromium.launch(gpu); } catch { return launchSoftware(software); }
}
