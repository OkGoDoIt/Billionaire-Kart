'use strict';
/* A stand-in for main.js's kit, for the tests of feature modules: page(cmd, args) is the page speaking, and `sent` and `links`
   are what came back. */
const LIVE = 'https://billionaire-kart.okgodoit.com';
function testKit(more = {}) {
  const commands = new Map(), kit = {
    pkg: {}, caps: [], fields: {}, dev: false, env: {}, os: 'linux', form: 'desktop', liveOrigin: LIVE, win: null,
    sent: [], links: [], logs: [], quit: [],
    log: (...a) => kit.logs.push(a.join(' ')), send: (ev, data) => kit.sent.push([ev, data]), link: (url, source) => kit.links.push([url, source]),
    on: (cmd, fn) => commands.set(cmd, [...(commands.get(cmd) || []), fn]),
    app: { on: (ev, fn) => { if (ev === 'will-quit') kit.quit.push(fn); } },
    page: (cmd, args = {}, id = true) => { let said; const answer = id ? { ok: v => { said = { ok: v }; }, fail: c => { said = { fail: c }; } } : null; for (const fn of commands.get(cmd) || []) fn(args, answer); return { get said() { return said; } }; },
    ...more,
  };
  return kit;
}
module.exports = { testKit, LIVE };
