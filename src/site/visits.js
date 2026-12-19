/* The homepage and track guides use the game's visit. Listen from the first
   tap, without making navigation or the track preview wait for the tracker. */
export function siteVisit(name, course, leaving) {
  globalThis.BKTallyPage = 'site';
  const page = { name, track: course };
  let tally;
  const ready = import('../core/tally.js').then(t => {
    tally = t;
    t.track('page', page);
    t.whenLeaving(leaving || (() => ({ screen: name, track: course })));
    if (name === 'front') import('../core/links.js').then(m => m.markAddress()).catch(() => {});
    return t;
  }).catch(() => null);

  document.addEventListener('click', e => {
    const link = e.target.closest?.('a[href]');
    if (!link) return;
    const url = new URL(link.href, location.href), inside = url.host === location.host;
    const press = { on: name, store: link.dataset.store, to: inside ? (url.pathname + url.search + url.hash).slice(0, 80) : url.host };
    if (inside && url.pathname === '/play') {
      const q = url.searchParams;
      press.play = true;
      press.track = link.dataset.race;
      press.racer = q.get('racer') || undefined;
      press.entry = course ? 'guide' : press.racer ? 'racer' : press.track ? 'track'
        : q.has('get') ? 'install' : q.get('go') === 'create' ? 'friends' : q.get('go') === 'find' ? 'find'
        : link.closest('.bar') ? 'bar' : link.closest('.end') ? 'end' : 'hero';
    }
    if (tally) return tally.track('press', press);
    // A cold page can disappear before the import resolves. Only hand off
    // the exact same-tab destination, and retire the copy if we log it here.
    const hand = press.play && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
    if (hand) try { sessionStorage.setItem('bk-early-play', JSON.stringify({ page, press, at: Date.now() })); } catch {}
    ready.then(t => {
      if (!t) return;
      if (hand) try { sessionStorage.removeItem('bk-early-play'); } catch {}
      t.track('press', press);
    });
  }, { capture: true });
  return (track, how) => ready.then(t => t?.track('track_share', { on: name, track, how }));
}
