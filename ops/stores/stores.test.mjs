/* The store job against a pretend App Store Connect, a real little Git history, and a clock of its own. What matters most:
   nothing is written to Apple before a version is on sale, and no lost answer ever makes a second submission. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { NeedsOwner, disclosed, reviewNotes } from '../../apps/apple/scripts/appstore.mjs';
import { APPROVED, OPEN } from '../../apps/apple/scripts/next-version.mjs';
import { forAppStore, forTestFlight } from './decide.mjs';
import { checkTexts, history } from './history.mjs';
import { read } from './tell.mjs';
import { tick } from './tick.mjs';

const HOUR = 3600e3, DAY = 24 * HOUR, NOW = Date.parse('2027-01-20T12:00:00Z'), RACE = '09c965257ce548';
const scratch = mkdtempSync(join(tmpdir(), 'bk-stores-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));

/* A game with these commits: 1 the one on sale, 2 a new mode with new sentences, 3 a repair of it, 4 only a translation,
   5 only the website. A commit's number is its build number. */
const root = join(scratch, 'game'), git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: root, encoding: 'utf8' }).trim();
const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
const achievement = line => JSON.stringify({ resources: { achievements: [{ vendorIdentifier: 'bk.ach.one', points: 30 }], achievementLocalizations: { 'bk.ach.one': [{ locale: 'en-US', name: 'One', beforeEarnedDescription: line, afterEarnedDescription: line }] } } });
const PROJECT = updates => `settings:\n  BK_GAME_UPDATES: "NO"\ntargets:\n  BillionaireKart-iOS:\n    BK_GAME_UPDATES: "${updates}"\n  BillionaireKart-macOS:\n    type: application\n`;
const commits = [];
const commit = (message, files) => { for (const [path, text] of Object.entries(files)) put(path, text); git('add', '-A'); git('commit', '-qm', message); commits.push(git('rev-parse', 'HEAD')); };
mkdirSync(root); git('init', '-qb', 'main');
commit('The one on sale', { 'src/main.js': '1', 'i18n/sources/game.json': '["Race"]', 'editions/store/gameCenterResources.json': achievement('Finish a race.'), 'apps/apple/project.yml': PROJECT('NO') });
commit('A ghost mode', { 'src/main.js': '2', 'apps/apple/project.yml': PROJECT('CONTENT'), 'i18n/sources/game.json': '["Race","Ghost mode"]', 'editions/store/gameCenterResources.json': achievement('Win a race.') });
commit('Repair the ghost mode', { 'src/main.js': '3' });
commit('A better translation', { 'i18n/locales/de/game.json': '{"Race":"Rennen"}' });
commit('A page of the website', { 'home.html': '1' });
const [c1, c2, c3, c4, c5] = commits, OWNERS = 'The owner’s notes. Our server can send corrected wording.';
const GHOST = { since: c2, whatsNew: 'Race your own ghost.', review: 'Ghost mode: Time Trial, then Ghost.' }, FIXES = { whatsNew: 'Repairs.' };

/** Build 6: one more commit after the fifth, which main does not have. */
const aside = message => { git('checkout', '-q', '--detach', c5); put('src/main.js', message); git('commit', '-qam', message); const made = git('rev-parse', 'HEAD'); git('checkout', '-q', 'main'); return made; };

/** App Store Connect for this app. `versions` and so on are what it starts with, and `lose` is the number of the change whose
    answer gets lost, after Apple has made it or, with `made` false, before. Any change is written down. */
function connect({ versions = {}, submissions = [], builds = {}, live = 'Finish a race.', lose = 0, made = true, refuse = () => false, words = 'en-US' } = {}) {
  let ids = 0;
  const id = kind => `${kind}-${++ids}`, writes = [], row = (type, r, attributes, rel = {}) => ({ type, id: r.id, attributes, relationships: Object.fromEntries(Object.entries(rel).map(([k, [t, i]]) => [k, { data: Array.isArray(i) ? i.map(x => ({ type: t, id: x })) : i ? { type: t, id: i } : null }])) });
  const db = { versions: [], builds: [], drafts: [], stars: [{ id: 's1', version: 1, state: 'LIVE', text: { id: 't1', line: live } }] };
  for (const [platform, list] of Object.entries(builds)) for (const [number, version, at = NOW - 2 * DAY, state = 'VALID', beta = 'IN_BETA_TESTING'] of list) db.builds.push({ id: `b-${platform}-${number}`, platform, number, version, at, state, beta });
  for (const [platform, list] of Object.entries(versions)) for (const [version, state, build, old] of list) db.versions.push({ id: id('v'), platform, version, state, old, build: build && `b-${platform}-${build}`, whatsNew: null, notes: OWNERS, center: true });
  for (const [platform, state, at] of submissions) db.drafts.push({ id: id('d'), platform, state, at, items: state === 'COMPLETE' ? [] : db.versions.filter(v => v.platform === platform && v.state !== 'READY_FOR_DISTRIBUTION').map(v => ['appStoreVersion', v.id]) });
  const find = (list, key) => list.find(r => r.id === key) || assert.fail(`no ${key}`), text = r => row('gameCenterAchievementLocalizations', r, { locale: 'en-US', name: 'One', beforeEarnedDescription: r.line, afterEarnedDescription: r.line });

  function get(url) {
    const { pathname: path, searchParams: q } = new URL(url, 'https://apple'), page = (data, included = []) => ({ data, included }), part = path.split('/').slice(1), platform = q.get('filter[platform]') || q.get('filter[preReleaseVersion.platform]');
    if (path === '/apps/app/appStoreVersions') return page(db.versions.filter(v => v.platform === platform).map(v => row('appStoreVersions', v, { versionString: v.version, appVersionState: v.state, appStoreState: v.old || 'READY_FOR_SALE', copyright: '2026' }, { build: ['builds', v.build] })), db.builds.map(b => row('builds', b, { version: String(b.number) })));
    if (path === '/reviewSubmissions') return page(db.drafts.filter(d => d.platform === platform && (!q.get('filter[state]') || d.state === q.get('filter[state]'))).map(d => row('reviewSubmissions', d, { state: d.state, submittedDate: d.at && new Date(d.at).toISOString() }, { appStoreVersionForReview: ['appStoreVersions', d.items.find(([k]) => k === 'appStoreVersion')?.[1]] })));
    if (path === '/builds') return page(db.builds.filter(b => b.platform === platform).sort((a, b) => b.at - a.at).map(b => row('builds', b, { version: String(b.number), processingState: b.state, buildAudienceType: 'APP_STORE_ELIGIBLE', uploadedDate: new Date(b.at).toISOString() }, { preReleaseVersion: ['preReleaseVersions', `p-${b.version}`], buildBetaDetail: ['buildBetaDetails', b.id] })), db.builds.flatMap(b => [{ type: 'preReleaseVersions', id: `p-${b.version}`, attributes: { version: b.version } }, { type: 'buildBetaDetails', id: b.id, attributes: { externalBuildState: b.beta } }]));
    if (part[0] === 'appStoreVersions' && part[2] === 'appStoreVersionLocalizations') return page([{ id: `w-${part[1]}`, attributes: { locale: words, whatsNew: find(db.versions, part[1]).whatsNew } }]);
    if (part[0] === 'appStoreVersions' && part[2] === 'appStoreReviewDetail') { const { notes } = find(db.versions, part[1]); return { data: notes === null ? null : { id: `n-${part[1]}`, attributes: { contactPhone: '1', notes } } }; }
    if (part[0] === 'appStoreVersions' && part[2] === 'gameCenterAppVersion') { const { center } = find(db.versions, part[1]); if (center === undefined) throw Object.assign(new Error('404'), { status: 404 }); return { data: { id: `g-${part[1]}`, attributes: { enabled: center } } }; }
    if (part[0] === 'reviewSubmissions' && part[2] === 'items') return page(find(db.drafts, part[1]).items.map(([kind, one], i) => row('reviewSubmissionItems', { id: `i${i}` }, { state: 'READY_FOR_REVIEW' }, { [kind]: [`${kind}s`, one] })));
    if (path === '/apps/app/gameCenterDetail') return { data: { id: 'gc' } };
    if (path === '/gameCenterDetails/gc/gameCenterAchievements') return page([{ id: 'a1', attributes: { vendorIdentifier: 'bk.ach.one', points: 5, archived: false } }]);
    if (path === '/v2/gameCenterAchievements/a1/versions') return page(db.stars.map(s => row('gameCenterAchievementVersions', s, { version: s.version, state: s.state }, { localizations: ['gameCenterAchievementLocalizations', [s.text.id]] })), db.stars.map(s => text(s.text)));
    assert.fail(`GET ${url}`);
  }
  function change(method, path, data) {
    const part = path.split('/').slice(1), rel = name => data.relationships[name].data.id, what = `${method} ${part[0] === 'v2' ? part[1] : part[0]}${part[2] === 'relationships' ? ' build' : ''}`;
    if (what === 'POST appStoreVersions') {
      assert.ok(!db.versions.some(v => v.platform === data.attributes.platform && v.version === data.attributes.versionString), 'a second version'); assert.equal(data.attributes.releaseType, 'AFTER_APPROVAL');
      const v = { id: id('v'), platform: data.attributes.platform, version: data.attributes.versionString, state: 'PREPARE_FOR_SUBMISSION', build: null, whatsNew: null, notes: null }; db.versions.push(v); return { data: { id: v.id } };
    }
    if (what === 'PATCH appStoreVersions') { find(db.versions, part[1]).version = data.attributes.versionString; return {}; }
    if (what === 'PATCH appStoreVersions build') { find(db.versions, part[1]).build = find(db.builds, data.id).id; return null; }
    if (what === 'PATCH appStoreVersionLocalizations') { find(db.versions, part[1].slice(2)).whatsNew = data.attributes.whatsNew; return {}; }
    if (what === 'POST appStoreReviewDetails') { const v = find(db.versions, rel('appStoreVersion')); assert.ok(v.notes === null && data.attributes.contactPhone === '1'); v.notes = data.attributes.notes; return {}; }
    if (what === 'PATCH appStoreReviewDetails') { find(db.versions, part[1].slice(2)).notes = data.attributes.notes; return {}; }
    if (what === 'POST gameCenterAppVersions') { const v = find(db.versions, rel('appStoreVersion')); assert.equal(v.center, undefined); v.center = false; return { data: { id: `g-${v.id}`, attributes: { enabled: false } } }; }
    if (what === 'PATCH gameCenterAppVersions') { find(db.versions, part[1].slice(2)).center = data.attributes.enabled; return {}; }
    if (what === 'POST gameCenterAchievementVersions') { assert.equal(rel('achievement'), 'a1'); const last = db.stars.at(-1); assert.equal(last.state, 'LIVE', 'a second version of an achievement'); db.stars.push({ id: 's2', version: 2, state: 'PREPARE_FOR_SUBMISSION', text: { id: 't2', line: last.text.line } }); return {}; }
    if (what === 'PATCH gameCenterAchievementLocalizations') { const s = db.stars.find(s => s.text.id === part[2]); assert.notEqual(s.state, 'LIVE'); s.text.line = data.attributes.beforeEarnedDescription; return {}; }
    if (what === 'POST reviewSubmissions') { assert.ok(!db.drafts.some(d => d.platform === data.attributes.platform && d.state === 'READY_FOR_REVIEW'), 'a second draft'); const d = { id: id('d'), platform: data.attributes.platform, state: 'READY_FOR_REVIEW', items: [] }; db.drafts.push(d); return { data: { id: d.id } }; }
    if (what === 'POST reviewSubmissionItems') {
      const d = find(db.drafts, rel('reviewSubmission')), kind = Object.keys(data.relationships).find(k => k !== 'reviewSubmission'), one = data.relationships[kind].data; assert.equal(one.type, `${kind}s`);
      assert.ok(!d.items.some(([, i]) => i === one.id), 'the same item twice'); d.items.push([kind, one.id]); find(kind === 'appStoreVersion' ? db.versions : db.stars, one.id).state = 'READY_FOR_REVIEW'; return {};
    }
    if (what === 'PATCH reviewSubmissions') {
      const d = find(db.drafts, part[1]), all = state => { for (const [kind, i] of d.items) find(kind === 'appStoreVersion' ? db.versions : db.stars, i).state = state; };
      if (data.attributes.canceled) { assert.equal(d.state, 'WAITING_FOR_REVIEW'); d.state = 'COMPLETE'; all('DEVELOPER_REJECTED'); } else { assert.equal(d.state, 'READY_FOR_REVIEW', 'sent twice'); d.state = 'WAITING_FOR_REVIEW'; d.at = NOW; all('WAITING_FOR_REVIEW'); }
      return {};
    }
    assert.fail(what);
  }
  const apple = async (method, path, data) => {
    if (method === 'GET') return get(path);
    world.tried++;
    const lost = () => { lose = 0; return Object.assign(new Error('the answer was lost'), { status: 0 }); };
    if (writes.length + 1 === lose && !made) throw lost();
    if (refuse(method, path)) throw Object.assign(new Error(`${method} ${path}: 409 Apple’s own words`), { status: 409 });
    const kind = `${method} ${path.replace(/\/(v|w|n|d|g)-[\w-]+/g, '').replace(/^\/(v2\/)?/, '').replace(/\/t2$/, '')}`;
    writes.push(kind);
    const answer = change(method, path, data);
    if (writes.length === lose) throw lost();
    return answer;
  };
  const world = { apple, writes, db, tried: 0 };
  return world;
}

/** The job in a folder of its own. wake() returns what is in needs-owner.json afterwards. */
function job(asc, { on = true, started = ['IOS', 'MAC_OS'], notes = [GHOST, FIXES], site = c5, built = true } = {}) {
  const dir = mkdtempSync(join(scratch, 'job-')), told = [], scripts = [], lived = [], said = [], lines = commits.map((commit, i) => ({ store: 'testflight', version: `1.0.${i ? 1 : 0}-${i + 1}`, commit, race: RACE, at: 1 }));
  if (on !== null) writeFileSync(join(dir, 'settings.json'), JSON.stringify({ appStore: on }));
  if (started) writeFileSync(join(dir, 'state.json'), JSON.stringify({ started }));
  const wake = (more = {}) => {
    return tick({ root, dir, apple: asc.apple, appId: 'app', time: NOW, wait: async () => {}, notify: p => told.push(p.what), say: t => said.push(t),
      site: async () => ({ commit: site, health: { ok: true, race: 'ffffffffffffff', kept: [RACE] }, notes: JSON.stringify(notes) }), live: async o => { lived.push(o.onSale.map(s => `${s.platform} ${s.version} ${s.commit}`).join()); return []; },
      script: async (...a) => { scripts.push(a.join(' ')); if (!built) throw new Error('it did not build'); },
      list: { registered: () => structuredClone(lines), add: e => { const had = lines.find(l => l.store === e.store && l.version === e.version && l.commit === e.commit); if (had) Object.assign(had, e); else lines.push({ at: NOW / 1000, ...e }); } }, ...more });
  };
  return { wake, dir, told, scripts, lived, said, lines, state: () => read(join(dir, 'state.json'), {}) };
}
const SOLD = ['1.0.0', 'READY_FOR_DISTRIBUTION', 1], LONG_AGO = NOW - 4 * DAY;
/** The iPhone version is on sale, and build 3 is on TestFlight as 1.0.1. */
const usual = (more = {}) => connect({ versions: { IOS: [SOLD] }, submissions: [['IOS', 'COMPLETE', LONG_AGO]], builds: { IOS: [[1, '1.0.0'], [3, '1.0.1']], MAC_OS: [[1, '1.0.0'], [3, '1.0.1']] }, ...more });
const ALL = ['POST appStoreVersions', 'PATCH appStoreVersions/relationships/build', 'PATCH appStoreVersionLocalizations', 'POST appStoreReviewDetails', 'POST gameCenterAppVersions', 'PATCH gameCenterAppVersions', 'POST gameCenterAchievementVersions', 'PATCH gameCenterAchievementLocalizations', 'POST reviewSubmissions', 'POST reviewSubmissionItems', 'POST reviewSubmissionItems', 'PATCH reviewSubmissions'];

/** From now on, nothing may be changed there. The job would swallow an error, so a try is counted too. */
const readOnly = asc => { const real = asc.apple; asc.apple = async (method, ...rest) => { if (method !== 'GET') { asc.tried++; throw new Error(`${method} ${rest[0]}`); } return real(method, ...rest); }; };

test('22 December 2026: nothing at all is written, whatever is switched on', async () => {
  const today = () => connect({ versions: { IOS: [['1.0.0', 'WAITING_FOR_REVIEW', 1]], MAC_OS: [['1.0.0', 'REJECTED', 1]] }, submissions: [['IOS', 'WAITING_FOR_REVIEW', LONG_AGO], ['MAC_OS', 'UNRESOLVED_ISSUES', LONG_AGO]], builds: { IOS: [[1, '1.0.0'], [3, '1.0.1']], MAC_OS: [[1, '1.0.0'], [3, '1.0.1']] } });
  for (const more of [{}, { first: true }, { looking: true }]) {
    const asc = today(), j = job(asc); readOnly(asc);
    let asked = 0;
    assert.deepEqual(await j.wake({ ...more, site: async () => { asked++; } }), []);
    assert.equal(asked, 0, 'it is over once Apple has answered');
    assert.deepEqual([asc.tried, j.scripts, j.lived, j.told, j.lines.length], [0, [], [], [], 5]);
  }
  // the same with every state Apple has short of being on sale, and one it may add
  for (const state of [...OPEN, ...APPROVED.filter(s => s !== 'READY_FOR_DISTRIBUTION'), 'SOMETHING_NEW', '']) {
    const asc = connect({ versions: { IOS: [['1.0.0', state, 1]] }, builds: { IOS: [[3, '1.0.1']] } }), j = job(asc, { site: c5 });
    await j.wake(); await j.wake({ first: true });
    assert.deepEqual([asc.writes, j.scripts, j.lived], [[], [], []], state);
  }
});

test('a platform starts with its own approval, and its App Store part with the switch and the command', async () => {
  const both = () => usual({ versions: { IOS: [SOLD], MAC_OS: [['1.0.0', 'REJECTED', 1]] }, submissions: [['IOS', 'COMPLETE', LONG_AGO], ['MAC_OS', 'UNRESOLVED_ISSUES', LONG_AGO]] });
  for (const [options, more] of [[{ on: false }, { first: true }], [{ on: null }, { first: true }], [{ on: 'yes' }, { first: true }], [{ started: null }, {}]]) {
    const asc = both(), j = job(asc, options); await j.wake(more); await j.wake(more);
    assert.deepEqual([asc.writes, j.told], [[], []], JSON.stringify(options));
  }
  const asc = both(), j = job(asc, { started: null });
  assert.deepEqual(await j.wake({ first: true }), []);
  assert.deepEqual(asc.writes, ALL);
  assert.deepEqual([j.state().started, j.lived, j.scripts], [['IOS'], [], []]);
  const v = asc.db.versions.find(v => v.version === '1.0.1');
  assert.deepEqual([v.platform, v.state, v.build, v.whatsNew], ['IOS', 'WAITING_FOR_REVIEW', 'b-IOS-3', '• Race your own ghost.']);
  assert.equal(v.notes, OWNERS + '\n\nNew in this version\n• Ghost mode: Time Trial, then Ghost.');
  // the achievement whose rule changed went along, with the words of this version
  assert.deepEqual(asc.db.stars.map(s => [s.state, s.text.line]), [['LIVE', 'Finish a race.'], ['WAITING_FOR_REVIEW', 'Win a race.']]);
  assert.deepEqual(j.lines.filter(l => l.store === 'appstore').map(l => [l.version, l.commit, !!l.sale]), [['1.0.0', c1, true], ['1.0.1', c3, false]]);
  // and from then on it is only waiting
  await j.wake(); assert.deepEqual(asc.writes, ALL);
  assert.deepEqual(j.lived, [`IOS 1.0.0 ${c1}`]);
});

test('an answer that is lost at any step ends in exactly one submission', async () => {
  for (let lose = 1; lose <= ALL.length; lose++) for (const made of [true, false]) {
    const asc = usual({ lose, made }), j = job(asc), name = `change ${lose}, ${made ? 'made' : 'not made'}`;
    for (let i = 0; i < 4; i++) assert.deepEqual(await j.wake(), [], name);
    assert.deepEqual(asc.writes, ALL, name);
    assert.equal(j.state().sending?.IOS, undefined, name);
  }
});

test('a version on its way is left alone, and "Store: now" replaces only one that waits', async () => {
  const c6 = aside('It did not start\n\nStore: now'), world = (state, submission) => usual({ versions: { IOS: [SOLD, ['1.0.1', state, 3]] }, submissions: [['IOS', submission, NOW - HOUR]], builds: { IOS: [[1, '1.0.0'], [3, '1.0.1'], [6, '1.0.1']] } });
  const calm = usual({ versions: { IOS: [SOLD, ['1.0.1', 'WAITING_FOR_REVIEW', 3]] }, submissions: [['IOS', 'WAITING_FOR_REVIEW', NOW - HOUR]], builds: { IOS: [[1, '1.0.0'], [3, '1.0.1'], [4, '1.0.1']] } });
  assert.deepEqual(await job(calm).wake(), []); assert.deepEqual(calm.writes, [], 'nobody said that it cannot wait');
  for (const [state, submission] of [['IN_REVIEW', 'IN_REVIEW'], ['PENDING_APPLE_RELEASE', 'COMPLETING'], ['ACCEPTED', 'IN_REVIEW'], ['PROCESSING_FOR_DISTRIBUTION', 'COMPLETE']]) {
    const asc = world(state, submission), j = job(asc, { site: c6 }); j.lines.push({ store: 'testflight', version: '1.0.1-6', commit: c6, race: RACE, at: 1 });
    assert.deepEqual(await j.wake(), [], state); assert.deepEqual(asc.writes, [], state);
  }
  // what waits was put together by hand, from a build nobody knows: it may have the repair, so it keeps its place
  const byHand = world('WAITING_FOR_REVIEW', 'WAITING_FOR_REVIEW'), h = job(byHand, { site: c6 }); h.lines.splice(2, 1); h.lines.push({ store: 'testflight', version: '1.0.1-6', commit: c6, race: RACE, at: 1 });
  assert.deepEqual(await h.wake(), []); assert.deepEqual(byHand.writes, []);
  for (const lose of [0, 1, 2]) {
    const asc = world('WAITING_FOR_REVIEW', 'WAITING_FOR_REVIEW'), j = job(asc, { site: c6 }); j.lines.push({ store: 'testflight', version: '1.0.1-6', commit: c6, race: RACE, at: 1 });
    asc.db.stars.push({ id: 's2', version: 2, state: 'WAITING_FOR_REVIEW', text: { id: 't2', line: 'Win a race.' } }); asc.db.drafts[0].items.push(['gameCenterAchievementVersion', 's2']);
    const real = asc.apple; let n = 0; asc.apple = async (method, ...rest) => { const a = await real(method, ...rest); if (method !== 'GET' && ++n === lose) throw Object.assign(new Error('the answer was lost'), { status: 0 }); return a; };
    for (let i = 0; i < 4; i++) assert.deepEqual(await j.wake(), []);
    assert.deepEqual(asc.writes.filter(w => w === 'PATCH reviewSubmissions').length, 2, 'taken back once and sent once');
    assert.deepEqual(asc.db.versions.map(v => [v.version, v.state, v.build]), [['1.0.0', 'READY_FOR_DISTRIBUTION', 'b-IOS-1'], ['1.0.1', 'WAITING_FOR_REVIEW', 'b-IOS-6']]);
    assert.equal(asc.db.stars.at(-1).state, 'WAITING_FOR_REVIEW', 'its achievement goes back along with it');
  }
});

test('a person decides about every rejection, question, unknown state, and strange draft: no change, and one message', async () => {
  const cases = [
    ...['REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY', 'DEVELOPER_REJECTED', 'PENDING_DEVELOPER_RELEASE', 'WAITING_FOR_EXPORT_COMPLIANCE', 'PREPARE_FOR_SUBMISSION', 'READY_FOR_REVIEW', 'SOMETHING_NEW', 'x; y'].map(state => ({ versions: { IOS: [SOLD, ['1.0.1', state, 3]] } })),
    ...['UNRESOLVED_ISSUES', 'READY_FOR_REVIEW', 'SOMETHING_NEW'].map(state => ({ submissions: [['IOS', state, LONG_AGO]] })),
    ...['REMOVED_FROM_SALE', 'DEVELOPER_REMOVED_FROM_SALE', 'PENDING_CONTRACT'].map(old => ({ versions: { IOS: [[...SOLD, old]] } })),
    { words: 'de-DE' }, { live: 'Finish a race.', stars: 'REJECTED' }, { live: 'Finish a race.', stars: 'SOMETHING_NEW' },
  ];
  for (const { stars, ...world } of cases) {
    const asc = usual(world), j = job(asc), name = JSON.stringify({ ...world, stars });
    if (stars) asc.db.stars[0].state = stars;
    const list = await j.wake(); await j.wake();
    assert.deepEqual(asc.writes, [], name);
    assert.equal(list.length, 1, name); assert.ok(list[0].platform === 'iPhone and iPad' && list[0].what && list[0].nextStep && Date.parse(list[0].at), name);
    assert.deepEqual([j.told.length, read(join(j.dir, 'needs-owner.json')).length], [1, 1], name);
  }
  // it is off the list as soon as it is settled, and the other platform goes on all the time
  const asc = usual({ versions: { IOS: [SOLD, ['1.0.1', 'REJECTED', 3]], MAC_OS: [SOLD] }, submissions: [['IOS', 'UNRESOLVED_ISSUES', LONG_AGO], ['MAC_OS', 'COMPLETE', LONG_AGO]] }), j = job(asc);
  assert.equal((await j.wake()).length, 1); assert.deepEqual(asc.writes, ALL);
  assert.equal(asc.db.versions.at(-1).platform, 'MAC_OS');
  asc.db.versions[1].state = 'IN_REVIEW'; asc.db.drafts[0].state = 'IN_REVIEW';
  assert.deepEqual(await j.wake(), []); assert.equal(asc.writes.length, ALL.length);
});

test('Apple refuses a step, or does not let the job in', async () => {
  const no = usual({ refuse: (method, path) => path === '/reviewSubmissionItems' }), j = job(no);
  const [entry] = await j.wake(); assert.match(entry.what, /refused version 1\.0\.1/); assert.ok(!JSON.stringify(entry).includes('own words'), 'what Apple wrote stays in the log');
  const before = no.writes.length; assert.equal((await j.wake()).length, 1); assert.equal(no.writes.length, before, 'not again on the same day');
  assert.equal((await j.wake({ time: NOW + 2 * DAY })).length, 1); assert.equal(j.told.length, 1);
  const locked = usual(), k = job(locked); locked.apple = async () => { throw Object.assign(new Error('403'), { status: 403 }); };
  const shut = await k.wake(); assert.ok(shut.length === 1 && /agreement/.test(shut[0].what));
  // an answer about the Mac that makes no sense does not hold up the iPhone
  const odd = usual({ versions: { IOS: [SOLD], MAC_OS: [['one', 'READY_FOR_DISTRIBUTION', 1]] } }); assert.deepEqual(await job(odd).wake(), []); assert.deepEqual(odd.writes, ALL);
  const down = usual(), l = job(down), real = down.apple; down.apple = async () => { throw Object.assign(new Error('nobody answers'), { status: 0 }); };
  assert.deepEqual(await l.wake(), []); assert.deepEqual(await l.wake({ time: NOW + 23 * HOUR }), []); assert.equal((await l.wake({ time: NOW + 25 * HOUR })).length, 2);
  down.apple = real; assert.deepEqual(await l.wake({ time: NOW + 26 * HOUR }), []);
});

test('nothing goes to App Review that nobody described, or that could not be played online', async () => {
  for (const [notes, why] of [[[], /has new texts.*A ghost mode/], [[FIXES], /has new texts/], [[{ ...GHOST, since: c3 }], /has new texts/], [[{ ...GHOST, since: 'abcdef1' }], /a commit that is not there/], [[{ since: c2 }], /not complete/], ['x', /cannot be used/]]) {
    const asc = usual(), j = job(asc, { notes }), list = await j.wake();
    assert.match(list[0]?.what || '', why); assert.deepEqual(asc.writes, []);
  }
  const offline = usual(), j = job(offline);
  await j.wake({ site: async () => ({ commit: c5, health: { ok: true, race: 'ffffffffffffff', kept: [] }, notes: JSON.stringify([GHOST]) }) });
  assert.deepEqual(offline.writes, []);
  const unlisted = usual(), k = job(unlisted); k.lines.splice(2, 1);
  assert.match((await k.wake())[0].what, /Build 3 is not on the list/); assert.deepEqual(unlisted.writes, []);
  const long = usual(), l = job(long, { notes: [{ ...GHOST, review: 'x'.repeat(4000) }] });
  assert.match((await l.wake())[0].what, /4000/); assert.deepEqual(long.writes, []);
  assert.deepEqual([reviewNotes('Mine.\n\nNew in this version\n• Old.', []), reviewNotes('Mine.\r\n\r\nNew in this version\r\n• Old.', ['New.'])], ['Mine.', 'Mine.\n\nNew in this version\n• New.']);
});

test('what Git says: the kind of change, the words, and "Store: now"', () => {
  const h = history(root);
  assert.deepEqual([h.changed(c1, c2), h.changed(c3, c4), h.changed(c4, c5), h.changed(undefined, c5)], ['code', 'content', 'nothing', 'code']);
  assert.deepEqual([h.takes(c1, 'IOS'), h.takes(c2, 'IOS'), h.takes(c2, 'MAC_OS')], [null, 'content', null]);
  const texts = (from, to, only, ...list) => h.texts(from, to, only, JSON.stringify(list));
  assert.deepEqual(texts(c1, c3, 'ios', GHOST, FIXES), { whatsNew: '• Race your own ghost.', review: [GHOST.review] });
  assert.deepEqual(texts(c2, c5, 'ios', GHOST, FIXES), { whatsNew: 'Repairs.', review: [] });
  assert.deepEqual([texts(c1, c3, 'ios', { ...GHOST, only: 'ios' }, FIXES).review.length, texts(c1, c3, 'mac', { ...GHOST, only: 'ios' }, FIXES)], [1, { whatsNew: 'Repairs.', review: [] }]);
  assert.deepEqual(texts(c1, c3, 'ios', { since: c2, review: false }, FIXES), { whatsNew: 'Repairs.', review: [] }, 'somebody looked, and it does not show in this app');
  assert.throws(() => texts(c2, c5, 'ios', GHOST), /only brings fixes/);
  checkTexts(JSON.parse(readFileSync(new URL('../../apps/apple/AppStore/next.json', import.meta.url), 'utf8')));
});

test('"Store: now" counts as a line of its own, on what the site serves', () => {
  const h = history(root);
  for (const [message, is] of [['It did not start\n\nStore: now\n\nCo-Authored-By: x', true], ['Merge pull request #1\n\nStore: now', true], ['Explain it\n\nA line `Store: now` skips the waits.', false], ['Answer\n\n> Store: now', false], ['Quote\n\n    Store: now', false], ['Store: nowhere to go', false], ['Store: now and then', false]]) assert.equal(h.urgent(c5, aside(message)), is, message);
  assert.equal(h.urgent(c1, c5), false, 'a commit that is on no main, such as one of an open pull request, says nothing');
  assert.equal(h.urgent(undefined, aside('Store: now')), false);
});

test('a build that the site no longer stands by is not sent', async () => {
  const back = aside(`Revert "Repair the ghost mode"\n\nThis reverts commit ${c3}.`), repair = aside('It did not start\n\nStore: now');
  for (const site of [c2, c1, back, repair]) for (const more of [{}, { first: true }]) {   // rolled back to an older deploy, reverted, or in need of a repair
    const asc = usual(), j = job(asc, { site, started: more.first ? null : ['IOS'] });
    assert.deepEqual(await j.wake(more), []); assert.deepEqual(asc.writes, [], site);
  }
  // one that was under way waits as well, and then goes with the next build
  const asc = usual({ lose: 3 }), j = job(asc); await j.wake(); assert.equal(asc.writes.length, 3);
  await j.wake({ site: async () => ({ commit: repair, health: { ok: true, kept: [RACE] }, notes: JSON.stringify([GHOST]) }) }); assert.equal(asc.writes.length, 3);
  asc.db.builds.push({ id: 'b-IOS-6', platform: 'IOS', number: 6, version: '1.0.1', at: NOW, state: 'VALID' }); j.lines.push({ store: 'testflight', version: '1.0.1-6', commit: repair, race: RACE, at: 1 });
  await j.wake({ site: async () => ({ commit: repair, health: { ok: true, kept: [RACE] }, notes: JSON.stringify([GHOST]) }) });
  assert.deepEqual(asc.db.versions.map(v => [v.version, v.state, v.build]), [['1.0.0', 'READY_FOR_DISTRIBUTION', 'b-IOS-1'], ['1.0.1', 'WAITING_FOR_REVIEW', 'b-IOS-6']]);
});

test('a version that somebody made by hand after a refusal is not taken over', async () => {
  const asc = usual({ refuse: (method, path) => method === 'POST' && path === '/appStoreVersions' }), j = job(asc, { site: c3 });
  assert.match((await j.wake())[0].what, /refused version 1\.0\.1/);
  asc.db.versions.push({ id: 'v-hand', platform: 'IOS', version: '1.0.1', state: 'PREPARE_FOR_SUBMISSION', build: null, whatsNew: 'Mine.', notes: 'Mine.' });
  assert.match((await j.wake({ time: NOW + 2 * DAY }))[0].what, /Version 1\.0\.1 is PREPARE_FOR_SUBMISSION/);
  assert.deepEqual([asc.writes, asc.db.versions.at(-1).whatsNew], [[], 'Mine.']);
});

test('App Review refused something: no version, no corrections, until it is settled', async () => {
  // the version on sale takes live files here, and is build 2
  const world = more => usual({ versions: { IOS: [['1.0.0', 'READY_FOR_DISTRIBUTION', 2]] }, builds: { IOS: [[2, '1.0.0'], [3, '1.0.1']] }, ...more });
  const good = world(), g = job(good); await g.wake(); assert.equal(g.lived.length, 1); assert.equal(good.writes.length > 0, true);
  for (const more of [{ builds: { IOS: [[2, '1.0.0'], [3, '1.0.1', NOW - DAY, 'VALID', 'BETA_REJECTED'], [4, '1.0.1', NOW, 'VALID', 'WAITING_FOR_BETA_REVIEW']] } }, { submissions: [['IOS', 'UNRESOLVED_ISSUES', LONG_AGO]] }, { versions: { IOS: [['1.0.0', 'READY_FOR_DISTRIBUTION', 2], ['1.0.1', 'REJECTED', 3]] } }]) {
    const asc = world(more), j = job(asc), list = await j.wake();
    assert.deepEqual([asc.writes, j.lived], [[], []]); assert.deepEqual(list.map(e => e.platform), ['App Store', 'iPhone and iPad']);
  }
  const later = world({ builds: { IOS: [[2, '1.0.0'], [3, '1.0.1', NOW - DAY, 'VALID', 'BETA_REJECTED'], [4, '1.0.1']] } }); assert.deepEqual(await job(later).wake(), [], 'the next build was fine'); assert.equal(later.writes.length > 0, true);
});

test('App Review hears what an app takes from our server before it gets that app', async () => {
  for (const [notes, updates, fine] of [['It does not download code.', null, true], ['It does not download code.', 'content', false], ['It does not download code. We send corrected words.', 'content', true], ['We send corrected words.', 'fixes', false], ['We send corrected JavaScript.', 'fixes', true], ['It does not download code. We send corrected JavaScript.', 'fixes', false], [null, 'content', false]])
    assert.equal((() => { try { disclosed(notes, updates, 'x'); return true; } catch (e) { return !(e instanceof NeedsOwner); } })(), fine, `${notes} ${updates}`);
  const asc = usual(), j = job(asc); asc.db.versions[0].notes = 'It does not download code.';   // build 3 takes words and pictures
  assert.match((await j.wake())[0].what, /review notes do not say so/); assert.deepEqual(asc.writes, []);
});

test('a switch that cannot be read is off, and the owner hears of it', async () => {
  const asc = usual(), j = job(asc); writeFileSync(join(j.dir, 'settings.json'), '{ appStore: true }');
  assert.match((await j.wake())[0].what, /switch cannot be read/); assert.deepEqual(asc.writes, []);
  writeFileSync(join(j.dir, 'settings.json'), '{ "appStore": true }'); assert.deepEqual(await j.wake(), []); assert.deepEqual(asc.writes, ALL);
});

test('a look changes nothing, on a day when a wake would do everything', async () => {
  const asc = usual({ builds: { IOS: [[1, '1.0.0', NOW - 3 * DAY], [3, '1.0.1', NOW - 2 * DAY]] } }), j = job(asc); readOnly(asc);
  const before = JSON.stringify([j.state(), j.lines]);
  assert.deepEqual(await j.wake({ looking: true, time: NOW + 2 * HOUR }), []); assert.ok(j.said.some(t => /App Store: submit/.test(t)) && j.said.some(t => t.includes(GHOST.review)));
  assert.deepEqual([asc.tried, j.scripts, JSON.stringify([j.state(), j.lines]), existsSync(join(j.dir, 'needs-owner.json'))], [0, [], before, false]);
});

test('how long a version waits', () => {
  const now = { versions: [{ id: 'v', version: '1.0.0', state: 'READY_FOR_DISTRIBUTION', old: 'READY_FOR_SALE', build: 1 }], submissions: [{ state: 'COMPLETE', at: NOW - 2 * DAY }], builds: [{ number: 3, version: '1.0.1', ready: true }] };
  const store = o => forAppStore({ ...now, ...o }, { on: true, started: true, changed: 'code', time: NOW, ...o })[0];
  assert.deepEqual([store(), store({ urgent: true }), store({ time: NOW + 2 * DAY }), store({ changed: 'content', time: NOW + 2 * DAY }), store({ changed: 'content', time: NOW + 6 * DAY }), store({ changed: 'content', live: true, time: NOW + 6 * DAY }), store({ changed: 'nothing', urgent: true })], ['later', 'submit', 'submit', 'later', 'submit', 'none', 'none']);
  assert.equal(store({ builds: [{ number: 3, version: '1.0.0', ready: true }], urgent: true }), 'none', 'Apple takes no more builds numbered like the one on sale');
  assert.equal(store({ builds: [{ number: 3, version: '1.0.1', ready: false }], urgent: true }), 'none');
  const way = (state, o) => store({ versions: [...now.versions, { id: 'w', version: '1.0.1', state, build: 2 }], ...o }), sending = { id: 'w', version: '1.0.1' };
  assert.deepEqual([store({ on: false, first: true, urgent: true }), store({ started: false, urgent: true }), store({ started: false, first: true, time: NOW - DAY }), way('IN_REVIEW', { urgent: true }), way('WAITING_FOR_REVIEW', { urgent: true }), way('WAITING_FOR_REVIEW', { urgent: true, started: false }), way('WAITING_FOR_REVIEW', { urgent: true, outdated: true })], ['off', 'first', 'submit', 'wait', 'replace', 'wait', 'wait']);
  assert.deepEqual([way('DEVELOPER_REJECTED', { sending }), way('DEVELOPER_REJECTED', { sending: { version: '1.0.1' } }), way('READY_FOR_REVIEW', { sending, submissions: [{ state: 'READY_FOR_REVIEW', at: 0 }] }), way('READY_FOR_REVIEW', { sending, submissions: [{ state: 'SOMETHING_NEW', at: 0 }] })], ['finish', 'owner', 'finish', 'owner']);
  const flight = o => forTestFlight({ number: 5, since: NOW - 2 * HOUR, last: { number: 3, at: NOW - 2 * DAY }, changed: 'code', now: NOW, ...o })[0];
  assert.deepEqual([flight(), flight({ since: NOW - HOUR / 2 }), flight({ since: NOW - HOUR / 2, urgent: true }), flight({ last: { number: 3, at: NOW - HOUR } }), flight({ last: { number: 5, at: 0 } }), flight({ changed: 'nothing' })], ['build', 'later', 'build', 'later', 'none', 'none']);
  const failed = { number: 5, times: 1, at: NOW - 2 * HOUR };
  assert.deepEqual([flight({ failed, last: { number: 5, at: NOW } }), flight({ failed: { ...failed, times: 2 } }), flight({ failed: { ...failed, times: 2, at: NOW - 7 * HOUR } })], ['build', 'later', 'build']);
});

test('TestFlight gets one build a day for the platforms on sale, and everybody gets it once Apple is done', async () => {
  const asc = usual({ versions: { IOS: [SOLD], MAC_OS: [['1.0.0', 'REJECTED', 1]] }, builds: { IOS: [[1, '1.0.0', NOW - 3 * DAY]], MAC_OS: [[1, '1.0.0', NOW - 3 * DAY]] } }), j = job(asc, { on: false, site: c3 });
  await j.wake(); assert.deepEqual(j.scripts, [], 'live for less than an hour');
  await j.wake({ time: NOW + HOUR });
  assert.deepEqual(j.scripts.splice(0), [`testflight.mjs --commit ${c3} --general --only ios`]);
  asc.db.builds.push({ id: 'b-IOS-3', platform: 'IOS', number: 3, version: '1.0.1', at: NOW + HOUR, state: 'VALID' });
  await j.wake({ time: NOW + 2 * HOUR }); await j.wake({ time: NOW + 3 * HOUR });
  assert.deepEqual(j.scripts.splice(0), ['testflight-public.mjs --build 3 --only ios --general --release']);
  assert.deepEqual(asc.writes, []);

  // a wake that builds sends nothing to App Review: an hour later the site may be another one
  const busy = usual({ versions: { IOS: [SOLD, ['1.0.1', 'REJECTED', 3]] } }), b = job(busy); await b.wake(); assert.equal(b.told.length, 1);
  writeFileSync(join(b.dir, 'state.json'), JSON.stringify({ started: ['IOS'], site: { commit: c5, since: 0 } })); busy.db.versions.pop();
  assert.equal((await b.wake()).length, 1, 'what it did not look at stays on the list'); assert.deepEqual([b.scripts.length, busy.writes], [1, []]);
  busy.db.builds.push({ id: 'b-IOS-5', platform: 'IOS', number: 5, version: '1.0.1', at: NOW, state: 'VALID' });
  assert.deepEqual(await b.wake(), []); assert.equal(busy.db.versions.at(-1).build, 'b-IOS-5');

  const broken = usual({ builds: { IOS: [[1, '1.0.0', NOW - 3 * DAY]] } }), k = job(broken, { site: c3, built: false }), at = h => k.wake({ time: NOW + h * HOUR });
  for (const h of [0, 1, 1.5, 2, 5]) assert.deepEqual(await at(h), [], `${h} hours`);
  assert.equal(k.scripts.length, 2);
  // somebody uploaded a newer one by hand meanwhile: the public has no use for the job's any more
  const newer = usual({ builds: { IOS: [[1, '1.0.0'], [3, '1.0.1'], [4, '1.0.1']] } }), n = job(newer, { on: false, site: c1 }); writeFileSync(join(n.dir, 'state.json'), JSON.stringify({ friends: { ios: 3 } })); await n.wake(); assert.deepEqual(n.scripts, []);
  assert.match((await at(8))[0].what, /No new build/); assert.match((await at(9))[0].what, /No new build/); assert.equal((await k.wake({ time: NOW + 9 * HOUR, first: true })).length, 1, 'the command does not look at TestFlight'); assert.deepEqual([k.scripts.length, k.told.length], [3, 1]);
});
