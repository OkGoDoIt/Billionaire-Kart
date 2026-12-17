'use strict';
/* One message from the page (contract 3.2, amendment 5): parse it and hold it to its command's size limit. A request
   (it has an id) that is too large is answered `invalid`, never dropped in silence; a notice that is too large is
   dropped. Past 16 MB, which only a page bypassing the bridge could send, nothing is parsed: the id is read from the
   head, where the bridge always writes it ({"v":1,"id":<n>,...), and the request is answered; anything else is
   dropped. Plain Node, unit-tested. */

const KB = 1024, MB = 1024 * KB;
const LIMIT = { 'cloud.set': 2 * 200000 + 4096, 'store.set': 2.5 * MB, 'share.open': 4 * MB, 'media.saveImage': 4 * MB };
const DEFAULT_LIMIT = 64 * KB;
const PARSE_MAX = 16 * MB;   // larger strings are not parsed at all (the page's bridge never sends one)
const limitFor = cmd => LIMIT[cmd] || DEFAULT_LIMIT;

/* -> { m, id, args } for a message to handle, { id, error } for a request to refuse, or { drop } for anything else. */
function readMessage(raw) {
  if (typeof raw !== 'string') return { drop: 'not a string' };
  let m;
  if (raw.length > PARSE_MAX) {
    const head = /^\{"v":1,"id":([1-9]\d{0,14}),/.exec(raw.slice(0, 40));
    return head ? { id: +head[1], error: 'invalid', message: 'oversize' } : { drop: 'too large to read' };
  }
  try { m = JSON.parse(raw); } catch { return { drop: 'not JSON' }; }
  if (!m || typeof m !== 'object' || m.v !== 1 || typeof m.cmd !== 'string') return { drop: 'not a v1 message' };
  const id = Number.isInteger(m.id) && m.id > 0 ? m.id : null;
  if (raw.length > limitFor(m.cmd)) return id ? { id, error: 'invalid', message: 'oversize' } : { drop: 'too large: ' + m.cmd.slice(0, 40) };
  const args = m.args && typeof m.args === 'object' && !Array.isArray(m.args) ? m.args : {};
  return { m, id, args };
}

module.exports = { readMessage, limitFor, PARSE_MAX };
