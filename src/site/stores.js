/* Verified store pages, for the QR code on the iPhone, iPad, and Android guides (mobile-qr.js). Null until the listing is public.
   The results screen does not read this: it opens the guide for the player's device (src/ui/install.js). */
export const STORES = [
  { id: 'ios', url: null },
  { id: 'android', url: null },
];

export { device } from '../platform/browser.js';
