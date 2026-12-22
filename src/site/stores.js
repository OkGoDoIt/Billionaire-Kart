/* Verified store pages, for the QR code on the iPhone, iPad, and Android guides (mobile-qr.js). Null until the listing is public.
   The game does not read this: it opens the guide for the player's device (src/ui/install.js).
   When an app is out in a real store, make getting it much more prominent on that device:
   https://github.com/OkGoDoIt/Billionaire-Kart/issues/680 */
export const STORES = [
  { id: 'ios', url: null },
  { id: 'android', url: null },
];

export { device } from '../platform/browser.js';
