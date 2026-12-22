// The site builder stamps version.txt and the build field in tally.js on
// every deploy. Verify both files, then compare the game without those stamps.
import { createHash } from 'node:crypto';
const hash = text => createHash('sha256').update(text).digest('hex');

export function gameId({ v, contract, race, files, sha }, tally) {
  const { 'version.txt': stamp, 'src/core/tally.js': script, ...game } = files;
  if (!/^[a-f0-9]{40}$/.test(sha) || stamp?.[0] !== hash(sha + '\n') || stamp[1] !== 41 || !game['index.html'])
    throw Error('Invalid game manifest or deployment stamp');
  if (script?.[0] !== hash(tally) || script[1] !== Buffer.byteLength(tally))
    throw Error('Analytics file does not match game manifest');
  const code = tally.replace(JSON.stringify(sha), '"__BK_BUILD__"');
  return hash(JSON.stringify([v, contract, race, hash(code), Object.keys(game).sort().map(name => [name, ...game[name]])]));
}

export function releaseAction(game, published, pending) {
  if (published?.game === game) return 'current';
  if (pending?.game === game) return 'resume';
  return 'build';
}
