/* What Git says about two commits, for the store job. */
import { execFileSync } from 'node:child_process';
import { updatesOf } from '../../tools/live.mjs';
import { isMedia } from '../../tools/live-limit.mjs';
import { NeedsOwner } from '../../apps/apple/scripts/appstore.mjs';

/* What an app from a store is made of. The website's own pages, tests, and papers are not. */
const SHIPS = ['index.html', 'offline-shell.js', 'manifest.webmanifest', 'src', 'styles', 'assets', 'pad', 'vendor', 'i18n', 'editions/store', 'apps/apple',
  ...['src/site', 'styles/home.css', 'styles/site.css', 'assets/site', 'assets/tracks/og', 'i18n/films', 'i18n/sources/public.json', 'i18n/sources/links.json', 'i18n/locales/*/site-*', 'i18n/locales/*/guide-*', 'i18n/locales/*/landing.json',
    'editions/store/reworded.json', 'apps/apple/AppStore', 'apps/apple/TV', 'apps/apple/Tests', 'apps/apple/MacTests', 'apps/apple/scripts', 'apps/apple/README.md'].map(p => `:(exclude)${p}`)];
/* The English that players of the app can see (tools/i18n). */
const SAYS = ['game', 'scenery', 'voice', 'pad', 'native'].map(name => `i18n/sources/${name}.json`);
export const NOTES = 'apps/apple/AppStore/next.json';
const ADD = `Write it into ${NOTES}, and let that deploy.`;

const known = new Map();   // every question names whole commits, so an answer holds for good
export function history(root) {
  const git = (...args) => {
    const key = [root, ...args].join('\0');
    if (!known.has(key)) try { known.set(key, { is: execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim() }); } catch (error) { known.set(key, { error }); }
    const { is, error } = known.get(key);
    if (error) throw error;
    return is;
  };
  const lines = text => text.split('\n').filter(Boolean), show = (commit, path) => { try { return git('show', `${commit}:${path}`); } catch { return null; } };
  const within = (commit, of) => { try { git('merge-base', '--is-ancestor', commit, of); return true; } catch (e) { if (e.status === 1) return false; throw e; } };
  const says = commit => new Set(SAYS.flatMap(path => JSON.parse(show(commit, path) || '[]')));

  /** 'nothing', 'content' (only words, pictures, and sounds), or 'code'. */
  const changed = (from, to) => {
    const files = from ? lines(git('diff', '--name-only', '--no-renames', from, to, '--', ...SHIPS)) : ['?'];
    return !files.length ? 'nothing' : files.every(p => p.startsWith('i18n/') || isMedia(p) && !p.startsWith('apps/')) ? 'content' : 'code';
  };
  /** Does a commit after `from` say "Store: now"? */
  const urgent = (from, to) => !!from && /^Store: now\s*$/m.test(git('log', '--format=%B', `${from}..${to}`));
  /** Does the live site no longer stand by the game of this commit? It went back to before it, or something was taken back since,
      or needed a repair that could not wait. */
  const outdated = (commit, live) => !within(commit, live) || changed(commit, live) !== 'nothing' && (urgent(commit, live) || /^This reverts commit [0-9a-f]{7}/m.test(git('log', '--format=%B', `${commit}..${live}`)));
  /** What reaches the app of this commit without a new version: 'content', 'fixes' (scripts as well), or null. */
  const takes = (commit, platform) => updatesOf(show(commit, 'apps/apple/project.yml') || '', platform);

  /** What's New and the lines for App Review on one platform ('ios' or 'mac'), for what came between two commits. `notes` is next.json
      as the live site's commit has it, and never a file that somebody is still writing. Every pull request that brought a sentence the game did not have needs an entry: Apple wants each new thing described. */
  function texts(from, to, platform, notes) {
    let list;
    try { list = JSON.parse(notes); checkTexts(list); } catch (e) { throw new NeedsOwner(`${NOTES} cannot be used: ${e.message}.`, 'Correct it, and let that deploy.'); }
    const has = (e, commit) => { try { return within(e.since, commit); } catch { throw new NeedsOwner(`${NOTES} names a commit that is not there: ${e.since}.`, 'Correct it, and let that deploy.'); } };
    const entries = list.filter(e => e.since && has(e, to) && !has(e, from)), before = says(from), after = says(to), silent = [];
    if (!after.size) throw new Error(`cannot tell what the game says at ${to}`);
    for (const merge of lines(git('rev-list', '--first-parent', '--reverse', `${from}..${to}`, '--', ...SAYS))) {
      const had = says(`${merge}^1`);
      if ([...says(merge)].some(s => !had.has(s) && !before.has(s) && after.has(s)) && !entries.some(e => has(e, merge) && !has(e, `${merge}^1`))) silent.push(`${merge.slice(0, 8)} (${lines(git('show', '-s', '--format=%b%n%s', merge))[0]})`);
    }
    if (silent.length) throw new NeedsOwner(`The game has new texts that nobody has described for App Review, from ${silent.join(', ')}.`, ADD);
    const here = entries.filter(e => !e.only || e.only === platform);
    const whatsNew = here.map(e => e.whatsNew).filter(Boolean).map(l => `• ${l}`).join('\n') || list.find(e => !e.since)?.whatsNew;
    if (!whatsNew) throw new NeedsOwner('There is no What’s New for a version that only brings fixes.', `Approve one general sentence. It goes into ${NOTES} as an entry without "since".`);
    return { whatsNew, review: here.map(e => e.review).filter(Boolean) };
  }
  return { git, show, changed, urgent, outdated, takes, texts };
}

/** next.json: { since, whatsNew, review } for each new thing, where `since` is the commit that brought it, or any commit of its
    pull request. `whatsNew` may be left out for something that players need not be told, `"review": false` says that it
    does not show in this app at all, such as a text for Android, and `only`, "ios" or "mac", keeps an entry to one platform. One entry without `since` is the sentence for a version that only brings fixes. */
export function checkTexts(list) {
  if (!Array.isArray(list)) throw new Error('it is not a list');
  const text = t => typeof t === 'string' && t.trim() === t && t.length > 0 && !t.includes('\n');
  for (const e of list) {
    if (e?.since === undefined ? !text(e?.whatsNew) || e.review !== undefined : !/^[0-9a-f]{7,40}$/.test(e.since) || !(e.review === false ? e.whatsNew === undefined : text(e.review)) || e.whatsNew !== undefined && !text(e.whatsNew) || ![undefined, 'ios', 'mac'].includes(e.only))
      throw new Error(`this entry is not complete: ${JSON.stringify(e)}`);
  }
  if (list.filter(e => e.since === undefined).length > 1) throw new Error('it has two general sentences');
}
