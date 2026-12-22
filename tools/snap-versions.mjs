/* The games that Snap players have (docs/native/offline-updates.md, "The list and the deploy"). Every website deploy
   releases its own Snap, so apps/store-versions.json cannot name them: each new line would need a deploy, and that deploy
   would release the next Snap. A deploy asks instead, and keeps
     - what latest/stable serves, whose commit is under the tag of that version;
     - the site that is live now, because its Snap may reach the Store while this deploy is on its way;
     - what the live site already keeps for Snaps, because computers refresh over hours or days: the RECENT newest, and
       up to MOST of those that the site replaced less than a day ago. On a busy day several races go by before one reaches
       the Store, and the Snap that nearly everyone has is older than all of them. The oldest one also stays for a day
       after a new Snap came out: it lasted this long because it was public. While the Store or a tag does not answer,
       every one stays.
   Nothing about a Snap stops a deploy. What could not be found is a warning on the run. */
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const SITE = 'https://billionaire-kart.okgodoit.com', STORE = 'https://api.snapcraft.io/v2/snaps/info/billionaire-kart?fields=version,channel-map';
const RECENT = 4, MOST = 12, DAY = 86400;   // race versions, not releases. Each takes a deploy about 20 seconds.
const sha = /^[0-9a-f]{40}$/, id = /^[0-9a-f]{14}$/;

export const warn = text => console.warn((process.env.GITHUB_ACTIONS ? '::warning::' : 'keep-versions: ') + text.replace(/\s+/g, ' '));

// The Store limits requests by address, and GitHub's machines share theirs.
async function ask(url) {
  for (const wait of [3000, 12000, 0]) {
    try {
      const res = await fetch(url, { cache: 'no-store', headers: { 'Snap-Device-Series': '16', 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(12000) });
      if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
      return await res.json();
    } catch (e) { if (!wait) throw e; await delay(wait); }
  }
}
/** The commit of a Snap's version, from GitHub: a deploy has no tags of its own. Undefined without the tag. */
const tagged = version => execFileSync('git', ['ls-remote', 'origin', `refs/tags/linux-v${version}`, `refs/tags/linux-v${version}^{}`],
  { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n').at(-1).split('\t')[0] || undefined;

/** The entries to keep besides `listed`, in the same form. `race` is missing if only a build of the commit can tell.
    One with the race version of the new site itself, `own`, needs no copy: the next deploy finds it as the live site. */
export async function snapVersions(listed, own, { get = ask, commitOf = tagged } = {}) {
  const have = new Set([own, ...listed.map(e => e.race)]), found = [];
  const add = (version, commit, race) => {
    if (!sha.test(commit || '') || (race && !id.test(race))) throw new Error(`${version} has no usable commit`);
    if ((race && have.has(race)) || [...listed, ...found].some(e => e.commit === commit)) return;
    if (race) have.add(race);
    found.push({ store: 'snap', version, commit, race });
  };

  let live, before = [];
  try {
    live = await get(SITE + '/bundle.json');
    add('live', live.sha, live.race);
    const { kept = [] } = await get(SITE + '/healthz');
    for (const race of kept.filter(race => id.test(race) && !have.has(race))) {
      try {
        const b = await get(`${SITE}/v/${race}/bundle.json`);
        if (b?.race !== race) throw new Error('it answered with another game');
        before.push(b);
      } catch (e) { warn(`Race version ${race} is kept today, and this deploy could not read it (${e.message}). A Snap may still have it.`); }
    }
  } catch (e) { warn(`Could not read which Snaps the live site keeps (${e.message}). Older ones may lose online play until they update.`); }
  before.sort((a, b) => b.at - a.at);

  let known = true, released;
  try {
    const stable = (await get(STORE))['channel-map'].filter(c => c.channel.track === 'latest' && c.channel.risk === 'stable'), versions = new Set(stable.map(c => c.version));
    released = Math.max(...stable.map(c => Date.parse(c.channel['released-at']) / 1000));
    if (!versions.size) throw new Error('nothing is on latest/stable');
    for (const version of versions) {
      const commit = /^\d+\.\d+\.\d+-\d+$/.test(version) && await commitOf(version);
      if (!commit) throw new Error(`no tag linux-v${version}`);
      add(version, commit, [live, ...before].find(b => b?.sha === commit)?.race);
    }
  } catch (e) { known = false; warn(`Could not tell which Snap is public (${e.message}). Keeping every one the live site has.`); }

  for (const [i, b] of before.entries()) {
    const today = time => Date.now() / 1000 - time < DAY, replaced = (before[i - 1] ?? live).at;
    const fresh = i < RECENT || (i < MOST && today(replaced)) || (i === before.length - 1 && today(released));
    if (known && !fresh && !have.has(b.race)) { console.log(`keep-versions: letting go of race version ${b.race} (${b.sha?.slice(0, 7)}). The site has had ${i + 1} newer ones.`); continue; }
    try { add('earlier', b.sha, b.race); } catch (e) { warn(e.message); }
  }
  return found;
}
