/* src/ui/install.js in the App Store edition: the game is installed already, so nothing here offers to install it, and no
   browser's name or steps are in the app. What stays is the room code and the room a link left for the app. */
import P from '../platform/platform.js';
import { api } from '../core/server.js';

/** A room code: four of these twenty consonants (the server's alphabet). */
export const ROOM_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
export const ROOM_RE = new RegExp(`^[${ROOM_LETTERS}]{4}$`);

/** What this copy runs on, for the statistics: the app. */
export const installContext = () => ({ standalone: true, platform: P.os, browser: 'app', inApp: false, coarse: matchMedia('(pointer: coarse)').matches, forced: null, app: P.os });

/** The room a link opened in the browser a moment ago left for the app, if any (each is used once), else null. */
export async function takeRoom() {
  if (!P.native) return null;
  try {
    const answer = await api('/api/handoff/claim', { method: 'POST', keepalive: true, signal: AbortSignal.timeout(8000) });
    if (answer.status === 200) { const { code } = await answer.json(); return ROOM_RE.test(code || '') ? code : null; }
  } catch { /* offline, or no race server */ }
  return null;
}

export const announceApp = () => {};
export const onInstallChange = () => () => {};
export const handleInstallAction = () => false;
export const autoInstall = () => false;
export const installButton = () => null;
export const installPanel = () => null;
