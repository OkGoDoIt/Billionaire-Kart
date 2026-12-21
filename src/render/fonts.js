/* Safari on iPad can reject both CSS fonts even when the bundled WOFF2 files load.
   Try the same files as bytes only for missing faces. A network or decode failure
   must still let the game start with system fonts. */
const faces = [
  ['40px "Luckiest Guy"', 'Luckiest Guy', 'luckiestguy-latin', '400'],
  ['600 20px "Fredoka"', 'Fredoka', 'fredoka-latin', '300 700'],
];

async function load([query, family, file, weight]) {
  const matches = await document.fonts.load(query).catch(() => []);
  if (matches.length) return;
  const response = await fetch(`assets/fonts/${file}.woff2`, { signal: AbortSignal.timeout(2500) });
  if (!response.ok) return;
  const face = new FontFace(family, await response.arrayBuffer(), { weight });
  document.fonts.add(await face.load());
}

export const fontsReady = typeof document !== 'undefined' && document.fonts?.load
  ? Promise.allSettled(faces.map(load)) : Promise.resolve();
export const fontsLoaded = () => faces.every(([query]) => document.fonts.check(query));
