/* One save on all of a player's devices, from the page's side (src/platform/cloud.js, docs/native/amendments-apple-system.md).
   Run by tools/platform-check.mjs (--only cloud), which hands over its tools. */
export async function appleSystemCases({ open, ok, posts, wait, clean, stored, native, save, KEY }) {
  const sent = async page => (await posts(page)).filter(m => m.cmd === 'cloud.set').map(m => JSON.parse(m.args.value));
  const deliver = (page, value) => page.evaluate(value => window.__deliver({ v: 1, ev: 'cloud.changed', data: { value } }), value);

  // a second device's first launch, what leaves the device, and what comes later
  {
    const mine = save({ settings: { music: 0.1, quality: 'low' }, last: { track: 'davos' }, best: { 'davos:150': { race: 90, lap: 28, racer: 'elon' } }, stats: { races: 5, 'ach:first_race': 1 },
      online: { name: 'Sam', nameAt: 100, token: 'secret' }, cup: { id: 'seed', index: 2 } });
    const theirs = JSON.stringify({ settings: { music: 1 }, best: { 'davos:150': { race: 80, lap: 29, racer: 'sam' }, 'crypto-cove:150': { race: 70, racer: 'sam' } }, trophies: { 'seed:150': { rank: 1, points: 60, stars: 3 } }, stats: { races: 3, wins: 9 }, online: { name: 'Samuel', nameAt: 200, token: 'other' } });
    const c = await open({ phone: true, shell: { mode: 'bundled', caps: ['store', 'links', 'cloudSave'], save: { [KEY]: { v: mine, at: 10 } }, replies: { 'cloud.get': { ok: true, value: { values: [theirs, 'not json', '[]'] } } } } });
    const { page } = c;
    await wait(page, 800);
    const d = await stored(page, KEY), [first] = await sent(page);
    ok(d.best['davos:150'].race === 80 && d.best['davos:150'].racer === 'sam' && d.best['davos:150'].lap === 28 && d.best['crypto-cove:150'].race === 70 && d.trophies['seed:150'].rank === 1 && d.stats.races === 5 && d.stats.wins === 9 && d.online.name === 'Samuel',
      'cloud: another device\'s records come in, the better of each, with the later name');
    ok(d.settings.music === 0.1 && d.settings.quality === 'low' && d.last.track === 'davos' && d.online.token === 'secret' && d.cup?.index === 2, 'cloud: settings, last choices, the player, and a cup half way stay this device\'s own');
    ok((await native(page, KEY)).data.best['davos:150'].race === 80, 'cloud: what came in is in the app\'s own save too');
    ok(Object.keys(first).join() === 'best,online,stats,trophies' && Object.keys(first.online).join() === 'name,nameAt' && first.stats['ach:first_race'] === 1 && first.best['davos:150'].race === 80, 'cloud: this device\'s copy has everything, and only records, trophies, counters, and the name: ' + Object.keys(first));
    const writes = (await posts(page)).filter(m => m.cmd === 'store.set').length;
    await deliver(page, theirs); await deliver(page, JSON.stringify(first)); await wait(page, 3500);
    ok((await sent(page)).length === 1 && (await posts(page)).filter(m => m.cmd === 'store.set').length === writes, 'cloud: a copy with nothing new is not answered, so two devices never go on answering each other');
    await page.evaluate(() => BK.app.save.recordRace('davos', 150, 75, 24, 'elon', true)); await wait(page, 3500);
    ok((await sent(page)).at(-1).best['davos:150'].race === 75, 'cloud: a new best goes out within seconds');
    await page.evaluate(async () => { window.fetch = async () => new Response(null, { status: 204 }); await (await import('/src/core/erase.js')).deleteOnlineData(BK.app); });
    ok((await posts(page)).some(m => m.cmd === 'cloud.forget'), 'cloud: deleting the online data also removes what joins this player\'s devices in the statistics');
    await deliver(page, theirs); await wait(page, 3500);
    const gone = (await sent(page)).at(-1).online;
    ok(gone.name === undefined && gone.nameAt > 200 && !(await stored(page, KEY)).online.name, 'cloud: a name that was deleted is deleted everywhere, and a device that comes back later does not bring it back');
    await clean(c, 'cloud');
  }

  // Steam Auto-Cloud shares a single file: even a weaker incoming copy must get the local best back.
  {
    const mine = save({ best: { 'davos:150': { race: 70, lap: 21 } } });
    const c = await open({ shell: { mode: 'bundled', caps: ['store', 'cloudSave'], save: { [KEY]: { v: mine, at: 10 } }, replies: { 'cloud.get': { ok: true, value: { values: [] } } } } });
    const { page } = c;
    await wait(page, 800);
    const sync = (revision, race) => page.evaluate(([revision, race]) => window.__deliver({ v: 1, ev: 'cloud.changed', data: { revision, value: JSON.stringify({ best: { 'davos:150': { race } } }) } }), [revision, race]);
    await sync(1, 80); await sync(1, 80); await sync(2, 67);
    const changes = (await posts(page)).filter(m => m.cmd === 'cloud.set' && m.args.revision);
    ok(changes.length === 2 && changes[0].args.revision === 1 && JSON.parse(changes[0].args.value).best['davos:150'].race === 70
      && changes[1].args.revision === 2 && (await stored(page, KEY)).best['davos:150'].race === 67,
      'cloud: a suspended Steam game returns the better record once per changed file, then takes the faster run');
    await clean(c, 'cloud, Steam resume');
  }

  // three devices, in every order, some away for long: all end up with the same, and it stops
  {
    const c = await open({ shell: { caps: ['store'] } });
    const r = await c.page.evaluate(async () => {
      const { shared, take } = await import('/src/platform/cloud.js'), { cleanSave } = await import('/src/core/save.js');
      const rand = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(7), pick = list => list[Math.floor(rand() * list.length)];
      let lost = 0, busy = 0, apart = 0;
      for (let round = 0; round < 200; round++) {
        const slots = {}, best = {}, dev = [0, 1, 2].map(i => ({ i, data: cleanSave(null), write() { slots[i] = shared(this.data); } }));
        for (let n = 0; n < 30; n++) {
          const d = pick(dev), key = pick(['davos:150', 'davos:tt:100', 'crypto-cove:50']), t = 60 + Math.floor(rand() * 40);
          if (rand() < 0.5) { const b = d.data.best[key] ||= {}; if (!(b.race <= t)) { b.race = t; b.racer = pick(['elon', 'sam']); } best[key] = Math.min(best[key] ?? 1e9, t); d.write(); }
          else for (const [i, v] of Object.entries(slots)) if (+i !== d.i && rand() < 0.5) take(d, v);
        }
        let more = 1, turns = 0;
        while (more && turns++ < 10) { more = 0; for (const d of dev) for (const [i, v] of Object.entries(slots)) if (+i !== d.i && take(d, v)) more++; }
        if (turns >= 10) busy++;
        for (const d of dev) for (const k in best) if (d.data.best[k]?.race !== best[k]) lost++;
        if (new Set(dev.map(d => JSON.stringify(Object.values(d.data.best).map(b => b.race).sort()))).size > 1) apart++;
      }
      return { lost, busy, apart };
    });
    ok(!r.lost && !r.busy && !r.apart, 'cloud: 200 times three devices in any order: no record lost, all alike, and then quiet: ' + JSON.stringify(r));
    await clean(c, 'cloud, three devices');
  }
}
