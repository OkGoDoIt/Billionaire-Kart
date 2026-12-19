/* Where the game's apps can be had. A store shows on the website only once it has a `url`; until then the page offers
   the browser and says nothing about it. This is the one place to add a link.
   `leads`: the devices that see this store first (device() below), the earlier one in the list where two do.
   `more`: another download of the same, offered beside it there.
   Linux, once its release is published (docs/native/linux.md): https://github.com/OkGoDoIt/Billionaire-Kart/releases/latest/download/
   with billionaire-kart-linux-amd64.deb, and billionaire-kart-linux-x64.tar.gz for `more`. */
export const STORES = [
  { id: 'ios', name: 'App Store', button: 'Get it on the App Store', on: 'iPhone and iPad', leads: ['ios'], url: null },
  { id: 'android', name: 'Google Play', button: 'Get it on Google Play', on: 'Android', leads: ['android'], url: null },
  { id: 'windows', name: 'Windows', button: 'Download for Windows', on: 'Windows PC', leads: ['windows'], url: null },
  { id: 'mac', name: 'Mac App Store', button: 'Get it on the Mac App Store', on: 'Mac', leads: ['mac'], url: null },
  { id: 'steam', name: 'Steam', button: 'Get it on Steam', on: 'Steam and Steam Deck', leads: ['linux'], url: null },
  { id: 'linux', name: 'Linux', button: 'Download for Linux', on: 'Ubuntu, Debian, and Mint', leads: ['linux'], url: null, more: { name: 'Steam Deck and other Linux', url: null } },
];

export function device(ua = navigator.userAgent, touches = navigator.maxTouchPoints) {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touches > 1)) return 'ios';
  return /Android/.test(ua) ? 'android' : /Windows/.test(ua) ? 'windows' : /Macintosh/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : 'other';
}
