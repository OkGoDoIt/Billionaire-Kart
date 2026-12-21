// Pure rendering for the Mac landing page. No credentials or Apple requests in the page.
const join = 'https://testflight.apple.com/join/Y2rcfSfc';
const testFlight = 'https://apps.apple.com/app/testflight/id899247664';
const link = (url, label) => `<a class="btn go stepLink" target="_blank" rel="noopener" href="${url}">${label}</a>`;
const steps = (...items) => '<ol class="macApple">' + items.map(item => `<li><div>${item}</div></li>`).join('') + '</ol>';

function minimum(build) {
  const os = build?.minimumOS;
  return build?.platform === 'MAC_OS' && typeof os === 'string' && /^\d{2}(?:\.\d{1,2}){0,2}$/.test(os)
    ? 'macOS ' + os.replace(/(\.0)+$/, '') + ' or later' : null;
}

// Returns the shared [button, heading, steps] format, or null if neither route is live.
// Use the verified Mac store listing first once it ships. Keep the beta out of STORES.
export function macStoreGuide(snapshot, now = Date.now()) {
  if (snapshot?.appId !== '6848325808') return null;
  const { store, beta } = snapshot;
  const os = minimum(store);
  if (os && store.state === 'READY_FOR_DISTRIBUTION' && store.publicMacListing === true &&
      typeof store.url === 'string' && /^https:\/\/apps\.apple\.com\/(?:[a-z]{2}\/)?app\/(?:billionaire-kart\/)?id6848325808(?:\?platform=mac)?$/.test(store.url)) {
    return ['Mac App Store', 'Install on ' + os, steps(
      'Open Billionaire Kart in the App Store on your Mac.' + link(store.url, 'View in Mac App Store'),
      'Click <b>Get</b>, then <b>Install</b>. Choose <b>Open</b> to race.'
    )];
  }
  const betaOS = minimum(beta);
  if (!betaOS || beta.processing !== 'VALID' || beta.external !== 'IN_BETA_TESTING' ||
      beta.expired !== false || !(Date.parse(beta.expires) > now) ||
      beta.groupIncludesBuild !== true || beta.groupEnabled !== true || beta.groupURL !== join ||
      beta.publicJoinOpenOnMac !== true || beta.testFlightAppLive !== true) return null;

  return ['TestFlight beta', 'Mac beta · ' + betaOS, steps(
    'Install Apple’s free TestFlight app on your Mac. Already have it? Skip to step 2.' + link(testFlight, 'Get TestFlight'),
    'On the same Mac, open the public beta link.' + link(join, 'Join the beta'),
    'In TestFlight, click <b>Accept</b> if asked, then <b>Install</b>. Click <b>Open</b> to race.'
  )];
}
