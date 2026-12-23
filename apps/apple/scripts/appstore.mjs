/* One App Store version, from a build on TestFlight to App Review: what ops/stores needs of App Store Connect. Each step reads
   what is there and writes only what is missing, so the same call goes on where an interrupted one stopped, and an answer that
   got lost never makes a second version or a second submission. Everything that could stop it is looked at before the first
   change. Nothing here runs by itself, and nothing here answers App Review. */
import { setTimeout as delay } from 'node:timers/promises';
import { APPROVED, isVersion } from './next-version.mjs';
import { pages } from './pages.mjs';
import { achievements, write } from './achievement-texts.mjs';

/** Only the owner can go on from here: what is the matter, and what to do about it. */
export class NeedsOwner extends Error { constructor(what, nextStep) { super(what); this.nextStep = nextStep; } }

const state = text => /^[A-Z_]{3,60}$/.test(text) ? text : 'UNREADABLE', time = text => Date.parse(text) || 0;
/** What Apple has for one platform: its versions, its submissions, and its builds, the newest first. */
export async function look(apple, appId, platform) {
  const app = `filter[app]=${appId}`, linked = (d, name, included) => included.find(i => i.type === d.relationships?.[name]?.data?.type && i.id === d.relationships[name].data.id)?.attributes;
  const versions = await pages(apple, `/apps/${appId}/appStoreVersions?filter[platform]=${platform}&include=build&limit=200`);
  const submissions = await pages(apple, `/reviewSubmissions?${app}&filter[platform]=${platform}&limit=200`);
  const builds = await apple('GET', `/builds?${app}&filter[preReleaseVersion.platform]=${platform}&filter[expired]=false&include=preReleaseVersion,buildBetaDetail&sort=-uploadedDate&limit=50`);
  const now = {
    versions: versions.data.map(d => ({ id: d.id, version: d.attributes.versionString, state: state(d.attributes.appVersionState), old: state(d.attributes.appStoreState), copyright: d.attributes.copyright, build: +linked(d, 'build', versions.included)?.version || 0 })),
    submissions: submissions.data.map(d => ({ state: state(d.attributes.state), at: time(d.attributes.submittedDate) })),
    builds: builds.data.map(d => ({ id: d.id, number: +d.attributes.version, version: linked(d, 'preReleaseVersion', builds.included || [])?.version, at: time(d.attributes.uploadedDate), ready: d.attributes.processingState === 'VALID' && d.attributes.buildAudienceType === 'APP_STORE_ELIGIBLE', beta: linked(d, 'buildBetaDetail', builds.included || [])?.externalBuildState })),
  };
  const odd = [...now.versions, ...now.builds].find(v => !isVersion(v.version)) || now.builds.find(b => !Number.isSafeInteger(b.number));
  if (odd) throw new Error(`App Store Connect has something for ${platform} without a usable version`);
  return now;
}

const OURS = '\n\nNew in this version\n', MOST = 4000;   // Apple's limit for both texts, in bytes for the notes
/** The owner's review notes as they are, with this version's lines below them. */
export const reviewNotes = (owners, lines) => owners.replaceAll('\r\n', '\n').split(OURS)[0].trimEnd() + (lines.length ? OURS + lines.map(l => `• ${l}`).join('\n') : '');

/** App Review has to know what an app takes from our server between versions ('content' or 'fixes'), before it gets that app. */
export function disclosed(notes, updates, where) {
  if (updates && !(updates === 'fixes' ? /JavaScript/.test(notes) && !/not download code/i.test(notes) : /corrected/i.test(notes)))
    throw new NeedsOwner(`The app takes ${updates === 'fixes' ? 'repairs of its scripts' : 'corrected words and pictures'} from our server now, and the review notes do not say so.`, `Put that into the notes in ${where}.`);
}

/** Sends one version to App Review, to be released by Apple once it is approved. `now` is what look() found, and `id` the
    version to use when it is there under another number. With `dry` it stops before the first change. `made` hears the id. */
export async function submit(apple, appId, now, { platform, id, version, build, whatsNew, review, updates, resources }, { dry = false, wait = delay, made = () => {} } = {}) {
  const sold = now.versions.find(v => v.state === 'READY_FOR_DISTRIBUTION'), file = now.builds.find(b => b.number === build && b.ready);
  const words = async v => (await pages(apple, `/appStoreVersions/${v}/appStoreVersionLocalizations?limit=50`)).data;
  const part = async (v, name) => { try { return (await apple('GET', `/appStoreVersions/${v}/${name}`))?.data; } catch (e) { if (e.status === 404) return null; throw e; } }, detail = v => part(v, 'appStoreReviewDetail');
  const others = (await words(sold.id)).map(l => l.attributes.locale).filter(l => !/^en(-|$)/.test(l));
  if (others.length) throw new NeedsOwner(`The store page is in ${others.join(', ')} as well now, and What’s New is written in English only.`, 'Have ops/stores learn the other languages before the next version.');
  let v = now.versions.find(v => v.id === id || v.version === version);
  const contact = (await detail(sold.id))?.attributes, had = v && (await detail(v.id))?.attributes, notes = reviewNotes(had?.notes || contact?.notes || '', review);
  if (!contact?.notes) throw new NeedsOwner(`The version on sale has no review notes to go on from.`, 'Add them in App Store Connect, from apps/apple/AppStore/listing.md.');
  disclosed(notes, updates, 'App Store Connect, with the version that is on sale (Edit, next to App Review Information)');
  for (const [name, text] of [['The review notes', notes], ['What’s New', whatsNew]]) if (Buffer.byteLength(text) > MOST) throw new NeedsOwner(`${name} for ${version} would be ${Buffer.byteLength(text)} bytes long, and Apple takes ${MOST}.`, 'Shorten the lines in apps/apple/AppStore/next.json, or your own notes in App Store Connect.');
  const stars = await achievements(apple, appId, resources).catch(e => { throw e.status === undefined ? new NeedsOwner(`The achievements in App Store Connect do not fit version ${version}: ${e.message}.`, 'See apps/apple/AppStore/game-center.md.') : e; });
  if (dry) return;

  const change = (method, type, path, data) => apple(method, path, { type, ...data }), link = (type, to) => ({ data: { type, id: to } });
  if (!v) v = { version, build: 0, id: (await change('POST', 'appStoreVersions', '/appStoreVersions', { attributes: { platform, versionString: version, copyright: sold.copyright, releaseType: 'AFTER_APPROVAL' }, relationships: { app: link('apps', appId) } })).data.id };
  made(v.id);
  if (v.version !== version) await change('PATCH', 'appStoreVersions', `/appStoreVersions/${v.id}`, { id: v.id, attributes: { versionString: version } });
  if (v.build !== build) await apple('PATCH', `/appStoreVersions/${v.id}/relationships/build`, { type: 'builds', id: file.id });
  const page = await words(v.id);
  if (!page.length) throw new Error(`Apple has not filled in version ${version} yet`);
  for (const l of page) if (l.attributes.whatsNew !== whatsNew) await change('PATCH', 'appStoreVersionLocalizations', `/appStoreVersionLocalizations/${l.id}`, { id: l.id, attributes: { whatsNew } });
  const sheet = await detail(v.id);
  if (!sheet) await change('POST', 'appStoreReviewDetails', '/appStoreReviewDetails', { attributes: { ...contact, notes }, relationships: { appStoreVersion: link('appStoreVersions', v.id) } });
  else if (sheet.attributes.notes !== notes) await change('PATCH', 'appStoreReviewDetails', `/appStoreReviewDetails/${sheet.id}`, { id: sheet.id, attributes: { notes } });
  // Each version says for itself whether it has Game Center. Without it, everybody's achievements and leaderboards would stop.
  if ((await part(sold.id, 'gameCenterAppVersion'))?.attributes.enabled) {
    const center = await part(v.id, 'gameCenterAppVersion') ?? (await change('POST', 'gameCenterAppVersions', '/gameCenterAppVersions', { relationships: { appStoreVersion: link('appStoreVersions', v.id) } })).data;
    if (!center.attributes.enabled) await change('PATCH', 'gameCenterAppVersions', `/gameCenterAppVersions/${center.id}`, { id: center.id, attributes: { enabled: true } });
  }
  const go = [['appStoreVersion', v.id], ...(await write(apple, stars)).map(s => ['gameCenterAchievementVersion', s])];

  const drafts = (await pages(apple, `/reviewSubmissions?filter[app]=${appId}&filter[platform]=${platform}&filter[state]=READY_FOR_REVIEW&limit=50`)).data;
  const draft = drafts[0]?.id ?? (await change('POST', 'reviewSubmissions', '/reviewSubmissions', { attributes: { platform }, relationships: { app: link('apps', appId) } })).data.id;
  const items = (await pages(apple, `/reviewSubmissions/${draft}/items?limit=200&include=appStoreVersion,gameCenterAchievementVersion`)).data, has = (i, kind) => i.relationships?.[kind]?.data?.id;
  if (drafts.length > 1 || items.some(i => has(i, 'appStoreVersion') !== v.id && !has(i, 'gameCenterAchievementVersion'))) throw new NeedsOwner(`Something else is in the draft that version ${version} would go to App Review with.`, 'Send it or remove it in App Store Connect, under App Review.');
  for (const [kind, one] of go) if (!items.some(i => has(i, kind) === one)) await change('POST', 'reviewSubmissionItems', '/reviewSubmissionItems', { relationships: { reviewSubmission: link('reviewSubmissions', draft), [kind]: link(`${kind}s`, one) } });
  await change('PATCH', 'reviewSubmissions', `/reviewSubmissions/${draft}`, { id: draft, attributes: { submitted: true } });
  for (let left = 6; ; left--) {   // it is only sent when Apple says so
    const is = (await look(apple, appId, platform)).versions.find(o => o.id === v.id)?.state;
    if (['WAITING_FOR_REVIEW', 'IN_REVIEW', ...APPROVED].includes(is)) return;
    if (!left) throw new Error(`Apple does not say yet that it has version ${version}, which is ${is}`);
    await wait(5000);
  }
}

/** Takes a version back that waits for its review, and says whether it did. One that is being looked at stays. */
export async function withdraw(apple, appId, platform, id) {
  const { data } = await pages(apple, `/reviewSubmissions?filter[app]=${appId}&filter[platform]=${platform}&filter[state]=WAITING_FOR_REVIEW&include=appStoreVersionForReview&limit=50`);
  const waiting = data.find(s => s.attributes.state === 'WAITING_FOR_REVIEW' && s.relationships?.appStoreVersionForReview?.data?.id === id);
  if (waiting) await apple('PATCH', `/reviewSubmissions/${waiting.id}`, { type: 'reviewSubmissions', id: waiting.id, attributes: { canceled: true } });
  return !!waiting;
}
