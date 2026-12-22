/* Paired screens can use different languages. Test independent browser contexts,
   real touch input, and the existing relay. Run with tools/pad-check.mjs --only languages. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ITEMS } from '../src/race/items.js';

export async function mixedLanguages({ tv, site, out, code, phone, race, racing, inputIs, finish, on, ok }) {
  const pack = lang => JSON.parse(readFileSync(join(site, 'i18n/packs', lang + '.json'), 'utf8'));
  const vi = pack('vi'), es = pack('es');
  const a = await phone('Vietnamese phone', undefined, false, 'vi-VN');
  const b = await phone('Spanish phone', undefined, false, 'vi-VN');
  const downloads = new Set();
  for (const [page, tag] of [[a, 'vi'], [b, 'es']]) page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (/\/src\/(race|render|track|tracks|models|audio|game)\//.test(path)) ok(false, 'Controller loaded ' + path);
    if (path.startsWith('/i18n/packs/')) {
      if (path !== '/i18n/packs/' + tag + '.pad.json') ok(false, page.who + ' downloaded ' + path);
      downloads.add(path);
    }
  });
  const shot = (page, name) => page.screenshot({ path:join(out, name + '.png'), scale:'css' });
  const lang = page => page.evaluate(() => document.documentElement.lang);
  const text = async (page, selector, expected) => {
    assert.ok(expected, 'Missing expected translation for ' + selector);
    await page.waitForFunction(([q, value]) => document.querySelector(q)?.textContent === value,
      [selector, expected], { timeout:8000 }).catch(async () => {
      assert.equal(await page.locator(selector).first().textContent({ timeout:1000 }), expected, selector);
    });
  };
  const tap = (page, name) => page.getByRole('button', { name, exact:true }).tap({ timeout:8000 });
  const choose = async (page, id) => {
    await page.locator('.racer-tile[data-id="' + id + '"]').tap();
    await page.locator('.pad .btn.go').tap();
  };
  const sent = [];
  a.on('websocket', ws => ws.on('framesent', ({ payload }) => {
    if (typeof payload !== 'string') return;
    const frame = JSON.parse(payload);
    if (frame.t === 'say') sent.push(frame.m);
  }));
  try {
    await text(tv, '.pj-foot .go .btn-label', es.Start);
    await a.go(code);
    assert.ok(await a.link('on'));
    await b.goto(b.net.url + 'pad/?lang=es_MX');
    await b.locator('.pad-code').fill(code);
    await tap(b, es.Pair);
    assert.ok(await b.link('on'));
    assert.equal(b.url(), b.net.url + 'pad/?lang=es-MX#' + code);
    await b.reload();
    assert.ok(await b.link('on'));
    assert.deepEqual(await Promise.all([tv, a, b].map(lang)), ['es', 'vi', 'es']);
    assert.equal(await b.evaluate(() => localStorage.getItem('bk-language')), null);
    await text(a, '.pad-pick header h1', vi['Pick your racer']);
    await shot(a, 'vi-racers');
    await choose(a, 'dario');
    await choose(b, 'jensen');
    await text(a, '.pad-side .btn.go .btn-label', vi.Start);
    const seat = (await a.state()).game;
    assert.deepEqual(seat.acts, ['Start']);
    assert.equal(seat.racer, 'dario');
    const nameFor = page => page.evaluate(async handle => (await import('/src/i18n/handles.js')).handleName(handle), seat.handle);
    const [spanish, vietnamese] = await Promise.all([tv, a].map(nameFor));
    await text(tv, '.pj-seat.in .pj-name', spanish);
    await text(tv, '.pj-seat:not(.in):not(.next) span', es.Open);
    await text(a, '.pad-name', vietnamese);
    assert.ok(spanish !== vietnamese && spanish.endsWith('#' + seat.handle.number));
    assert.equal(downloads.size, 2);
    await tv.waitForFunction(() => !document.getElementById('boot') && !BK.app.wipe.active);
    await shot(tv, 'es-seats');
    await shot(a, 'vi-seated');
    ok(true, 'the same handle and action IDs show in each screen’s own language');

    // A private name that is also a button caption must stay exactly as entered.
    await tap(a, vi['Add your name']);
    await a.locator('.pad-called').fill('Start');
    await tap(a, vi.Done);
    await text(tv, '.pj-seat.in .pj-name', 'Start');
    await text(b, '.pad-side p', es['Waiting for {player} to start.'].replace('{player}', 'Start'));
    await tap(a, vi.Start);
    assert.ok(await on('setup'));
    assert.ok(sent.some(m => m.racer === 'dario') && sent.some(m => m.act === 0) && sent.some(m => m.name === 'Start'));
    await a.getByRole('button', { name:vi.Right, exact:true }).waitFor();
    ok(true, 'the Vietnamese Start button sends action 0 and the private name stays untranslated');

    await race(2, 1);
    assert.ok(await racing());
    await text(a, '.tc-foot span', vi.GO);
    await text(b, '.tc-foot span', es.GO);
    await a.gas(true);
    await a.steer(-0.65);
    assert.ok(await inputIs(0, 'v.throttle === 1 && v.steer < -0.3') && await inputIs(1, 'v.throttle === 0 && !v.steer'));
    await a.steer(null);
    await tv.evaluate(() => Object.assign(BK.race.players[0], { rouletteT:0, item:'boost3', itemUses:3 }));
    await text(a, '.pad-said', vi[ITEMS.boost3.name]);
    await text(a, '.pad-effect', vi[ITEMS.boost3.desc]);
    assert.equal((await a.state()).game.item, 'boost3');
    await shot(a, 'vi-item');
    await a.tap();
    await tv.waitForFunction(() => BK.race.players[0].itemUses === 2);
    await a.gas(false);
    await tap(a, vi.Pause);
    await text(a, '.pad-side h1', vi.Paused);
    await text(b, '.pad-side h1', es.Paused);
    await shot(b, 'es-paused');
    await tap(b, es.Resume);
    assert.ok(await racing());
    await a.waitForFunction(() => !BKPad.state.game.paused);
    ok(true, 'touch, steering and item actions reach only the selected kart, and either language can resume');

    a.net.held = true;
    try {
      await text(tv, '.pj-pill', es['Reconnecting to {name}’s phone'].replace('{name}', 'Start'));
      await text(a, '.pad-ask h1', vi['Reconnecting…']);
      await text(a, '.pad-ask p', vi['Your kart is on autopilot.']);
      await shot(tv, 'es-reconnecting');
      await shot(a, 'vi-reconnecting');
      await tv.waitForFunction(() => BK.app.session.stoodIn?.has(0));
    } finally { a.net.held = false; }
    assert.ok(await a.link('on'));
    await tv.waitForFunction(() => !document.querySelector('.pj-pill'));
    await a.reload();
    assert.ok(await a.link('on'));
    await text(a, '.tc-foot span', vi.GO);
    await a.gas(true);
    assert.ok(await inputIs(0, 'v.throttle === 1 && !v.away'));
    assert.ok(await tv.evaluate(c => BK.app.input.phones.code === c && BK.app.input.phones.ids().length === 2 &&
      BK.race.players[0].racer.id === 'dario' && BK.app.playerName(0) === 'Start' && !document.querySelector('.pj-pill'), code));
    assert.equal(await lang(a), 'vi');
    await a.gas(false);
    ok(true, 'a lost phone reconnects in Vietnamese to its original seat, racer and private name');

    await finish();
    assert.ok(await on('results'));
    await text(a, '.pad-side .btn.go .btn-label', vi['Race again']);
    assert.deepEqual((await a.state()).game.acts, ['Race again', 'Change track']);
    await shot(a, 'vi-rematch');
    // The guided solo race names the next course. Its slot is still action
    // zero, and an old host without a course parameter stays readable.
    assert.equal(await a.evaluate(() => {
      const g = BKPad.state.game;
      BKPad._game({ ...g, acts:['Next track'], nextTrack:'Davos Circuit' });
      const text = document.querySelector('.pad-side .btn.go .btn-label').textContent;
      BKPad._game(g);
      return text;
    }), vi['Race {track}'].replace('{track}', vi['Davos Circuit']));
    await tap(a, vi['Change track']);
    assert.ok(await on('tracks'));
    assert.equal(sent.at(-1).act, 1);
    ok(true, 'translated results retain the original action order after reconnecting');
  } catch (error) {
    await Promise.all([tv, a, b].map((page, i) => shot(page, 'failure-' + i).catch(() => {})));
    throw error;
  }
}
