/* What the store job may do now, from what Apple, the live site, and Git say. No network, no clock, no files. Each answer is
   [what, why]. What Apple says is never trusted: a state that is not in these lists stops the platform. */
import { above } from '../../tools/store-list.mjs';
import { APPROVED, OPEN } from '../../apps/apple/scripts/next-version.mjs';

const HOUR = 3600e3, DAY = 24 * HOUR;
export const ON_SALE = 'READY_FOR_DISTRIBUTION', WAITING = 'WAITING_FOR_REVIEW';
export const DRAFT = ['PREPARE_FOR_SUBMISSION', 'READY_FOR_REVIEW'];
const DONE = [ON_SALE, 'REPLACED_WITH_NEW_VERSION'], MOVING = [WAITING, 'IN_REVIEW', 'ACCEPTED', 'PENDING_APPLE_RELEASE', 'PROCESSING_FOR_DISTRIBUTION'];
const SENT = [WAITING, 'IN_REVIEW', 'CANCELING', 'COMPLETING', 'COMPLETE'], QUESTION = 'UNRESOLVED_ISSUES', SUBMISSION = ['READY_FOR_REVIEW', QUESTION, ...SENT];

/** The version that is on sale, or undefined. Until there is one, nothing is written to Apple for that platform. */
export const onSale = ({ versions }) => versions.find(v => v.state === ON_SALE);
/** The version that is not out yet. */
export const open = ({ versions }) => versions.find(v => !DONE.includes(v.state));
/** Is this the version that the job was sending when it was last interrupted? Its number counts only while nobody can tell
    whether Apple made it. After a refusal Apple did not, so one with that number is somebody else's. */
export const ours = (v, sending) => !!v && !!sending && (v.id === sending.id || !sending.id && !sending.refused && v.version === sending.version);
/** The newest build that could follow the version on sale. Its number has to be above every version there is, but for the one
    that is still open, which it could replace. */
export const candidate = now => now.builds.filter(b => b.ready && b.number > onSale(now).build && now.versions.every(v => v === open(now) || above(b.version, v.version)))
  .sort((a, b) => b.number - a.number)[0];

/** What App Review last said about a build after the one on sale, which it sees before the public group gets it. */
const verdict = now => now.builds.filter(b => b.number > onSale(now).build && ['BETA_REJECTED', 'BETA_APPROVED', 'READY_FOR_BETA_TESTING', 'IN_BETA_TESTING'].includes(b.beta)).sort((a, b) => b.number - a.number)[0];
/** Has App Review refused something, or does it wait for an answer? Then nothing new goes live for this platform either. */
export const disputed = now => now.versions.some(v => /^(METADATA_)?REJECTED$/.test(v.state)) || now.submissions.some(s => s.state === QUESTION) || verdict(now)?.beta === 'BETA_REJECTED';

/** May the site's version go to TestFlight now? It is build `number`, and its game has been live since `since`. `last` is the
    newest build there, { number, at }, and `failed` a try that did not get to its end, { number, times, at }. */
export function forTestFlight({ number, since, last, changed, urgent, failed, now }) {
  if (failed && now - failed.at < (failed.times > 1 ? 6 : 1) * HOUR) return ['later', 'it went wrong a short while ago'];
  if (failed?.number === number) return ['build', 'again, from where it stopped'];
  if (last && number <= last.number || changed === 'nothing') return ['none', 'TestFlight has this game'];
  if (urgent) return ['build', 'Store: now'];
  if (now - since < HOUR) return ['later', 'this game has been live for less than an hour'];
  return last && now - last.at < DAY ? ['later', 'one build a day'] : ['build', changed];
}

/** What to do with a platform's App Store version. `on` is the switch in settings.json, `started` whether the first update was
    ever sent by the command, and `first` that this is the command. `changed` is what differs between the version on sale and
    the candidate, `outdated` that the site no longer stands by the candidate, and `live` whether other words and pictures reach
    the version on sale without a new one. */
export function forAppStore(now, { on, started, first, sending, changed, outdated, live, urgent, time }) {
  const sold = onSale(now), next = open(now), build = sold && candidate(now);
  if (!sold) return ['off', 'no version is on sale yet'];
  if (!on) return ['off', 'the switch in settings.json is off'];
  const odd = now.versions.find(v => ![...OPEN, ...APPROVED].includes(v.state)) || now.submissions.find(s => !SUBMISSION.includes(s.state));
  if (odd) return ['owner', `Apple calls something ${odd.state}, which the job does not know`];
  if (now.versions.some(v => /REMOVED_FROM_SALE|PENDING_CONTRACT/.test(v.old))) return ['owner', 'The app is not on sale at the moment'];
  if (now.submissions.some(s => s.state === QUESTION)) return ['owner', 'App Review has a question'];
  const busy = now.submissions.find(s => s.state !== 'COMPLETE');
  if (next && MOVING.includes(next.state)) return next.state === WAITING && urgent && started && !outdated && build?.number > next.build ? ['replace', `${next.version} is still waiting`] : ['wait', `${next.version} is ${next.state}`];
  if (next && !(ours(next, sending) && (DRAFT.includes(next.state) || next.state === 'DEVELOPER_REJECTED' && next.id === sending.id))) return ['owner', `Version ${next.version} is ${next.state}`];
  if (busy && SENT.includes(busy.state)) return ['wait', `a submission is ${busy.state}`];
  if (busy && !sending) return ['owner', 'There is a draft of a submission that the job did not make'];
  if (verdict(now)?.beta === 'BETA_REJECTED') return ['owner', `App Review refused build ${verdict(now).number} for TestFlight`];
  if (next && !build) return ['owner', `Version ${next.version} is ${next.state}, and no build fits it`];
  if (outdated) return ['later', 'the site took back or repaired something in this build, and the next one goes instead'];
  if (next) return ['finish', `${next.version} is ${next.state}`];
  if (!build || changed === 'nothing') return ['none', 'TestFlight has nothing newer for the App Store'];
  if (!started && !first) return ['first', 'the first update is sent by a command'];
  if (changed === 'content' && live) return ['none', 'only words and pictures changed, and those go live'];
  const wait = urgent || first ? 0 : changed === 'content' ? 7 * DAY : 3 * DAY, last = Math.max(0, ...now.submissions.map(s => s.at));
  return time - last < wait ? ['later', `the last one was sent less than ${wait / DAY} days ago`] : ['submit', changed];
}
