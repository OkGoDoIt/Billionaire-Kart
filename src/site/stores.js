/* Where the game's apps can be had. A store shows on the website only once it has a `url`; until then the page offers
   the browser and says nothing about it. This is the one place to add a link.
   `leads`: the devices that see this store first (device() in home.js). */
export const STORES = [
  { id: 'ios', name: 'App Store', button: 'Get it on the App Store', on: 'iPhone and iPad', leads: ['ios'], url: null },
  { id: 'android', name: 'Google Play', button: 'Get it on Google Play', on: 'Android', leads: ['android'], url: null },
  { id: 'windows', name: 'Windows', button: 'Download for Windows', on: 'Windows PC', leads: ['windows'], url: null },
  { id: 'mac', name: 'Mac App Store', button: 'Get it on the Mac App Store', on: 'Mac', leads: ['mac'], url: null },
  { id: 'steam', name: 'Steam', button: 'Get it on Steam', on: 'Steam and Steam Deck', leads: ['linux'], url: null },
];
