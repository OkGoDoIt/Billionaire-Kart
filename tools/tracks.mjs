/* The track registry for the command-line tools, with every track loaded (the game fetches each when it is wanted).
   Also holds the list in src/content/tracks.js, which the menus read, to what the track files say. */
import { TRACKS, loadTrack } from '../src/content/tracks.js';
export * from '../src/content/tracks.js';

for (const { id, name, tagline } of [...TRACKS]) {
  const { default: def } = await import(`../src/tracks/${id}.js`);
  if (def.id !== id || def.name !== name || def.tagline !== tagline) throw new Error(`src/content/tracks.js lists ${id} differently from src/tracks/${id}.js`);
  await loadTrack(id);
}
