/* Where the game's sound goes, on a computer with more than one way out: speakers, a headset, a TV. The choice belongs to
   this computer, so it is kept beside the save and not in it. A chosen one that is unplugged gives way to the
   computer's own choice, and gets the sound back when it returns.
   A browser names its outputs only to a page that may use the microphone, which the game never asks for; the desktop app
   names them to its own page (apps/desktop/sound.js). Safari cannot send a game's sound elsewhere at all. */
const KEY = 'bk-sound-out';
const media = globalThis.navigator?.mediaDevices;
const able = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype && !!media?.enumerateDevices;

let ctx = null, using = '';
const wanted = () => { try { const o = JSON.parse(localStorage.getItem(KEY)); return o && typeof o.id === 'string' && o.id ? o : null; } catch { return null; } };

/** The outputs that have a name, without the two that only stand for another one: [{ id, name }]. */
export async function outputs() {
  if (!able) return [];
  const all = await media.enumerateDevices().catch(() => []);
  return all.filter(d => d.kind === 'audiooutput' && d.deviceId && d.label && d.deviceId !== 'default' && d.deviceId !== 'communications').map(d => ({ id: d.deviceId, name: d.label }));
}
/** The output that was chosen, if it is here now ('' for the computer's own choice). One that came back under another id goes by its name. */
export function chosen(list) {
  const want = wanted();
  return want ? (list.find(o => o.id === want.id) || list.find(o => o.name === want.name))?.id || '' : '';
}
async function route() {
  if (!ctx) return;
  const id = wanted() ? chosen(await outputs()) : '';
  if (id === using) return;
  try { await ctx.setSinkId(id); using = id; } catch { if (id) { try { await ctx.setSinkId(''); using = ''; } catch { /* the sound stays where it is */ } } }
}
/** Send the sound to this output from now on; null for the computer's own choice. */
export function choose(output) {
  try { if (output) localStorage.setItem(KEY, JSON.stringify({ id: output.id, name: output.name })); else localStorage.removeItem(KEY); } catch { /* for this visit only would be a surprise later: then not at all */ }
  return route();
}
/** The game's sound has started (audio.js). */
export function follow(audioContext) {
  if (!able) return;
  ctx = audioContext; using = '';
  media.addEventListener?.('devicechange', route);
  if (wanted()) route();
}
/** Tells of outputs that come and go; returns a function that stops it. */
export function onOutputs(fn) {
  if (!able) return () => {};
  media.addEventListener('devicechange', fn);
  return () => media.removeEventListener('devicechange', fn);
}
