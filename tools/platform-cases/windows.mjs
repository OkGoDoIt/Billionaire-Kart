/* What every computer app has, from the page's side (docs/native/amendments-windows.md): the Sound output row, Details for support,
   and a picture that does not come back. Run by tools/platform-check.mjs (--only windows), which hands over its tools. */
export async function windowsCases({ open, ok, posts, wait, toMain, clean }) {
  /* pretend outputs: [id, name] each; window.__sinks is where the sound was sent */
  const sound = list => {
    if (location.pathname !== '/') return;
    window.__outs = list; window.__sinks = [];
    navigator.mediaDevices.enumerateDevices = async () => window.__outs.map(([deviceId, label]) => ({ kind: 'audiooutput', deviceId, label }));
    AudioContext.prototype.setSinkId = async id => { window.__sinks.push(id); };
  };
  const TWO = [['default', 'Default - Speakers (Realtek(R) Audio)'], ['a', 'Speakers (Realtek(R) Audio)'], ['b', 'HDMI 1 - LG Ultra HD TV (NVIDIA High Definition Audio)']];
  const row = page => page.evaluate(() => { const r = document.querySelector('.sound-out'); return r && !r.hidden ? { text: r.querySelector('b').textContent, fits: r.scrollWidth <= r.clientWidth + 1 } : null; });
  const unplug = (page, list) => page.evaluate(l => { window.__outs = l; navigator.mediaDevices.dispatchEvent(new Event('devicechange')); }, list);

  // Sound output: only with a choice, sent there, remembered, and given back when it is gone
  {
    const c = await open({ shell: { platform: 'desktop', os: 'windows', form: 'desktop', caps: ['store', 'details', 'graphicsLost'], replies: { 'app.details': { ok: true, value: { text: 'Billionaire Kart 1.0.0 (7)\nSystem: Windows\n\nlast line' } } } }, init: sound, initArg: TWO });
    const { page } = c;
    await toMain(page);
    await page.evaluate(() => { BK.app.audio.unlock(); BK.app.menus.open('options'); }); await wait(page, 200);
    ok((await row(page))?.text === 'Automatic', 'sound output: a row with two outputs, on Automatic at first');
    await page.evaluate(() => { const r = document.querySelector('.sound-out'); r.click(); }); await wait(page, 100);
    await page.evaluate(() => { const r = document.querySelector('.sound-out'); r.click(); }); await wait(page, 100);
    const r = await row(page);
    ok(r.text === TWO[2][1] && r.fits && (await page.evaluate(() => __sinks.join())) === 'a,b', 'a press goes to the next one, with its whole name, and the sound goes there');
    await unplug(page, TWO.slice(0, 2)); await wait(page, 100);
    ok(await row(page) === null && (await page.evaluate(() => __sinks.at(-1))) === '', 'unplugged: the computer’s own choice, and no row with nothing to choose');
    await unplug(page, [...TWO.slice(0, 2), ['b2', TWO[2][1]]]); await wait(page, 100);
    ok((await row(page))?.text === TWO[2][1] && (await page.evaluate(() => __sinks.at(-1))) === 'b2', 'back under another id: it is known by its name, and gets the sound again');
    ok(await page.evaluate(() => JSON.parse(localStorage.getItem('bk-sound-out')).name) === TWO[2][1] && !JSON.stringify(await page.evaluate(() => BK.app.save.data)).includes('Realtek'), 'kept on this computer, and not in the save');

    // Details for support: the app's text, with what the page knows
    await page.evaluate(() => { navigator.clipboard.writeText = async t => { window.__copied = t; }; [...document.querySelectorAll('.opt')].find(e => /Details for support/.test(e.textContent)).click(); }); await wait(page, 200);
    const text = await page.evaluate(() => window.__copied);
    ok(/^Billionaire Kart 1\.0\.0 \(7\)\nSystem: Windows\nGraphics: .+\nControllers: none\n\nlast line$/.test(text), 'details: the app’s words, the graphics card, and the controllers: ' + JSON.stringify(text));

    // a picture that comes back, and one that does not
    const told = async () => (await posts(page)).filter(m => m.cmd === 'app.graphicsLost').length;
    await page.evaluate(() => { const set = window.setInterval; window.setInterval = (f, ms) => set(f, ms === 1000 ? 50 : ms); const g = BK.gfx.canvas; g.dispatchEvent(new Event('webglcontextlost')); g.dispatchEvent(new Event('webglcontextrestored')); window.setInterval = set; }); await wait(page, 700);
    ok(await told() === 0, 'a picture that comes back is no news');
    await page.evaluate(() => { const set = window.setInterval; window.setInterval = (f, ms) => set(f, ms === 1000 ? 50 : ms); BK.gfx.canvas.dispatchEvent(new Event('webglcontextlost')); window.setInterval = set; }); await wait(page, 900);
    ok(await told() === 1, 'one that does not: the app is told, once');
    await clean(c, 'a computer app');
  }
  // a browser names no outputs, and has no log
  {
    const c = await open({ init: sound, initArg: [['default', ''], ['', '']] });
    await toMain(c.page);
    await c.page.evaluate(() => BK.app.menus.open('options')); await wait(c.page, 200);
    ok(await row(c.page) === null && !(await c.page.evaluate(() => /Details for support/.test(BK.app.menus.screen.el.textContent))), 'in a browser neither row shows');
    await clean(c, 'a browser');
  }
}
