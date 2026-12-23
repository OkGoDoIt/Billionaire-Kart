#!/usr/bin/env node
/* One wake of the store job (ops/stores/README.md). For each platform with a version on sale, in this order: live files for
   that version, a build for TestFlight, a version for the App Store.

     node ops/stores/tick.mjs            what the job does every 15 minutes
     node ops/stores/tick.mjs --look     what it would do now, and why. Changes nothing
     node ops/stores/tick.mjs --first    sends the first update after 1.0.0, which never goes by itself

   Until Apple has a version of a platform on sale, nothing is written for it. The App Store part also needs
   { "appStore": true } in settings.json, and the first update to have been sent by the command. */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NeedsOwner, look, submit, withdraw } from '../../apps/apple/scripts/appstore.mjs';
import { add, buildNumber, registered } from '../../tools/store-list.mjs';
import { DRAFT, candidate, disputed, forAppStore, forTestFlight, onSale, open, ours } from './decide.mjs';
import { NOTES, history } from './history.mjs';
import { read, save, tell } from './tell.mjs';

const DAY = 86400e3, LOG = 'The reason is in publish.log.', APPLE = 'App Store Connect';
const APPS = { IOS: { name: 'iPhone and iPad', only: 'ios', store: 'appstore' }, MAC_OS: { name: 'Mac App Store', only: 'mac', store: 'macappstore' } };
const refusal = e => e.status >= 400 && e.status < 500 && e.status !== 429, locked = e => e.status === 401 || e.status === 403;

/** One wake. Everything outside comes in from the caller, so that the tests can play Apple, the site, and the clock. */
export async function tick({ root, dir, apple: ask, appId, site, script, live, list = { registered, add }, notify, wait, time = Date.now(), looking = false, first = false, say = console.log }) {
  const git = history(root), file = join(dir, 'state.json'), state = read(file, {}), problems = [], unseen = new Set();
  let settings = {};   // somebody writes this one by hand
  try { settings = read(join(dir, 'settings.json'), {}); } catch (e) { say(`settings.json: ${e.message}`); problems.push({ platform: 'App Store', what: 'The switch cannot be read, so it counts as off.', nextStep: `Correct ${join(dir, 'settings.json')}.` }); }
  const apple = (method, ...rest) => { if (looking && method !== 'GET') throw new Error(`--look must not ${method}`); return ask(method, ...rest); };
  const remember = () => { if (!looking) save(file, state); };
  /** One part of the job. When it fails, the next one still has its turn. What only the owner can settle is told at once, and
      anything else when it has gone on for a day. */
  const part = async (platform, name, work) => {
    const key = `${platform}, ${name}`;
    try { await work(); if (state.failing) delete state.failing[key]; return; }
    catch (e) {
      say(`${key}: ${e.message}`);
      if (e instanceof NeedsOwner) { problems.push({ platform, what: e.message, nextStep: e.nextStep }); return; }
      unseen.add(platform);
      const since = (state.failing ??= {})[key] ??= time;
      if (locked(e)) problems.push({ platform: APPLE, what: 'App Store Connect does not let the job in. Usually an agreement waits to be accepted.', nextStep: 'Open App Store Connect, under Business.' });
      else if (time - since > DAY) problems.push({ platform, what: `This has not worked for a day: ${name}.`, nextStep: LOG });
    }
  };

  await part(APPLE, 'a wake', async () => {
    const now = {};
    for (const p of Object.keys(APPS)) await part(APPLE, `a look at ${APPS[p].name}`, async () => {
      now[p] = await look(apple, appId, p);
      if (!onSale(now[p])) say(`${APPS[p].name}: off. No version is on sale yet`);
    });
    const sale = Object.keys(APPS).filter(p => now[p] && onSale(now[p])), sold = [];
    let built = false;
    if (!sale.length) return;
    let lines = list.registered(['origin/main']);
    const line = number => lines.findLast(e => e.store === 'testflight' && buildNumber(e) === number);
    /** The commit of a build. It has to be on the list, or its players could not be online for long. */
    const commitOf = number => {
      const commit = line(number)?.commit;
      if (!commit || +git.git('rev-list', '--count', commit) !== number) throw new NeedsOwner(`Build ${number} is not on the list of store builds.`, 'Put it there with tools/keep-versions.mjs --add testflight.');
      return commit;
    };
    for (const p of sale) await part(APPS[p].name, 'the version on sale', () => {
      const v = onSale(now[p]), commit = commitOf(v.build), entry = { store: APPS[p].store, version: v.version, commit };
      sold.push({ platform: p, version: v.version, commit });
      // from now on, the versions before it are on their way out (tools/store-list.mjs)
      if (!looking && !lines.some(e => e.sale && e.store === entry.store && e.version === entry.version && e.commit === commit)) list.add({ ...entry, race: line(v.build).race, sale: Math.floor(time / 1000) });
    });
    const { commit, health, notes } = await site(), number = +git.git('rev-list', '--count', commit);
    if (state.site?.commit !== commit) state.site = { commit, since: state.site && git.changed(state.site.commit, commit) === 'nothing' ? state.site.since : time };

    if (first) unseen.add('App Store').add('TestFlight');
    else {
      if (sold.length) await part('App Store', 'live files', async () => {
        // App Review can see what goes live, so nothing new does while it has refused something or waits for an answer
        const held = sold.filter(v => disputed(now[v.platform]) && git.takes(v.commit, v.platform)), free = sold.filter(v => !held.some(h => h.commit === v.commit));
        const results = free.length ? await live({ onSale: free, clone: root, state: dir, look: looking }) : [];
        for (const r of results) say(`live files for ${r.commit.slice(0, 8)}: ${r.did}. ${r.why || ''}`);
        if (results.some(r => r.did === 'failed')) throw new Error('one of them failed');
        if (held.length) throw new NeedsOwner(`App Review has refused something or waits for an answer (${held.map(v => APPS[v.platform].name).join(', ')}). Until then no corrections go live there.`, 'Settle it in App Store Connect.');
      });
      await part('TestFlight', 'a new build', async () => {
        const answers = sold.map(({ platform: p, commit: bought }) => {
          // against what the App Store could still get: once a version is approved, its other builds are of no use there
          const last = now[p].builds.toSorted((a, b) => b.number - a.number)[0], best = candidate(now[p]), from = best ? line(best.number)?.commit : bought;
          const [what, why] = forTestFlight({ number, since: state.site.since, last, changed: git.changed(from, commit), urgent: git.urgent(from, commit), failed: state.testflight, now: time });
          say(`${APPS[p].name}, TestFlight: ${what}. ${why}`);
          return [what, APPS[p].only];
        }), due = answers.filter(([what]) => what === 'build').map(([, only]) => only);
        if (answers.every(([what]) => what === 'none')) delete state.testflight;
        if (due.length && !looking) {
          state.testflight = { number, times: (state.testflight?.times || 0) + 1, at: time };
          for (const only of due) (state.friends ??= {})[only] = number;
          built = true; remember();   // now, in case this wake is killed halfway
          try { await script('testflight.mjs', '--commit', commit, '--general', ...due.length === 1 ? ['--only', due[0]] : []); delete state.testflight; }
          catch (e) { if (state.testflight.times < 3) throw e; say(e.message); }
          finally { lines = list.registered(['origin/main']); }
        }
        if (state.testflight?.times > 2) throw new NeedsOwner('No new build has reached TestFlight in several tries.', LOG);
      });
      // the build of an earlier wake, once Apple has worked through it
      for (const { platform: p } of sold) {
        const { name, only } = APPS[p], build = state.friends?.[only];
        if (!looking && now[p].builds.some(b => b.number === build && b.ready) && !now[p].builds.some(b => b.number > build)) await part(name, 'the public TestFlight group', async () => { await script('testflight-public.mjs', '--build', String(build), '--only', only, '--general', '--release'); delete state.friends[only]; });
      }
    }

    // A build takes an hour, and the site may have moved on meanwhile. The next wake sees it as it is then.
    if (built) { for (const { platform: p } of sold) unseen.add(APPS[p].name); return; }
    for (const { platform: p, commit: from } of sold) await part(APPS[p].name, 'the App Store', async () => {
      const { name, only, store } = APPS[p], on = settings.appStore === true, is = await look(apple, appId, p);   // again: the live files can take a while
      const next = open(is), bought = onSale(is), build = on && bought && candidate(is), to = build && commitOf(build.number), started = !!state.started?.includes(p);
      let sending = state.sending?.[p];
      if (sending && (bought && (bought.version === sending.version || bought.id === sending.id) || ours(next, sending) && ![...DRAFT, 'DEVELOPER_REJECTED'].includes(next.state))) { delete state.sending[p]; sending = undefined; }   // it arrived
      const [what, why] = forAppStore(is, { on, started, first: first && !started, sending, time, changed: to && git.changed(from, to), outdated: !!to && git.outdated(to, commit), urgent: !!to && git.urgent(next ? line(next.build)?.commit : from, to), live: !!git.takes(from, p) });
      say(`${name}, App Store: ${what}. ${why}`);
      if (what === 'owner') throw new NeedsOwner(`${why}.`, 'Settle it in App Store Connect. Until then the job sends no version for this platform.');
      if (!['submit', 'finish', 'replace'].includes(what)) return;
      const refused = version => new NeedsOwner(`Apple refused version ${version}.`, `${LOG} The job tries again once a day.`);
      if (!first && time - sending?.refused < DAY) throw refused(sending.version);

      const plan = { version: build.version, build: build.number, commit: to, id: next?.id }, race = line(plan.build).race;
      if (![health.race, ...health.kept || []].includes(race)) throw new Error(`the live server does not have the race of build ${plan.build}`);
      const job = { ...plan, platform: p, ...git.texts(from, plan.commit, only, notes), updates: git.takes(plan.commit, p), resources: JSON.parse(git.show(plan.commit, 'editions/store/gameCenterResources.json')).resources };
      await submit(apple, appId, is, job, { dry: true });
      say(`${name}: version ${plan.version}, build ${plan.build}, with these words:\n${job.whatsNew}\nNew for App Review:\n${job.review.join('\n') || 'nothing'}`);
      if (looking) return;
      if (!started) state.started = [...state.started || [], p];
      (state.sending ??= {})[p] = plan; remember();
      list.add({ store, version: plan.version, commit: plan.commit, race });
      try {
        if (what === 'replace') { say(`${name}: ${next.version} ${await withdraw(apple, appId, p, next.id) ? 'was taken back, and the next wake sends the new one' : 'is no longer waiting'}`); return; }
        await submit(apple, appId, is, job, { wait, made: id => { plan.id = id; remember(); } });
      } catch (e) {
        if (!refusal(e) || locked(e)) throw e;
        say(e.message); plan.refused = time;
        throw refused(plan.version);
      }
      delete state.sending[p];
      say(`${name}: version ${plan.version} is with App Review`);
    });
  });
  remember();
  return looking ? problems : tell(dir, problems, { unseen: e => unseen.has(e.platform) || unseen.has(APPLE), notify });
}

if (import.meta.main) {
  const args = process.argv.slice(2), looking = args.includes('--look'), root = fileURLToPath(new URL('../../', import.meta.url)), site = 'https://billionaire-kart.okgodoit.com';
  if (args.some(a => !['--look', '--first'].includes(a))) { console.error('usage: node ops/stores/tick.mjs [--look] [--first]'); process.exit(2); }
  const dir = join(homedir(), 'Library/Application Support/Billionaire Kart Store Publisher'), lock = join(dir, 'lock');
  if (!looking) {   // one at a time, also when somebody runs the command while the job is awake
    mkdirSync(dir, { recursive: true });
    const busy = () => { try { return execFileSync('/bin/ps', ['-p', readFileSync(lock, 'utf8'), '-o', 'command='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).includes('stores/tick.mjs'); } catch { return false; } };
    try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); }
    catch { if (busy()) { console.log('Another wake is still at work. Nothing was done.'); process.exit(args.includes('--first') ? 1 : 0); } writeFileSync(lock, String(process.pid)); }
    process.on('exit', () => rmSync(lock, { force: true }));
  }
  const get = async path => { const r = await fetch(site + path, { cache: 'no-store', signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`the site answered ${r.status} for ${path}`); return (await r.text()).trim(); };
  console.log(`${new Date().toISOString()} ${looking ? 'a look' : 'a wake'}`);
  try {
    execFileSync('git', ['fetch', '-q', '--no-tags', 'origin', 'main'], { cwd: root });
    const { apple, appId } = await import('../../apps/apple/scripts/connect.mjs');
    const problems = await tick({
      root, dir, apple, appId, looking, first: args.includes('--first'),
      site: async () => { const commit = await get('/version.txt'), health = JSON.parse(await get('/healthz')); if (!/^[0-9a-f]{40}$/.test(commit) || health.ok !== true) throw new Error('the site or its server is not well'); return { commit, health, notes: history(root).show(commit, NOTES) }; },
      live: async o => (await import('../../tools/live.mjs')).publishLive(o),
      script: (file, ...rest) => new Promise((done, fail) => spawn(process.execPath, [join(root, 'apps/apple/scripts', file), ...rest], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'], timeout: 4 * 3600e3 }).on('error', fail).on('exit', code => code === 0 ? done() : fail(new Error(`${file} did not finish`)))),
    });
    for (const p of problems) console.log(`For the owner, ${p.platform}: ${p.what} ${p.nextStep}`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
