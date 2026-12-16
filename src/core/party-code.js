/* Codes in the form that Apple's Games app and Game Center use for a party, XXX-XXX, as they come in a link's `c`.
   Apple refuses eight of the twenty letters in our room codes, so a room goes there as a number: its four letters read in
   base 20, as six digits (BCDF is 000-443, ZZZZ is 159-999). Any other such code is a party that Apple began, and every
   friend arrives with the same one: the server keeps which room it is (create's `party`, docs/online-protocol.md).
   A friend's challenge is in `c` too, and never has a dash. */
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ', ROOMS = LETTERS.length ** 4;

/** 'BCDF' -> '000-443'; null for anything that is not a room code. */
export function partyOfRoom(room) {
  const at = [...String(room ?? '')].map(c => LETTERS.indexOf(c));
  if (at.length !== 4 || at.includes(-1)) return null;
  const n = String(at.reduce((sum, i) => sum * LETTERS.length + i, 0)).padStart(6, '0');
  return `${n.slice(0, 3)}-${n.slice(3)}`;
}
/** What a `c` with a dash names: { room } or { party }; null for anything else. */
export function readParty(c) {
  const text = String(c ?? '').trim().toUpperCase();
  if (/^\d{3}-\d{3}$/.test(text) && +text.replace('-', '') < ROOMS) {
    let n = +text.replace('-', ''), room = '';
    for (let i = 0; i < 4; i++) { room = LETTERS[n % LETTERS.length] + room; n = Math.floor(n / LETTERS.length); }
    return { room };
  }
  const m = /^([0-9CFGHJMPQRVWX]{2,6})-([0-9CFGHJMPQRVWX]{2,6})$/.exec(text);
  return m && m[1].length === m[2].length ? { party: text } : null;
}
