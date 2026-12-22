import { lettering } from '../i18n/thumbnails.js';
/* Short bits for the ten seconds before a welcome. No sound or
   minimum display time. The track photos are the game's own menu thumbnails. */
import { h, icon } from './menus.js';
import { TRACK_BY_ID } from '../content/tracks.js';
import P from '../platform/platform.js';

// Draw every entry before reusing one, including across a string of retries.
export function deck(entries) {
  let pool = [], previous;
  return () => {
    if (!pool.length) pool = entries.slice();
    let i = Math.floor(Math.random() * pool.length);
    if (pool[i] === previous) i = (i + 1) % pool.length;
    return previous = pool.splice(i, 1)[0];
  };
}

const format = deck(['bid', 'chat', 'meme']);
// Three beats, then a fourth only if the connection fails.
const bid = deck([
  ['Offering the router stock options.', 'Fine. Cash.', 'How much for the whole internet?', 'The router rejected our offer.'],
  ['Buying the fast lane.', 'Apparently that’s a subscription.', 'Buying the internet provider.', 'The fast lane is buffering.'],
  ['Moving your packets offshore.', 'The yacht has Wi-Fi, right?', 'Somebody ask the captain.', 'Your packets are lost at sea.'],
  ['Taking the server to lunch.', 'Ordering the fiber.', 'Apparently it comes in a bowl.', 'Wrong kind of fiber.'],
  ['Giving the modem a raise.', 'Promoting it to router.', 'Giving it a corner office.', 'The modem quit to start a fund.'],
  ['Sending the server a handshake.', 'It wants a firm handshake.', 'Sending the entire firm.', 'Nobody shook back.'],
  ['Putting bandwidth up for auction.', 'Going once. Going twice.', 'We’re the only bidder.', 'Outbid by a smart fridge.'],
]);
const chat = deck([
  ['Can I get online?', 'I’ll pay double.', 'Fine. How much for the ISP?', 'The server left us on read.'],
  ['Hey, race server.', 'Just following up.', 'Looping in your manager.', 'This could’ve been an email.'],
  ['Can you hear me?', 'I think you’re on mute.', 'Oh. I’m on mute.', 'The server left the call.'],
  ['Need more bandwidth.', 'Yes, for one kart.', 'No, the yacht is unrelated.', 'The yacht got the Wi-Fi.'],
  ['Are we connected?', 'Sent from my kart', 'Sent from my other kart', 'Both karts are offline.'],
  ['Got a spot on the grid?', 'I know the owner.', 'I’m the owner.', 'The server blocked its own CEO.'],
  ['What’s the Wi-Fi password?', 'I tried “password”.', 'Even with a dollar sign.', 'Money can’t buy a connection.'],
]);
const meme = deck([
  ['international-waters', 'Me paying for gigabit', 'My last packet coming by yacht'],
  ['davos', 'The Wi-Fi is free', 'The password is $40,000'],
  ['boring-tunnel', 'I bought a private tunnel', 'Still no signal'],
  ['datacenter-dash', 'All these servers', 'And I’m on hold'],
  ['mars-colony', 'Great news! Five bars', 'On Earth'],
  ['crypto-cove', 'My net worth', 'Also buffering'],
  ['capitol-hill', 'My connection in Congress', 'Faster than my internet'],
  ['silicon-valley', 'My neighbors run the internet', 'I’m on guest Wi-Fi'],
  ['burning-circuit', 'Off the grid', 'Wait, I need that grid'],
  ['bliss-hills', 'Mom picked up the phone', 'There goes the internet'],
  ['singularity-speedway', 'AI took over the world', 'Still resetting the router'],
  ['wework-memorial', 'The office is shared', 'So is the bandwidth'],
  ['apple-park', 'I asked for Ethernet', 'They sold me a dongle'],
].filter(([id]) => P.edition !== 'store' || id !== 'apple-park'));

export function signalMark() {
  const arcs = ['M16 45Q90 -19 164 45', 'M39 68Q90 24 141 68', 'M63 90Q90 68 117 90'];
  return h('div', { class: 'ol-signal', 'aria-hidden': 'true', html:
    '<svg viewBox="0 0 180 144" fill="none" stroke-linecap="round">' +
    arcs.map(d => `<path d="${d}" stroke="var(--ink)" stroke-width="23"/><path d="${d}" stroke="currentColor" stroke-width="15"/>`).join('') +
    '</svg><b>$</b>' });
}

// A different program during breaks in public racing. These pictures never stand in for a live feed.
const intermissions = deck([
  ['davos', 'Our commentators', 'are on a panel about panels'],
  ['international-waters', 'Broadcast rights', 'moved offshore'],
  ['datacenter-dash', 'Instant replay', 'still rendering'],
  ['silicon-valley', 'Our camera crew', 'pivoted to podcasts'],
  ['boring-tunnel', 'Tunnel cam', 'A breakthrough is imminent'],
  ['wework-memorial', 'The commentary booth', 'has been sublet'],
  ['mars-colony', 'Live from Mars', 'Give or take 20 minutes'],
  ['crypto-cove', 'Tonight’s sponsor', 'no longer exists'],
  ['bliss-hills', 'Exclusive footage', 'of a perfectly still hill'],
  ['capitol-hill', 'We interrupt this broadcast', 'for a very long speech'],
  ['singularity-speedway', 'AI race recap', 'All eight drivers won'],
  ['burning-circuit', 'Our field reporter', 'is finding himself'],
]);

export function intermission() { return photo(intermissions()); }

function photo([id, setup, payoff]) {
  const src = new URL(TRACK_BY_ID[id].thumb, document.baseURI).href;
  return h('div', { class: 'ol-meme', style: `--photo:url("${src}");--photo-text:${lettering(id).css || 'none'}` },
    h('h3', {}, setup), h('h3', {}, payoff));
}

export function connecting() {
  const kind = format(), lines = kind === 'bid' ? bid() : kind === 'chat' ? chat() : null;
  const el = h('div', { class: 'ol-state ol-link' }, h('h2', { role:'status' }, 'Connecting…'));
  const lights = h('div', { class:'ask-lights', 'aria-hidden':'true' }, h('i'), h('i'), h('i'));
  let next;
  if (kind === 'chat') {
    const messages = h('div', { class:'ol-texts' });
    el.append(h('div', { class:'ol-chat' }, h('span', {}, 'You'), messages,
      h('span', {}, icon('globe'), 'Race server'), lights));
    next = i => messages.append(h('b', {}, lines[i]));
  } else if (kind === 'meme') {
    const slot = h('div', { class:'ol-photos' });
    el.prepend(slot); el.append(lights);
    next = () => slot.replaceChildren(photo(meme()));
  } else {
    const caption = h('p', { class:'ol-bid' });
    el.prepend(signalMark()); el.append(caption, lights);
    next = i => caption.replaceChildren(h('span', {}, lines[i]));
  }
  next(0);
  const second = setTimeout(() => next(1), 3300), third = setTimeout(() => next(2), 6600);
  return { el, failure: lines?.[3] || 'All that net worth. Still no network.',
    close() { clearTimeout(second); clearTimeout(third); } };
}
