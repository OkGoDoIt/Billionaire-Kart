/* Run inside the packager's heavy job slot. dmgbuild writes Finder metadata without running Finder. */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export async function makeDisk({ app, out, dmg, tool }) {
  const title = 'Billionaire Kart Direct';
  const size = { width: 640, height: 400 };
  const icon = resolve(import.meta.dirname, '../icons/icon.icns');
  const background = join(out, 'install.png');
  const config = join(out, 'disk.json');
  const browser = await chromium.launch({ headless: true });
  try {
    for (const scale of [1, 2]) {
      const page = await browser.newPage({ viewport: size, deviceScaleFactor: scale });
      await page.goto(new URL('mac-install.html', import.meta.url).href);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: scale === 1 ? background : join(out, 'install@2x.png') });
      await page.close();
    }
  } finally { await browser.close(); }
  writeFileSync(config, JSON.stringify({
    title, icon, background, format: 'ULFO', window: { size }, 'icon-size': 108,
    contents: [{ x: 160, y: 215, path: app }, { x: 480, y: 215, path: '/Applications', type: 'link' }],
  }));
  execFileSync(tool, ['-s', config, title, dmg], { stdio: 'inherit' });
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const [app,out,dmg,tool] = process.argv.slice(2);
  if (!tool) throw Error('Expected app, work folder, DMG path, and dmgbuild executable');
  await makeDisk({app,out,dmg,tool});
}
