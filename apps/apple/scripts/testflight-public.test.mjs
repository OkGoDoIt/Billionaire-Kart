import assert from 'node:assert/strict';
import test from 'node:test';
import { look, problems, release } from './testflight-public.mjs';

/** App Store Connect with one build of one platform. `answers` are the states Apple goes through once it is asked for a review. */
function connect({ answers = ['WAITING_FOR_BETA_REVIEW', 'IN_BETA_TESTING'], ...change } = {}) {
  const now = { given: false, external: 'READY_FOR_BETA_SUBMISSION', review: undefined, notes: { 'en-US': 'New', vi: 'Mới' }, processingState: 'VALID', lost: false, ...change };
  const writes = [];
  const older = { id: 'older', version: '3008', external: 'IN_BETA_TESTING', review: 'APPROVED' };
  const apple = async (method, path, data) => {
    if (method === 'POST') {
      writes.push(path);
      if (path === '/betaGroups/friends/relationships/builds') { assert.deepEqual(data, [{ type: 'builds', id: 'new' }]); now.given = true; }
      else if (path === '/betaAppReviewSubmissions') {
        assert.equal(data.relationships.build.data.id, 'new'); assert.ok(now.given && !now.review);
        now.review = 'WAITING_FOR_REVIEW';
        if (now.lost) throw Error('the answer was lost');
      } else assert.fail(path);
      return null;
    }
    if (path === '/apps/app/betaAppReviewDetail') return { data: { attributes: { notes: 'It does not download code. Our server can send corrected wording.' } } };
    if (path.includes('/betaBuildLocalizations')) return { data: Object.entries(now.notes).map(([locale, whatsNew]) => ({ attributes: { locale, whatsNew } })) };
    if (path.includes('buildBundles')) return { included: [{ type: 'buildBundles', attributes: { bundleType: 'APP', locales: ['en', 'vi'] } }] };
    assert.match(path, /^\/builds\?filter\[app\]=app&filter\[preReleaseVersion\.platform\]=IOS&/);
    if (now.review && path.includes('filter[version]') && answers.length) now.external = answers.shift();
    const rows = path.includes('filter[version]=3040') ? [{ id: 'new', version: '3040', ...now }] : [...now.given ? [{ id: 'new', version: '3040', ...now }] : [], older];
    const link = (type, id) => ({ data: { type, id } });
    return {
      data: rows.map(r => ({ id: r.id, attributes: { version: r.version, processingState: r.processingState, expired: false, buildAudienceType: 'APP_STORE_ELIGIBLE' },
        relationships: { buildBetaDetail: link('details', r.id), betaAppReviewSubmission: r.review ? link('reviews', r.id) : { data: null }, preReleaseVersion: link('versions', '1') } })),
      included: [{ type: 'versions', id: '1', attributes: { version: '1.0.0' } }, ...rows.flatMap(r => [
        { type: 'details', id: r.id, attributes: { internalBuildState: 'IN_BETA_TESTING', externalBuildState: r.external } }, { type: 'reviews', id: r.id, attributes: { betaReviewState: r.review } }])],
    };
  };
  const again = () => look(apple, 'app', 'ios', '3040', 'friends');
  return { apple, now, writes, again, release: () => release(apple, again, { group: 'friends', wait: async () => {} }) };
}
const BOTH = ['/betaGroups/friends/relationships/builds', '/betaAppReviewSubmissions'];

test('one run takes a build to the public, and every later run changes nothing', async () => {
  const first = connect();
  assert.equal((await first.again()).out.version, '3008');
  await first.release();
  assert.deepEqual(first.writes, BOTH);
  assert.equal((await first.again()).out.version, '3040');
  await first.release();
  assert.deepEqual(first.writes, BOTH);

  // An interrupted run, a lost answer, and a build that Apple lets through without a review.
  const halfway = connect({ given: true }); await halfway.release(); assert.deepEqual(halfway.writes, [BOTH[1]]);
  const lost = connect({ lost: true }); await lost.release(); assert.deepEqual(lost.writes, BOTH);
  const known = connect({ external: 'IN_BETA_TESTING' }); await known.release(); assert.deepEqual(known.writes, [BOTH[0]]);

  // It is only confirmed when the public has it.
  await assert.rejects(connect({ answers: ['WAITING_FOR_BETA_REVIEW'] }).release(), /WAITING_FOR_BETA_REVIEW\. Run this again later/);
  await assert.rejects(connect({ answers: ['BETA_REJECTED'] }).release(), /BETA_REJECTED\.$/);
});

test('a build goes out only when it is processed, current, and described in every language of the game', async () => {
  const expected = { number: '3040', marketing: '1.0.0', notes: { 'en-US': 'New', vi: 'Mới' }, languages: ['en', 'vi'], appId: 'app' };
  const why = async (change, want = {}) => { const c = connect(change), list = await problems(c.apple, await c.again(), { ...expected, ...want }); assert.deepEqual(c.writes, []); return list.join('; '); };
  assert.equal(await why(), '');
  assert.match(await why({ processingState: 'PROCESSING' }), /PROCESSING/);
  assert.match(await why({ external: 'MISSING_EXPORT_COMPLIANCE' }), /MISSING_EXPORT_COMPLIANCE/);
  assert.match(await why({ notes: { 'en-US': 'New' } }), /missing or different in vi$/);
  assert.match(await why({}, { notes: { 'en-US': 'New' } }), /no notes in vi/);
  assert.match(await why({}, { marketing: '1.1.0' }), /1\.0\.0, not 1\.1\.0/);
  assert.match(await why({}, { number: '2992' }), /newer one, 3008/);
  assert.match(await why({}, { languages: ['en', 'vi', 'th'] }), /missing languages: th/);
  assert.equal(await why({}, { updates: 'content' }), '');
  assert.match(await why({}, { updates: 'fixes' }), /review notes do not say so/);
  const none = connect();
  assert.deepEqual(await problems(none.apple, { out: undefined }, expected), ['Apple has no build 3040']);
});
