/* What the game's page told the tally (src/core/tally.js), for cases that check it: a made-up server for a copy of the game
   inside a stand-in app, and every event that reached it or still waits on the device. */
export const SITE = 'http://localhost:59998';   // nothing listens there

export function listener() {
  const got = [];
  return {
    got,
    async route(ctx) {
      await ctx.route(SITE + '/**', r => {
        const path = new URL(r.request().url()).pathname, headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
        if (path === '/api/tally' && r.request().method() === 'POST') got.push(JSON.parse(r.request().postData()));
        return path === '/healthz' ? r.fulfill({ headers, json: { ok: true, protocol: 1, minProtocol: 1, race: 'bbbbbbbbbbbbbb' } }) : r.fulfill({ status: 204, headers });
      });
    },
    /** The events in order, [{ n, p, s, visit }]; what only waits in case the page dies is not one yet. */
    async said(page, name = /./) {
      const kept = await page.evaluate(() => Object.keys(localStorage).filter(k => /^billionaire-kart-tally:[0-9a-f]/.test(k)).map(k => JSON.parse(localStorage[k]))), all = new Map();
      for (const { v, e } of [...got, ...kept]) for (const x of e) if (x.s !== 999999) all.set(v.visit + x.s, { ...x, p: x.p || {}, visit: v.visit, started: v.started });
      return [...all.values()].sort((a, b) => a.started - b.started || a.s - b.s).filter(x => name.test(x.n));
    },
  };
}
