/* What sites add to the links on them, to count the presses. Which one it was tells where a visit came from when nothing else does.
   The server knows whose they are (Web/WayOut.cs). */
export const CLICKS = ['fbclid', 'igshid', 'igsh', 'xmt', 'ttclid', 'twclid', 'rdt_cid', 'li_fat_id', 'epik', 'ScCid', 'gclid', 'gbraid', 'wbraid', 'msclkid'];

/** What a link said of where it was posted. `i` is whose link it was. */
export const TAGS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'i'];

/** `address` with what brought the visitor here, for a browser that knows nothing of it. Nothing the address says itself is changed. */
export function tagged(address, query) {
  const u = new URL(address, location.href);
  for (const [k, v] of new URLSearchParams(query || '')) if (!u.searchParams.has(k) && (TAGS.includes(k) || CLICKS.includes(k))) u.searchParams.set(k, v);
  return u.href;
}
