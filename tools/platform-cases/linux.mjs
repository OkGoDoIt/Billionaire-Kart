/* The Linux app, from the page's side: the "New version" row of Options (src/ui/new-version.js).
   Run by tools/platform-check.mjs (--only linux), which hands over its tools. */
export async function linuxCases({ open, ok, posts, wait, toMain, clean }) {
  const CAPS = ['store', 'links', 'openExternal', 'quit', 'window', 'newVersion'];
  const row = page => page.evaluate(() => { const e = [...document.querySelectorAll('.panel.options .opt')].find(o => /New version/.test(o.textContent)); return e ? { shown: !e.hidden && e.getBoundingClientRect().height > 0, text: e.innerText.replace(/\s+/g, ' '), button: e.tagName === 'BUTTON' } : null; });
  const options = page => page.evaluate(() => { BK.app.menus.open('options'); });
  const deliver = (page, version) => page.evaluate(v => window.__deliver({ v: 1, ev: 'app.newVersion', data: { version: v } }), version);

  const c = await open({ shell: { platform: 'desktop', os: 'linux', form: 'desktop', mode: 'bundled', caps: CAPS, more: { newVersion: null }, replies: { 'app.openExternal': { ok: true, value: {} } } } });
  const { page } = c;
  await toMain(page); await options(page); await wait(page, 200);
  ok((await row(page))?.shown === false, 'New version: no row while there is none');
  await deliver(page, '1.0.2'); await wait(page, 200);
  ok((r => r?.shown && r.button)(await row(page)), 'New version: the row comes while Options is open');
  await page.locator('.opt', { hasText: 'New version' }).click(); await wait(page, 100);
  const url = (await posts(page)).filter(m => m.cmd === 'app.openExternal').at(-1)?.args.url;
  ok(/^https:\/\/[a-z0-9.-]+\/download\/linux\/$/.test(url || ''), 'and opens the website: ' + url);
  await deliver(page, null);
  ok((await row(page))?.shown === false, 'New version: a withdrawn offer disappears from the open panel');
  await deliver(page, '1.0.3');
  ok((await row(page))?.shown, 'New version: a later release can be offered again');
  await clean(c, 'New version');

  const deck = await open({ shell: { platform: 'desktop', os: 'linux', form: 'handheld', mode: 'bundled', caps: CAPS.filter(x => x !== 'window'), more: { newVersion: '1.0.2' } } });
  await toMain(deck.page); await options(deck.page); await wait(deck.page, 200);
  const at = await row(deck.page);
  ok(at?.shown && !at.button && /okgodoit/.test(at.text), 'New version in gaming mode: the address to open elsewhere: ' + at?.text);
  await clean(deck, 'New version in gaming mode');

  // The Windows download: a copy from before it could update itself has only this row, a later one has none
  for (const [caps, store, shown] of [[[], 'direct', true], [['appUpdates'], 'direct', false], [[], 'steam', false], [[], 'microsoft', false]]) {
    const w = await open({ shell: { platform: 'desktop', os: 'windows', form: 'desktop', mode: 'bundled', store, caps: ['store', 'openExternal', ...caps], replies: { 'app.openExternal': { ok: true, value: {} } } } });
    await toMain(w.page); await options(w.page); await wait(w.page, 200);
    const got = await row(w.page);
    ok(shown ? got?.shown && got.button : got === null, `New version on Windows, ${store} ${caps}: ${shown ? 'a row' : 'none'}`);
    if (shown) {
      await w.page.locator('.opt', { hasText: 'New version' }).click(); await wait(w.page, 100);
      ok(/\/download\/windows\/$/.test((await posts(w.page)).filter(m => m.cmd === 'app.openExternal').at(-1)?.args.url || ''), 'and it opens the Windows guide');
    }
    await clean(w, 'New version on Windows');
  }
  const other = await open({ shell: { platform: 'desktop', os: 'windows', form: 'desktop', mode: 'bundled', caps: ['store'], more: { newVersion: '1.0.2' } } });
  await toMain(other.page); await options(other.page); await wait(other.page, 200);
  ok(await row(other.page) === null, 'New version: no such row in any other app');
  await clean(other, 'another app');
}
