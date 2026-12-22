import assert from 'node:assert/strict';

// Keep the English and translated crops focused on the same controls.
export const controls = {
  menu: ['.main-nav .c1', '.pr-join'],
  players: ['.screen-racers .players-button', '.screen-racers .r-go'],
  controller: ['.pj-options'],
  touch: ['.pad-diagram'],
};

export async function captureSupport(browser,base,locale='en') {
  const page = await browser.newPage({ locale, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const errors = [], photos = {}, sizes = {};
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  async function capture(key) {
    const boxes = [];
    for (const selector of controls[key]) {
      const el = page.locator(selector);
      await el.waitFor({ state: 'visible' });
      await page.waitForFunction(() => !document.querySelector('#boot') && !BK.app.wipe.active);
      await page.locator('html[lang="'+locale+'"]').waitFor({state:'attached'});
      await page.evaluate(() => document.fonts.ready);
      boxes.push(await el.boundingBox());
    }
    const x = Math.max(0, Math.floor(Math.min(...boxes.map(b => b.x))) - 12);
    const y = Math.max(0, Math.floor(Math.min(...boxes.map(b => b.y))) - 12);
    const width = Math.min(390, Math.ceil(Math.max(...boxes.map(b => b.x + b.width))) + 12) - x;
    const height = Math.min(844, Math.ceil(Math.max(...boxes.map(b => b.y + b.height))) + 15) - y;
    photos[key] = await page.screenshot({ type: 'jpeg', quality: 92, clip: { x, y, width, height } });
    sizes[key] = {width:width*2,height:height*2};
  }
  await page.goto(base + '/play?go=menu');
  await capture('menu');
  await page.goto(base + '/play?go=quick');
  await capture('players');
  await page.goto(base + '/play?go=options');
  await page.locator('.opt.pj-pair').tap();
  await capture('controller');
  await page.goto(base + '/play?go=howto');
  await capture('touch');
  await page.close();
  assert.deepEqual(errors, []);
  return {photos,sizes};
}
