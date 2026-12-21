// Pure rendering for the Mac landing page. No credentials or Apple requests in the page.
const join = 'https://testflight.apple.com/join/Y2rcfSfc';
const testFlight = 'https://apps.apple.com/app/testflight/id899247664';
const link = (url, label) => `<a class="btn go stepLink" style="min-height:44px" target="_blank" rel="noopener" href="${url}">${label}</a>`;
// The invitation can open TestFlight directly. Only browser users need the Apple card.
const invitation = link(join, 'Open beta invitation') + `<details>
  <summary>Still in your browser?</summary>
  On Apple’s page, click <b>View in TestFlight</b> under <b>View Billionaire Kart Beta</b>.
  <img src="testflight-mac.png" alt="" width="846" height="472" loading="lazy">
</details>`;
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
      'Open <b>Billionaire Kart</b> in the App Store on your Mac.' + link(store.url, 'View in Mac App Store'),
      'Click <b>Get</b>, then <b>Install</b>. Click <b>Open</b> to play.'
    )];
  }
  const betaOS = minimum(beta);
  if (!betaOS || beta.processing !== 'VALID' || beta.external !== 'IN_BETA_TESTING' ||
      beta.expired !== false || !(Date.parse(beta.expires) > now) ||
      beta.groupIncludesBuild !== true || beta.groupEnabled !== true || beta.groupURL !== join ||
      beta.publicJoinOpenOnMac !== true || beta.testFlightAppLive !== true) return null;

  return ['TestFlight beta', 'Mac beta · ' + betaOS, steps(
    'Already have <b>TestFlight</b>? Skip to step 2. Otherwise, click <b>Get</b>, then <b>Install</b> in the App Store.' + link(testFlight, 'Get TestFlight'),
    'Open the invitation on your Mac. It may take you straight to <b>TestFlight</b>.' + invitation,
    'In TestFlight, click <b>Accept</b> if asked. Click <b>Install</b> or <b>Update</b> next to <b>Billionaire Kart</b>, then <b>Open</b> to play.'
  )];
}
