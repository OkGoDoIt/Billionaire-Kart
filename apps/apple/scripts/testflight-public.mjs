#!/usr/bin/env node
/* Gives a build that is on TestFlight to everyone who joined with the public link (the Friends group).

     node apps/apple/scripts/testflight-public.mjs --build <number> [--only ios|mac]              what Apple has now; changes nothing
     node apps/apple/scripts/testflight-public.mjs --build <number> [--only ios|mac] --release    gives it to them

   Upload the build with testflight.mjs first. The race comes from the build's line on the list of store builds, and the live
   server must have it. The notes must match apps/apple/AppStore/TestFlight/<number>.json in every language of the game, or
   with --general the general line that testflight.mjs --general gave it. If anything is missing, --release changes nothing.
   Otherwise it adds the build to the group, asks for the beta review when Apple wants one,
   and waits until testers have it. Each step that is done already is left alone, so it can be run again after any interruption.
   It never sends anything to App Review. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { checkUploadedLanguages } from './check-archive.mjs';
import { publicGroup } from './testflight-counts.mjs';
import { testNotes } from './testflight-notes.mjs';
import { disclosed } from './appstore.mjs';
import { updatesOf } from '../../../tools/live.mjs';
import { registered, buildNumber } from '../../../tools/store-list.mjs';
import { matchLanguage } from '../../../src/i18n/index.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url)), SITE = 'https://billionaire-kart.okgodoit.com';
const PLATFORMS = { ios: 'IOS', mac: 'MAC_OS' };
// Apple's states for the public, in order. In any other, the build cannot go out.
const NEEDS_REVIEW = 'READY_FOR_BETA_SUBMISSION', OUT = 'IN_BETA_TESTING';
const ON_ITS_WAY = [NEEDS_REVIEW, 'WAITING_FOR_BETA_REVIEW', 'IN_BETA_REVIEW', 'BETA_APPROVED', 'READY_FOR_BETA_TESTING', OUT];
const say = text => console.log(`testflight-public: ${text}`);

/** A build of one platform as Apple has it now, and the newest one that the public has. `build` is undefined if Apple has none. */
export async function look(apple, appId, app, number, group = publicGroup) {
  const builds = `/builds?filter[app]=${appId}&filter[preReleaseVersion.platform]=${PLATFORMS[app]}`;
  const include = '&include=buildBetaDetail,betaAppReviewSubmission,preReleaseVersion';
  const read = ({ data, included = [] }) => data.map(b => {
    const part = name => included.find(i => i.type === b.relationships[name]?.data?.type && i.id === b.relationships[name].data.id)?.attributes;
    return { id: b.id, ...b.attributes, internal: part('buildBetaDetail')?.internalBuildState, external: part('buildBetaDetail')?.externalBuildState,
      review: part('betaAppReviewSubmission')?.betaReviewState, marketing: part('preReleaseVersion')?.version };
  });
  const [build] = read(await apple('GET', `${builds}&filter[version]=${number}${include}&limit=1`));
  const given = read(await apple('GET', `${builds}&filter[betaGroups]=${group}&filter[expired]=false${include}&sort=-uploadedDate&limit=20`));
  if (build) build.given = given.some(b => b.id === build.id);
  return { build, out: given.find(b => b.external === OUT) };
}

/** Why this build cannot go to the public. Empty when it can. */
export async function problems(apple, { build, out }, { number, marketing, notes, languages, updates, appId }) {
  if (!build) return [`Apple has no build ${number}`];
  const list = [], want = (ok, why) => { if (!ok) list.push(why); };
  want(build.processingState === 'VALID', `Apple says ${build.processingState}`);
  want(!build.expired, 'it has expired');
  want(build.buildAudienceType === 'APP_STORE_ELIGIBLE', `it is for ${build.buildAudienceType}`);
  want(build.marketing === marketing, `it is version ${build.marketing}, not ${marketing}`);
  want(build.internal === OUT, `the team cannot test it yet (${build.internal})`);
  want(ON_ITS_WAY.includes(build.external), `Apple says ${build.external} for the public`);
  want(!out || +out.version <= +number, `the public has a newer one, ${out?.version}`);
  const { data } = await apple('GET', `/builds/${build.id}/betaBuildLocalizations?limit=200`), locales = Object.keys(notes);
  const untold = languages.filter(tag => !locales.some(l => matchLanguage(l) === tag)), differ = locales.filter(l => data.find(n => n.attributes.locale === l)?.attributes.whatsNew !== notes[l]);
  want(!untold.length, `no notes in ${untold.join(', ')}`);
  want(!differ.length, `the notes at Apple are missing or different in ${differ.join(', ')}`);
  // App Review looks at the build too, with notes of its own, and has to know what the app takes from our server
  if (updates) try { disclosed((await apple('GET', `/apps/${appId}/betaAppReviewDetail`)).data.attributes.notes, updates, 'TestFlight, under Test Information'); } catch (e) { list.push(`${e.message} ${e.nextStep || ''}`); }
  try { await checkUploadedLanguages(apple, build.id, languages); } catch (e) { list.push(e.message); }
  return list;
}

/** Takes one platform all the way to the public. `again` reads the build anew. */
export async function release(apple, again, { group = publicGroup, wait = delay, log = () => {} } = {}) {
  let build;
  const read = async () => { build = (await again()).build || build; };
  /** Reads it every few seconds until it is `ready` or the time is up. */
  const until = async (ready, tries, ms) => { for (; !ready() && tries; tries--) { await wait(ms); await read(); } };
  await read();
  if (!build.given) {
    await apple('POST', `/betaGroups/${group}/relationships/builds`, [{ type: 'builds', id: build.id }]);
    log('added to the public group');
    await until(() => build.given && build.external !== NEEDS_REVIEW, 6, 5000);   // Apple may need no review, or start one by itself
  }
  if (build.external === NEEDS_REVIEW && !build.review) {
    try {
      await apple('POST', '/betaAppReviewSubmissions', { type: 'betaAppReviewSubmissions', relationships: { build: { data: { type: 'builds', id: build.id } } } });
    } catch (e) {   // an answer that was lost on the way looks the same as a refusal
      await read();
      if (!build.review) throw e;
    }
    log('asked Apple for the beta review');
  }
  const done = () => build.given && build.external === OUT, moving = () => ON_ITS_WAY.includes(build.external);
  await until(() => done() || !moving(), 60, 10000);
  if (done()) return;
  throw new Error(`Apple says ${build.external}${build.given ? '' : ', and the build is not in the public group'}.${moving() ? ' Run this again later to confirm.' : ''}`);
}

async function main() {
  const args = process.argv.slice(2), opt = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
  const flag = name => { const i = args.indexOf(name); return i >= 0 && !!args.splice(i, 1); };
  const number = opt('--build'), only = opt('--only'), go = flag('--release'), general = flag('--general');
  if (!/^\d+$/.test(number || '') || only !== null && !Object.hasOwn(PLATFORMS, only) || args.length) {
    console.error('Usage: node apps/apple/scripts/testflight-public.mjs --build <number> [--only ios|mac] [--general] [--release]');
    return 2;
  }
  // Every later deploy keeps the races on the list. The server also keeps some for a while only, for Snaps.
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
  git('fetch', '-q', 'origin', 'main');
  const entry = registered(['origin/main']).findLast(e => e.store === 'testflight' && buildNumber(e) === +number);
  if (!entry) throw new Error(`the list of store builds has no TestFlight build ${number}`);
  const notes = await testNotes(ROOT, number, general);
  if (!notes) throw new Error(`apps/apple/AppStore/TestFlight/${number}.json is missing`);
  // The languages of the build are those of its own source, as in testflight.mjs.
  const languages = ['en', ...git('ls-tree', '-d', '--name-only', `${entry.commit}:i18n/locales`).split('\n')];
  const project = git('show', `${entry.commit}:apps/apple/project.yml`);
  const { apple, appId } = await import('./connect.mjs');
  say(`build ${number} is ${entry.commit.slice(0, 8)}, race ${entry.race}`);

  const shared = [], health = await fetch(`${SITE}/healthz`, { cache: 'no-store', signal: AbortSignal.timeout(20000) }).then(r => r.json()).catch(() => null);
  if (health?.ok !== true || ![health.race, ...health.kept || []].includes(entry.race)) shared.push(`the live server does not have race ${entry.race}`);
  // The group must be the one that the website invites people to.
  const { attributes: friends } = (await apple('GET', `/betaGroups/${publicGroup}`)).data;
  if (friends.isInternalGroup || !friends.publicLinkEnabled || !readFileSync(join(ROOT, 'download/ios/index.html'), 'utf8').includes(`"${friends.publicLink}"`))
    shared.push(`the link on the website does not lead to ${friends.name}`);
  for (const why of shared) say(`not ready: ${why}`);

  const apps = only ? [only] : Object.keys(PLATFORMS);
  let ready = !shared.length;
  for (const app of apps) {
    const now = await look(apple, appId, app, number), { build, out } = now, why = await problems(apple, now, { number, marketing: entry.version.slice(0, -number.length - 1), notes, languages, appId, updates: updatesOf(project, PLATFORMS[app]) });
    say(`${app}: the public has ${out ? `${out.marketing} (${out.version})` : 'no build'}`);
    if (build) say(`${app}: build ${number} is ${build.given ? '' : 'not '}in the public group. Apple says ${build.external}, beta review ${build.review || 'not asked for'}`);
    for (const w of why) say(`${app}: not ready: ${w}`);
    if (!why.length) say(`${app}: ${!build.given ? 'ready to release' : build.external === OUT ? 'the public has this build' : 'on its way, and --release finishes it'}`);
    ready &&= !why.length;
  }
  if (!go) return 0;
  if (!ready) throw new Error(`Nothing was changed.${only ? '' : ' If one platform is ready, release it by itself with --only.'}`);
  // Both go at once, so a long review of one does not hold up the other.
  const results = await Promise.allSettled(apps.map(async app => {
    await release(apple, () => look(apple, appId, app, number), { log: text => say(`${app}: ${text}`) });
    say(`${app}: confirmed, the public has build ${number}`);
  }));
  results.forEach((r, i) => { if (r.reason) console.error(`testflight-public: ${apps[i]}: ${r.reason.message}`); });
  return results.some(r => r.reason) ? 1 : 0;
}

if (import.meta.main) {
  try { process.exitCode = await main(); }
  catch (e) { console.error(`testflight-public: ${e.message}`); process.exitCode = 1; }
}
