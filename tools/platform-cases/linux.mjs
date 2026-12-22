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

  const other = await open({ shell: { platform: 'desktop', os: 'windows', form: 'desktop', mode: 'bundled', caps: ['store'], more: { newVersion: '1.0.2' } } });
  await toMain(other.page); await options(other.page); await wait(other.page, 200);
  ok(await row(other.page) === null, 'New version: no such row in any other app');
  await clean(other, 'another app');
}
