/* The browser of the checks that must also pass where there is no GPU (a CI runner): installed Chrome with the GPU on
   this Mac, and Playwright's Chromium with software rendering (SwiftShader) on CI and Linux. BK_SOFTWARE_GL=1 uses
   software rendering here too, to see what a runner sees: every frame is then slow, so a check must wait for a frame
   or an event, never for a length of time in which a frame should have been drawn. */
import { chromium } from 'playwright';

const gpu = { channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] };
const software = { headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] };

export async function launchBrowser() {
  if (process.env.CI || process.platform === 'linux') return chromium.launch(software);
  const local = process.env.BK_SOFTWARE_GL === '1' ? { channel: 'chrome', ...software } : gpu;
  try { return await chromium.launch(local); } catch { return chromium.launch(software); }
}
