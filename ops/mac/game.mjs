// bundle.json lists the files shipped in the app. Each website deploy stamps
// version.txt, even if only a guide, screenshot, or server file changed.
import { createHash } from 'node:crypto';
const hash = text => createHash('sha256').update(text).digest('hex');

export function gameId({ v, contract, race, files, sha }) {
  const { 'version.txt': stamp, ...game } = files;
  if (!/^[a-f0-9]{40}$/.test(sha) || stamp?.[0] !== hash(sha + '\n') || stamp[1] !== 41 || !game['index.html'])
    throw Error('Invalid game manifest or deployment stamp');
  return hash(JSON.stringify([v, contract, race, Object.keys(game).sort().map(name => [name, ...game[name]])]));
}

export function releaseAction(game, published, pending) {
  if (published?.game === game) return 'current';
  if (pending?.game === game) return 'resume';
  return 'build';
}
