/* "Delete my online data" (Options, src/ui/menus.js): the server deletes the player, their shared results, and their
   statistics in one go (server/.../Web/Erase.cs), and this device forgets who it was. Races, trophies, best times, and
   settings live on the device and stay. Playing online again afterwards makes a new player. */
import { eraseVisitor, hasVisitor } from './tally.js';
import { api, playerToken, erasePlayer } from './server.js';
import P from '../platform/platform.js';
import { forgetCupNames, forgetRoom } from '../game/resume.js';
import { has, notify } from '../platform/bridge.js';

/** Whether the server may hold anything of this player's. */
export const hasOnlineData = () => hasVisitor() || !!playerToken();

/** Throws when the server could not be reached or refused; then nothing here has changed and it can be tried again. */
export async function deleteOnlineData(app) {
  app.online?.exit();
  await erasePlayer(() => eraseVisitor(async visitor => {
    if (P.mode === 'bundled' && !visitor && !playerToken()) throw new Error('no player or visit to delete');
    const res = await api('/api/player/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitor }), signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error('delete ' + res.status);
  }));
  if (has('services.forget')) notify('services.forget');   // no more retries for this player's outstanding scores
  if (has('cloudSave')) notify('cloud.forget');   // what says that this player's devices are one person's, on all of them
  if (app.online) app.online.me = null;
  forgetRoom();
  forgetCupNames();
  app.save.roomName = null;   // forget the public handle and private names after reading the latest save
}
