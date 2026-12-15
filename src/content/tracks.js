/* Track registry. The menus need only what is listed here. The track itself (its road, its scenery, and its props) is a
   file of its own, fetched the first time it is wanted: the title comes up with one track, and src/main.js brings in
   the others behind it. Once loadTrack has finished, the entry holds everything the track's file says. */
import { Track } from '../track/track.js';

export const TRACKS = [
  { id: 'silicon-valley', name: 'Silicon Valley Circuit', tagline: 'Move fast. Break things. Pivot to AI.' },
  { id: 'bliss-hills', name: 'Bliss Hills', tagline: 'It is now safe to turn off your kart.' },
  { id: 'crypto-cove', name: 'Crypto Cove', tagline: 'Number go up. Number go splash.' },
  { id: 'datacenter-dash', name: 'Datacenter Dash', tagline: 'Now training on your lap times.' },
  { id: 'capitol-hill', name: 'Capitol Hill Climb', tagline: 'Three laps: the only term limit in town.' },
  { id: 'burning-circuit', name: 'Burning Circuit', tagline: 'Radical self-reliance. Private chef included.' },
  { id: 'mars-colony', name: 'Mars Colony', tagline: 'The commute is murder. The oxygen is extra.' },
  { id: 'singularity-speedway', name: 'Singularity Speedway', tagline: 'AGI arrives in two years. Every lap.' },
  { id: 'davos', name: 'Davos Circuit', tagline: 'Up the biggest mountain in the game, then off the top of it.' },
  { id: 'international-waters', name: 'International Waters', tagline: 'No jurisdiction. No speed limit.' },
  { id: 'wework-memorial', name: 'WeWork Memorial', tagline: 'A facilities tour of a dead coworking empire.' },
  { id: 'boring-tunnel', name: 'Boring Tunnel GP', tagline: 'One bore. No shortcut. Still digging.' },
  { id: 'apple-park', name: 'Apple Park', tagline: 'Three floors. Three different invoices.' },
];
// menu thumbnails are captured from the game by tools/track-thumbs.mjs
for (const t of TRACKS) t.thumb = `assets/tracks/${t.id}.webp`;
export const TRACK_BY_ID = Object.fromEntries(TRACKS.map(t => [t.id, t]));

const loading = new Map(), loaded = new Set(), built = new Map();
/** Fetch a track by id. A file in src/tracks/ that is not listed above (the lab, a track being written) works too. */
export function loadTrack(id) {
  if (!loading.has(id)) loading.set(id, import(`../tracks/${id}.js`).then(
    file => { loaded.add(id); return Object.assign(TRACK_BY_ID[id] ??= {}, file.default); },
    error => { loading.delete(id); throw error; }));   // asked again, it tries again
  return loading.get(id);
}
export const trackReady = id => loaded.has(id);

/** Build (once) the sampled Track for a definition id. The track must be loaded. */
export function getTrack(id) {
  if (!built.has(id)) { if (!loaded.has(id)) throw new Error(`track ${id} is not loaded`); built.set(id, new Track(TRACK_BY_ID[id])); }
  return built.get(id);
}
