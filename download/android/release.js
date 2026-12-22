// Public SHA-256 of the Direct release certificate. This does not grant App Links.
export const certificate = '3f73fadefbb2642f4b4fe7884907ec75a2211d2c7d8012c4b30868c92f9225ee';

export function validRelease(feed) {
  return typeof feed?.version === 'string' && /^\d+\.\d+\.\d+$/.test(feed.version) &&
    Number.isSafeInteger(feed.build) && feed.build > 0 &&
    feed.name === 'BillionaireKart-' + feed.version + '.apk' && feed.url === '/download/' + feed.name &&
    typeof feed.sha256 === 'string' && /^[a-f0-9]{64}$/.test(feed.sha256) &&
    Number.isSafeInteger(feed.size) && feed.size > 0 && feed.size <= 500 * 1024 * 1024;
}
