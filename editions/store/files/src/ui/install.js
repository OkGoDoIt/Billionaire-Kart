/* src/ui/install.js in the App Store edition: the game is installed already, so nothing here offers to install it, and no
   browser's name or steps are in the app. Native invitations come through the app’s own link handler. */
import P from '../platform/platform.js';

/** A room code: four of these twenty consonants (the server's alphabet). */
export const ROOM_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
export const ROOM_RE = new RegExp(`^[${ROOM_LETTERS}]{4}$`);

/** What this copy runs on, for the statistics: the app. */
export const installContext = () => ({ standalone: true, platform: P.os, browser: 'app', inApp: false, coarse: matchMedia('(pointer: coarse)').matches, forced: null, app: P.os });

export const takeRoom = async () => null;
export const announceApp = () => {};
export const onInstallChange = () => () => {};
export const handleInstallAction = () => false;
export const autoInstall = () => false;
export const installButton = () => null;
export const installPanel = () => null;
