/* Direct store offers on the results screen. Homepage guides live in tools/home-downloads.mjs.
   A store shows only once it has a verified url.
   `leads`: the devices that see this store first (device() in platform/browser.js), the earlier one in the list where two do.
   `more`: another download of the same, offered beside it there.
   Linux, once its release is published (docs/native/linux.md): https://github.com/OkGoDoIt/Billionaire-Kart/releases/latest/download/
   with billionaire-kart-linux-amd64.deb, and billionaire-kart-linux-x64.tar.gz for `more`. */
export const STORES = [
  { id: 'ios', name: 'App Store', button: 'Get it on the App Store', on: 'iPhone and iPad', leads: ['ios'], url: null },
  { id: 'android', name: 'Google Play', button: 'Get it on Google Play', on: 'Android', leads: ['android'], url: null },
  { id: 'windows', name: 'Windows', button: 'Download for Windows', on: 'Windows PC', leads: ['windows'], url: null },
  { id: 'mac', name: 'Mac App Store', button: 'Get it on the Mac App Store', on: 'Mac', leads: ['mac'], url: null },
  { id: 'steam', name: 'Steam', button: 'Get it on Steam', on: 'Steam and Steam Deck', leads: ['steam', 'linux'], url: null },
  { id: 'linux', name: 'Linux', button: 'Download for Linux', on: 'Ubuntu, Debian, and Mint', leads: ['linux'], url: null, more: { name: 'Steam Deck and other Linux', url: null } },
];

export { device } from '../platform/browser.js';
