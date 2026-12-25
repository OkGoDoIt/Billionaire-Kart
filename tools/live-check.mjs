#!/usr/bin/env node
/* What may reach an app from a store between two versions, and what must not (tools/live.mjs, docs/native/live-updates.md).

     node tools/live-check.mjs          the rules, on a small made-up game with its own history, a folder for the server, and a
                                        key made on the spot. About a minute
     node tools/live-check.mjs --game   the committed game itself: a version, a fix, corrected lines, and a picture, built,
                                        started in a browser, and published. Some minutes */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { corrections, opened, picture, publishLive, signed, updatesOf, withdraw } from './live.mjs';
import { refuses } from './live-limit.mjs';
import { namesIn, rewordings, wordCheck } from './edition-words.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), home = mkdtempSync(join(tmpdir(), 'bk-live-check-'));
process.on('exit', () => rmSync(home, { recursive: true, force: true }));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
const ok = what => console.log('ok   ' + what);
const { privateKey: key, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const swift = `enum LiveKey {\n    static let pem = """\n${publicKey.export({ format: 'pem', type: 'spki' }).trim().replace(/^/gm, '        ')}\n        """\n}\n`;

/** A repository that commits what it is given. A null is a file that goes. */
function repository(dir) {
  const git = (...a) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  let time = 1797000000;
  const at = () => { time += 60; process.env.GIT_AUTHOR_DATE = process.env.GIT_COMMITTER_DATE = `${time} +0000`; };
  const write = files => { for (const [p, data] of Object.entries(files)) if (data === null) rmSync(join(dir, p)); else { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 1) + '\n'); } };
  const main = () => { git('update-ref', 'refs/remotes/origin/main', 'main'); return git('rev-parse', 'HEAD'); };
  return {
    dir, git, write, text: p => readFileSync(join(dir, p), 'utf8'),
    commit(message, files) { write(files); at(); git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', message); return main(); },
    /** A pull request of these commits, [message, files], merged with `message`. */
    merge(message, ...commits) { git('checkout', '-q', '-b', 'topic'); for (const [m, files] of commits) { write(files); at(); git('add', '-A'); git('commit', '-q', '-m', m); } git('checkout', '-q', 'main'); at(); git('merge', '-q', '--no-ff', '-m', message, 'topic'); git('branch', '-D', 'topic'); return main(); },
    revert(commit) { at(); git('revert', '--no-edit', ...(git('show', '-s', '--format=%P', commit).includes(' ') ? ['-m', '1'] : []), commit); return main(); },
  };
}
/** The server as a folder. `trouble` is what goes wrong next: "send" stops after one file, "answer" loses the last answer. */
function folder() {
  const dir = mkdtempSync(join(home, 'server-')), at = p => join(dir, p), log = [];
  mkdirSync(at('live/store/f'), { recursive: true });
  return {
    log, trouble: null,
    get live() { return readFileSync(at('version.txt'), 'utf8'); }, set live(sha) { writeFileSync(at('version.txt'), sha + '\n'); },
    async get(p) { const f = at(p.split('?')[0]); if (this.trouble === 'lost') { this.trouble = null; throw new Error('no answer'); } return existsSync(f) ? readFileSync(f) : null; },
    send(from) { for (const f of readdirSync(from)) { cpSync(join(from, f), at('live/store/f/' + f)); log.push('file'); if (this.trouble === 'send') { this.trouble = null; throw new Error('the connection dropped'); } } },
    swap(build, text, before) { const f = at(`live/store/${build}.json`); assert.equal(existsSync(f) ? readFileSync(f, 'utf8') : null, before, 'another list went up meanwhile'); writeFileSync(f, text); log.push('list'); if (this.trouble === 'answer') this.trouble = 'lost'; },
    text: build => { const f = at(`live/store/${build}.json`); return existsSync(f) ? readFileSync(f, 'utf8') : null; },
    /** What an app of this version gets: the list, with each file's text. */
    app(build) { const list = opened(this.text(build), publicKey); return list && { ...list, has: Object.fromEntries(Object.entries(list.files).map(([p, [h]]) => [p, readFileSync(at('live/store/f/' + h), 'utf8')])) }; },
  };
}

async function rules() {
  const table = JSON.parse(readFileSync(join(ROOT, 'tools/live-limit.cases.json'), 'utf8')), app = { ...table.app, files: Object.fromEntries(table.app.files.map(p => [p, ['cd'.repeat(32), 1]])) };
  for (const c of table.cases) for (const updates of ['content', 'fixes']) {
    const why = refuses({ ...table.list, files: Object.fromEntries((c.files ?? []).map(p => [p, ['ab'.repeat(32), 10]])), ...c.with }, app, updates);
    assert.equal(why === null, c[updates], `${c.what}, for an app that takes ${updates}: ${why ?? 'taken'}`);
  }
  assert.ok(refuses(table.list, app), 'an app without an updater takes nothing');
  ok(`${table.cases.length} lists, taken or refused as the app does it`);

  const list = { v: 1, build: table.list.build, edition: 'store', race: table.list.race, from: table.list.from, at: 5, files: { b: 1, a: 2 } }, text = signed(list, key);
  assert.deepEqual(Object.keys(opened(text, publicKey)), ['v', 'build', 'edition', 'race', 'sha', 'from', 'at', 'files']);
  assert.equal(signed({ ...list, files: { a: 2, b: 1 } }, key).split('\n')[1], text.split('\n')[1], 'the same list has the same name');
  assert.notEqual(opened(signed({ ...list, at: 6 }, key), publicKey).sha, opened(text, publicKey).sha, 'a later one has its own');
  assert.equal(opened(text.replace('"at":5', '"at":6'), publicKey), null, 'a changed list is nobody’s');
  assert.equal(opened('<html>\nWelcome', publicKey), null);
  assert.equal(opened(text, generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey), null);

  // which lines fit an older copy
  const check = wordCheck({ banned: ['Acme'], allowed: [{ file: 'i18n/packs/de.json', text: 'Acme ist hier ein Wort' }] });
  const then = { de: { 'Quick Race': 'Schnell', 'Join {room}': 'Zu {room}', Gone: 'Weg', Old: 'Alt', Shop: 'Laden', Word: 'Wort', '{n} laps': { one: '{n} Rund', other: '{n} Rund' } }, fr: { Old: 'Vieux', Shop: 'Magasin' } };
  const now = { de: { 'Quick Race': 'Schnelles Rennen', 'Join {room}': 'Zu {raum}', Fresh: 'Frisch', New: 'Neu', Shop: 'Acme-Laden', Word: 'Acme ist hier ein Wort', '{n} laps': { one: '{n} Runde', other: '{n} Runden' } }, fr: { New: 'Nouveau', Shop: '<b>Magasin</b>' }, es: { Shop: 'Tienda' } };
  const { lines, left } = corrections(then, now, { Old: 'Newer', Newer: 'New', Never: 'New', 'Quick Race': 'Shop' }, check);
  // a banned name in other letters, as the website itself writes it; one that the line had already is no news
  mkdirSync(join(home, 'locales/ar'), { recursive: true }); writeFileSync(join(home, 'locales/ar/site.json'), JSON.stringify({ Acme: 'أكمي', Shop: 'متجر' })); writeFileSync(join(home, 'locales/es.json'), JSON.stringify({ Acme: 'Acme' })); writeFileSync(join(home, 'locales/ru.json'), JSON.stringify({ ACME: 'Акме' }));
  const names = namesIn(join(home, 'locales'), { banned: ['Acme'] });
  assert.deepEqual(names, { ar: ['أكمي'], ru: ['Акме'] });
  const other = corrections({ ar: { Shop: 'متجر', Old: 'قديم' }, ru: { Shop: 'Лавка', Old: 'Акмелавка' } }, { ar: { Shop: 'متجر أكمي', Old: 'قديم جدًا' }, ru: { Shop: 'лавка акме', Old: 'Акмелавка!' } }, {}, check, names);
  assert.deepEqual(other.lines, { ar: { Old: 'قديم جدًا' }, ru: { Old: 'Акмелавка!' } }); assert.deepEqual(other.left.map(l => l.what), ['ar: Shop', 'ru: Shop']);
  assert.deepEqual(lines, { en: { Old: 'New' }, de: { 'Quick Race': 'Schnelles Rennen', Old: 'Neu', Word: 'Acme ist hier ein Wort', '{n} laps': { one: '{n} Runde', other: '{n} Runden' } }, fr: { Old: 'Nouveau' } });
  assert.deepEqual(left.map(l => l.what), ['reworded.json', 'de: Join {room}', 'de: Shop', 'fr: Shop']);
  assert.deepEqual(rewordings({ 'Win {n}': 'Win' }, l => l === 'Win').wrong.length, 1, 'another placeholder in English');
  ok('corrected lines: only ones the old copy has, with its placeholders, no markup, no banned name, and English by name');

  const project = readFileSync(join(ROOT, 'apps/apple/project.yml'), 'utf8');
  assert.equal(updatesOf(project, 'MAC_OS'), null, 'the Mac App Store’s app takes no live updates until Apple says so');
  const set = project.replace(/^ {2}BillionaireKart-iOS:\n/m, '$&    settings:\n      configs:\n        Store:\n          # not BK_GAME_UPDATES: FIXES yet\n          BK_GAME_UPDATES: CONTENT\n');
  assert.deepEqual([updatesOf(set, 'IOS'), updatesOf(set, 'MAC_OS')], ['content', null]);
}

/* ---------- a small game ---------- */
/** Its own builder, as far as the publisher goes by what the real one does. */
const BUILDER = String.raw`
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'; import { createHash } from 'node:crypto'; import { dirname, join } from 'node:path';
const [out, , sha, , at, , edition, , updates] = process.argv.slice(2), sha256 = d => createHash('sha256').update(d).digest('hex'), json = p => JSON.parse(readFileSync(p, 'utf8'));
const put = (p, d) => { mkdirSync(dirname(join(out, p)), { recursive: true }); writeFileSync(join(out, p), d); };
rmSync(out, { recursive: true, force: true });
for (const p of ['src', 'styles', 'assets', 'pad', 'vendor', 'index.html', 'offline-shell.js', 'manifest.webmanifest', 'i18n/live.json']) cpSync(p, join(out, p), { recursive: true });
cpSync('editions/store/files', out, { recursive: true });
const lines = json('i18n/sources/game.json');
for (const f of readdirSync('i18n/locales')) put('i18n/packs/' + f, JSON.stringify(Object.fromEntries(Object.entries(json('i18n/locales/' + f)).filter(([k]) => lines.includes(k)))));
const list = readdirSync(out, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name).slice(out.length + 1)).sort();
for (const p of list) for (const [, to] of readFileSync(join(out, p), 'latin1').matchAll(/^import '\.\/(.+)'/gm)) if (!list.includes(join(dirname(p), to))) { console.error('build-site: ' + p + ' wants ' + to); process.exit(1); }
put('src/core/tally.js', readFileSync(join(out, 'src/core/tally.js'), 'utf8').replace('BUILD', sha));
const hashes = {}; for (const p of list) if (p.startsWith('src/race/')) hashes[p] = sha256(readFileSync(join(out, p))).slice(0, 12);
for (const [p, [own, as]] of Object.entries(json('tools/race-same.json').same)) if (hashes[p] === own) hashes[p] = as;
for (const p in hashes) put(p, readFileSync(join(out, p), 'utf8') + '//' + hashes[p] + '\n');
const race = sha256(JSON.stringify(hashes)).slice(0, 14); put('src/core/race-files.js', 'export default ' + JSON.stringify(hashes) + ';\n'); list.push('src/core/race-files.js', ...readdirSync(join(out, 'i18n/packs')).map(f => 'i18n/packs/' + f));
put('race.txt', race + '\n'); put('version.txt', sha + '\n');
put('bundle.json', JSON.stringify({ v: 1, sha, at: +at, contract: 1, race, edition, ...(updates && { updates }), files: Object.fromEntries([...new Set(list)].map(p => { const d = readFileSync(join(out, p)); return [p, [sha256(d), d.length]]; })) }));
`;
const LINES = String.raw`
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const all = readdirSync('src', { recursive: true }).filter(f => f.endsWith('.js')).flatMap(f => [...readFileSync('src/' + f, 'utf8').matchAll(/t\('([^']+)'/g)].map(m => m[1]));
writeFileSync('i18n/sources/game.json', JSON.stringify([...new Set(all)].sort()));
`;
const png = (w, h, more = '') => { const b = Buffer.alloc(24 + more.length); b.write('\x89PNG', 0, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b.write(more, 24); return b; };
const look = data => createHash('sha256').update(data).digest('hex').slice(0, 12);
const project = (ios, mac = 'NO') => `configs:\n  Store: release\nsettings:\n  base:\n    BK_GAME_UPDATES: "YES"\ntargets:\n  BillionaireKart-iOS:\n    settings:\n      configs:\n        Store:\n          BK_GAME_UPDATES: ${ios}\n  BillionaireKart-macOS:\n    settings:\n      configs:\n        Store:\n          BK_GAME_UPDATES: ${mac}\n`;
const js = (name, value) => `export const ${name} = '${value}';\n`, kart = (speed, paint) => js('speed', speed) + '\n\n\n' + js('paint', paint);
const menu = (...lines) => lines.map((l, i) => `export const l${i} = t('${l}');`).join('\n// a\n// b\n// c\n') + '\n';

async function history() {
  process.env.CI = '1';   // builds of a few small files: they need no turn among the heavy jobs
  const dir = join(home, 'repo'); mkdirSync(dir); execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  const repo = repository(dir), server = folder(), state = join(home, 'state');
  const seen = { 'assets/a.png': look(png(8, 8)), 'assets/b.png': look(png(8, 8)), 'assets/c.png': look(png(8, 8)) };
  const OLD = repo.commit('A game', {
    'package.json': { name: 'game', version: '1.0.0', type: 'module' }, 'package-lock.json': { name: 'game', version: '1.0.0', lockfileVersion: 3, packages: { '': { name: 'game', version: '1.0.0' } } },
    'tools/build-site.mjs': BUILDER, 'tools/i18n/game.mjs': LINES, 'tools/i18n/scenery.mjs': "import { writeFileSync } from 'node:fs'; writeFileSync('i18n/sources/scenery.json', '[]');", 'tools/race-same.json': { same: {} },
    'apps/apple/project.yml': project('NO'), 'apps/apple/Shared/LiveKey.swift': swift,
    'index.html': '<p>Game</p>', 'offline-shell.js': '1\n', 'manifest.webmanifest': '{}', 'pad/index.html': '<p>Pad</p>', 'vendor/three.js': '1\n', 'styles/main.css': 'a{}\n',
    'src/main.js': js('main', 'one'), 'src/ui/menu.js': menu('Quick Race', 'Options', 'Join {room}'), ...Object.fromEntries([...'abcdefghijklm'].map(n => [`src/ui/${n}.js`, js(n, 'broken')])), 'src/race/kart.js': kart(1, 'red'), 'src/core/save.js': js('save', 'one'), 'src/core/tally.js': "'BUILD'\n", 'src/core/edition.js': '"store"\n',
    'i18n/live.json': '{}\n', 'i18n/sources/game.json': '["Join {room}","Options","Quick Race"]', 'i18n/sources/scenery.json': '[]', 'i18n/locales/de.json': { 'Quick Race': 'Schnell', Options: 'Optionen', 'Join {room}': 'Zu {room}' },
    'assets/a.png': png(8, 8), 'assets/b.png': png(8, 8), 'assets/c.png': png(8, 8), 'assets/d.png': png(8, 8), 'assets/boost.mp3': 'an old boost',
    'editions/store/edition.json': { banned: ['Acme'], allowed: [] }, 'editions/store/seen.json': seen, 'editions/store/reworded.json': {}, 'editions/store/files/src/ui/own.js': js('own', 'one'),
  });
  const NO = repo.commit('Version 1.0.0', { 'assets/boost.mp3': 'boost' });
  const CONTENT = repo.commit('Version 1.0.1', { 'apps/apple/project.yml': project('CONTENT') });
  const FIXES = repo.commit('Version 1.0.2', { 'apps/apple/project.yml': project('FIXES') });
  const started = [];
  let refuse = () => false;
  const publish = (commit, more = {}, platforms = ['IOS']) => publishLive({ onSale: platforms.map(platform => ({ platform, version: '1', commit })), clone: dir, state, look: more.look }, { key, server, again: more.again, starts: async (copy, tracks) => { assert.ok(Array.isArray(tracks)); started.push(copy); cpSync(copy, started.kept = join(home, 'kept'), { recursive: true }); return !refuse(p => { try { return readFileSync(join(copy, p), 'utf8'); } catch { return ''; } }); }, ...more.with }).then(r => r[0]);
  const did = async (commit, want, more) => { const r = await publish(commit, more); assert.equal(r.did, want, `${want}: ${JSON.stringify(r)}`); return r; };
  const why = r => Object.fromEntries(r.left.map(l => [l.what, l.why]));

  /* content only */
  server.live = repo.commit('Words, pictures, and code', {
    'i18n/locales/de.json': { 'Quick Race': 'Schnelles Rennen', Options: 'Optionen', 'Join {room}': 'Zu {room}' },
    'assets/a.png': png(8, 8, 'better'), 'assets/b.png': png(9, 8), 'assets/c.png': png(8, 8, 'unseen'), 'assets/boost.mp3': 'louder', 'assets/new.png': png(8, 8), 'src/main.js': js('main', 'two'),
    'editions/store/seen.json': { ...seen, 'assets/a.png': look(png(8, 8, 'better')), 'assets/b.png': look(png(9, 8)) },
  });
  const LINES_LIVE = server.live.trim();
  await did(NO, 'skipped');
  assert.equal((await publish(CONTENT, {}, ['MAC_OS'])).did, 'skipped', 'an app without the setting');
  await did(CONTENT, 'would publish', { look: true });
  assert.deepEqual([server.log, started, existsSync(state)], [[], [], false], 'a look changes nothing');
  let r = await did(CONTENT, 'published'), app = server.app(CONTENT);
  assert.deepEqual(app.has, { 'assets/a.png': png(8, 8, 'better').toString('utf8'), 'assets/boost.mp3': 'louder', 'i18n/live.json': '{"de":{"Quick Race":"Schnelles Rennen"}}' });
  assert.deepEqual(why(r), { 'assets/b.png': 'another size', 'assets/c.png': 'nobody has looked at it for this edition' });
  assert.deepEqual([app.build, app.edition, app.from, server.log.at(-1)], [CONTENT, 'store', LINES_LIVE, 'list']);
  ok('an app that takes content gets lines, pictures, and sounds it has, and no script; one without an updater gets nothing');

  let text = server.text(CONTENT), log = server.log.length;
  await did(CONTENT, 'current');
  server.live = repo.commit('Something else', { 'docs/a.md': 'a' });
  await did(CONTENT, 'current');
  assert.deepEqual([server.text(CONTENT), server.log.length, started.length], [text, log, 1], 'nothing is sent or started again');
  ok('unchanged content is not published again');

  server.live = repo.commit('Say it better', { 'src/ui/menu.js': menu('Fast Race', 'Options', 'Join {room}'), 'i18n/sources/game.json': '["Fast Race","Join {room}","Options"]', 'i18n/locales/de.json': { 'Fast Race': 'Flottes Rennen', Options: 'Acme-Optionen', 'Join {room}': 'Zu {room}' }, 'editions/store/reworded.json': { 'Quick Race': 'Fast Race' } });
  const early = app.at; r = await did(CONTENT, 'published'); app = server.app(CONTENT);
  assert.deepEqual(JSON.parse(app.has['i18n/live.json']), { en: { 'Quick Race': 'Fast Race' }, de: { 'Quick Race': 'Flottes Rennen' } });
  assert.match(why(r)['de: Options'], /Acme/);
  assert.ok(app.at > early, 'the second list of a day is the later one');
  ok('English goes by name, a banned name never, and the second update of a day replaces the first');

  /* a clock that goes back, and trouble on the way */
  const clock = Date.now; Date.now = () => 1000;
  try { server.live = repo.commit('Later', { 'assets/boost.mp3': 'loudest' }); await did(CONTENT, 'published'); } finally { Date.now = clock; }
  assert.equal(server.app(CONTENT).at, app.at + 1, 'a clock that goes back');
  text = server.text(CONTENT); server.live = repo.commit('Two files', { 'assets/boost.mp3': 'loud', 'assets/a.png': png(8, 8, 'best'), 'editions/store/seen.json': { ...seen, 'assets/a.png': look(png(8, 8, 'best')) } });
  server.trouble = 'send'; await did(CONTENT, 'failed');
  assert.equal(server.text(CONTENT), text, 'an upload that is cut leaves the list as it was');
  await did(CONTENT, 'published'); assert.equal(server.app(CONTENT).has['assets/boost.mp3'], 'loud');
  server.live = repo.commit('Once more', { 'assets/boost.mp3': 'louder yet' }); server.trouble = 'answer'; log = server.log.length;
  await did(CONTENT, 'failed'); await did(CONTENT, 'current');
  assert.equal(server.log.slice(log).filter(l => l === 'list').length, 1, 'a lost answer does not lead to a second list');
  ok('a clock that goes back, an upload that is cut, and a lost answer');

  /* back, and by hand */
  text = server.text(CONTENT); await withdraw(CONTENT, { key, server, state }); app = server.app(CONTENT);
  assert.deepEqual([app.files, app.from], [{}, CONTENT]);
  server.live = repo.commit('More', { 'assets/boost.mp3': 'quiet' });
  await did(CONTENT, 'withdrawn'); assert.equal(server.app(CONTENT).sha, app.sha, 'a withdrawal stays');
  const none = server.text(CONTENT); server.swap(CONTENT, text, none); await did(CONTENT, 'withdrawn'); server.swap(CONTENT, none, text); log = server.log.length;   // a server that shows the list from before
  await did(CONTENT, 'would publish', { look: true, again: true }); await did(CONTENT, 'withdrawn');
  await did(CONTENT, 'published', { again: true }); assert.equal(server.app(CONTENT).has['assets/boost.mp3'], 'quiet'); assert.ok(server.app(CONTENT).at > app.at);
  await did(CONTENT, 'current');
  const newest = server.live.trim(); app = server.app(CONTENT);
  server.live = LINES_LIVE; await did(CONTENT, 'published'); assert.equal(server.app(CONTENT).has['assets/boost.mp3'], 'louder', 'the website went back to an older game');
  server.live = OLD; await did(CONTENT, 'published'); assert.deepEqual(server.app(CONTENT).files, {}, 'the website went back to before this version');
  assert.ok(server.app(CONTENT).at > app.at); await did(CONTENT, 'current');
  server.live = newest; await did(CONTENT, 'published'); assert.deepEqual(server.app(CONTENT).files, app.files);
  server.live = CONTENT; await did(CONTENT, 'published'); assert.deepEqual(server.app(CONTENT).files, {}, 'the website went back to this very version');
  server.live = newest; await did(CONTENT, 'published'); assert.deepEqual(server.app(CONTENT).files, app.files, 'which is no withdrawal by hand');
  await withdraw(CONTENT, { key, server, state }); server.trouble = 'answer'; await did(CONTENT, 'failed', { again: true }); await did(CONTENT, 'current'); assert.deepEqual(server.app(CONTENT).files, app.files, 'the end of a withdrawal, with the answer lost');
  ok('withdrawn by hand until --again, and an update goes back with the website');

  /* small fixes */
  const MENU = ['Fast Race', 'Options', 'Join {room}'], sources = lines => ({ 'i18n/sources/game.json': JSON.stringify(lines.sort()) });
  const first = repo.commit('Mend a (#1)\n\nLive: a was broken', { 'src/ui/a.js': js('a', 'mended'), 'docs/a.md': 'b' });
  repo.commit('A new screen', { 'src/ui/screen.js': js('screen', 'new'), 'src/ui/d.js': js('d', 'new'), 'src/ui/k.js': js('k', 'broken') + '\n\n\n' + js('helper', 'new') });
  repo.commit('x\n\nLive: something new was broken', { 'src/ui/d.js': js('d', 'newer') });
  repo.commit('x\n\nLive: with a new file', { 'src/ui/helper.js': js('help', 'new'), 'src/ui/b.js': "import './helper.js';\n" });
  repo.commit('x\n\nLive: with a new line', { 'src/ui/e.js': "export const e = t('Hurry');\n", ...sources([...MENU, 'Hurry']) });
  repo.commit('x\n\nLive: with a line from after this version', { 'src/ui/i.js': "export const i = t('Fast Race');\n" });
  repo.commit('x\n\nLive: with the helper', { 'src/ui/l.js': "import { helper } from './k.js';\nexport const l = helper;\n" });
  repo.commit('x\n\nLive: with a name from elsewhere', { 'src/ui/m.js': 'export const m = helper;\n' });
  repo.commit('x\n\nLive: the save', { 'src/core/save.js': js('save', 'mended') });
  repo.commit('x\n\nLive: the page', { 'index.html': '<p>The game</p>' });
  repo.commit('x\n\nLive: the speed', { 'src/race/kart.js': kart(2, 'red') });
  repo.commit('x\n\nLive: with a name', { 'src/ui/c.js': "'By Acme'\n" });
  repo.commit('x\n\nLive: for another file that is new', { 'src/ui/f.js': "import './screen.js'\n" });
  repo.commit('x\n\nLive: with a picture', { 'src/ui/g.js': js('g', 'mended'), 'assets/d.png': png(8, 8, 'unseen') });
  repo.commit('x\n\nLive: the website', { 'home.html': '<p>Home</p>' });
  repo.commit('x\n\nLive: the paint', { 'src/race/kart.js': kart(2, 'blue'), 'tools/race-same.json': { same: { 'src/race/kart.js': ['its own', 'the one before'] } } });
  const pull = repo.merge('Merge pull request #2\n\nLive: h and its style', ['H', { 'src/ui/h.js': js('h', 'mended') }], ['Its style\n\nLive: a part of it', { 'styles/main.css': 'b{}\n' }]);
  server.live = repo.commit('Not marked', { 'src/ui/own.js': js('own', 'new'), 'vendor/three.js': '2\n' });
  assert.ok(why(await did(CONTENT, 'current'))['a was broken'], 'an app that takes content gets no fix');
  r = await did(FIXES, 'published');
  const scripts = () => Object.fromEntries(Object.entries(server.app(FIXES).has).filter(([p]) => /\.(js|css)$/.test(p)));
  assert.deepEqual(r.fixes.map(f => f.what), ['a was broken', 'the paint', 'h and its style']);
  const { 'de: Options': name, ...stays } = why(r);
  assert.deepEqual(stays, {
    'something new was broken': 'it does not fit this version (src/ui/d.js)',
    'with a new file': 'a new file, src/ui/helper.js',
    'with a new line': 'a new line for players: "Hurry"',
    'with a line from after this version': 'a new line for players: "Fast Race"',
    'with the helper': 'it needs something that this version does not have: No matching export in src/ui/k.js for import "helper"',
    'with a name from elsewhere': 'it needs something that this version does not have: helper',
    'the save': 'src/core/save.js may not change in a live update',
    'the page': 'index.html may not change in a live update',
    'the speed': 'it changes the race version (src/race/kart.js), and the commit does not say that racing is the same',
    'with a name': "src/ui/c.js: By Acme   [Acme]",
    'for another file that is new': 'it does not build: build-site: src/ui/f.js wants screen.js',
    'with a picture': 'assets/d.png may not change in a live update',
    'the website': 'it changes nothing in this app',
    'assets/b.png': 'another size', 'assets/c.png': 'nobody has looked at it for this edition', 'assets/d.png': 'nobody has looked at it for this edition',
  });
  assert.deepEqual(Object.keys(scripts()), ['src/race/kart.js', 'src/ui/a.js', 'src/ui/h.js', 'styles/main.css']);
  assert.match(scripts()['src/race/kart.js'], /^export const speed = '1';\n\n\n\nexport const paint = 'blue';\n/, 'the fix alone, on the file as this version has it');
  assert.deepEqual(refuses(server.app(FIXES), JSON.parse(readFileSync(join(started.kept, 'bundle.json'), 'utf8'))), null);
  ok('small fixes: the marked ones that fit, each alone, and none with a new file, line, name, or race, a guarded file, or something that the version lacks');

  /* taken back, and back again */
  const gone = repo.revert(first); repo.revert(pull); server.live = repo.git('rev-parse', 'HEAD'); await did(FIXES, 'published');
  assert.deepEqual(Object.keys(scripts()), ['src/race/kart.js'], 'a fix, or a whole pull request, that was reverted');
  server.live = repo.revert(gone); await did(FIXES, 'published');
  assert.equal(scripts()['src/ui/a.js'], js('a', 'mended'), 'a revert that was reverted');
  ok('a fix goes when it is reverted, and comes back with it');

  /* one that does not start */
  repo.commit('x\n\nLive: j', { 'src/ui/j.js': js('j', 'mended') }); repo.commit('x\n\nLive: h', { 'src/ui/h.js': js('h', 'hangs') }); server.live = repo.commit('x\n\nLive: its style', { 'styles/main.css': 'c{}\n' });
  refuse = read => read('src/ui/h.js').includes('hangs');
  r = await did(FIXES, 'published');
  assert.equal(why(r).h, 'the game does not start with it'); assert.deepEqual(r.fixes.map(f => f.what), ['a was broken', 'the paint', 'j', 'its style']);
  assert.deepEqual(Object.keys(scripts()), ['src/race/kart.js', 'src/ui/a.js', 'src/ui/j.js', 'styles/main.css']);
  refuse = read => read('assets/boost.mp3') === 'silence'; text = server.text(FIXES);
  server.live = repo.commit('Silence', { 'assets/boost.mp3': 'silence' }); await did(FIXES, 'failed'); log = started.length; await did(FIXES, 'failed');
  assert.deepEqual([server.text(FIXES), started.length], [text, log], 'nothing goes up, and it is not tried again before the website changes');
  server.live = repo.commit('No browser', { 'docs/a.md': 'c' }); refuse = () => true; assert.match((await did(FIXES, 'failed')).why, /not even the installed copy/);
  refuse = () => false; await did(FIXES, 'published'); server.live = repo.commit('Sound', { 'assets/boost.mp3': 'quiet' });
  ok('a fix with which the game does not start stays behind, and the rest goes on');

  /* too many, both apps at once, and whose commit and whose key */
  const many = Object.fromEntries(Array.from({ length: 26 }, (_, i) => [`src/ui/n${i}.js`, js('n', 'broken')]));
  const BOTH = repo.commit('Version 1.0.3', { ...many, 'apps/apple/project.yml': project('FIXES', 'CONTENT') });
  repo.commit('x\n\nLive: 26 files', Object.fromEntries(Object.keys(many).map(p => [p, js('n', 'mended')]))); server.live = repo.commit('x\n\nLive: 25 files', Object.fromEntries(Object.keys(many).slice(1).map(p => [p, js('n', 'mended well')])));
  assert.equal(why(await did(BOTH, 'nothing'))['26 files'], 'more than 25 files with it');
  repo.commit('x', { 'src/ui/n0.js': js('n', 'other') }); const theirs = repo.commit('x\n\nLive: n0', { 'src/ui/n0.js': js('n', 'other, mended') });
  assert.equal((await publish(BOTH, {}, ['IOS', 'MAC_OS'])).left[0].why, 'this version takes no scripts', 'one list for two apps holds what both take');
  repo.git('update-ref', 'refs/remotes/origin/main', 'main^'); repo.git('remote', 'add', 'origin', join(home, 'away')); execFileSync('git', ['clone', '-q', '--bare', dir, join(home, 'away')]); repo.git('--git-dir', join(home, 'away'), 'update-ref', 'refs/heads/main', 'main^');
  server.live = theirs; log = started.length;
  assert.match((await did(FIXES, 'failed')).why, /not on a commit of main/);
  server.live = repo.git('rev-parse', 'main^');
  assert.match((await did(FIXES, 'failed', { with: { key: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey } })).why, /another key/);
  assert.equal(started.length, log);
  ok('no more than 25 files, what both apps take, only a commit of main, and only with the key of the app');
}
/* ---------- the game itself ---------- */
async function wholeGame() {
  const dir = join(home, 'repo'), sparse = (...a) => execFileSync('git', a, { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
  execFileSync('git', ['clone', '-q', '--shared', '--no-checkout', ROOT, dir]);
  sparse('sparse-checkout', 'set', '--no-cone', '/*', '!/screenshots/'); sparse('checkout', '-q', '-B', 'main', execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim());
  const repo = repository(dir), server = folder(), json = p => JSON.parse(repo.text(p)), project = repo.text('apps/apple/project.yml');
  const version = repo.commit('A version with the updater', { 'apps/apple/Shared/LiveKey.swift': swift, 'apps/apple/project.yml': project.replace(/BK_GAME_UPDATES: "NO"/g, 'BK_GAME_UPDATES: FIXES') });

  // German put right, a joke with a better end in English, and another picture of the same size
  const locales = readdirSync(join(dir, 'i18n/locales'), { recursive: true }).filter(f => f.endsWith('.json')).map(f => 'i18n/locales/' + f);
  const german = locales.find(f => f.startsWith('i18n/locales/de/') && json(f)['Quick Race']);
  repo.commit('Say it better in German', { [german]: { ...json(german), 'Quick Race': 'Ganz schnelles Rennen' } });
  const sources = json('i18n/sources/game.json'), code = repo.text('src/content/lobby.js'), joke = sources.find(l => /^[\w ,.]{20,}$/.test(l) && code.split(l).length === 2), better = joke + ' Again.';
  const renamed = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k === joke ? better : k, v]));
  repo.commit('A better end', { 'src/content/lobby.js': code.replace(joke, better), 'i18n/sources/game.json': sources.map(l => (l === joke ? better : l)), 'editions/store/reworded.json': { [joke]: better },
    ...Object.fromEntries(locales.filter(f => Object.hasOwn(json(f), joke)).map(f => [f, renamed(json(f))])) });
  const seen = json('editions/store/seen.json'), kind = p => picture(readFileSync(join(dir, p))), ads = Object.keys(seen).filter(p => p.startsWith('assets/boards/') && existsSync(join(dir, p)) && !existsSync(join(dir, 'editions/store/files', p)));
  const other = ads.find(p => p !== ads[0] && kind(p) === kind(ads[0]) && seen[p] !== seen[ads[0]]);
  repo.commit('Another picture', { [ads[0]]: readFileSync(join(dir, other)), 'editions/store/seen.json': { ...seen, [ads[0]]: seen[other] } });

  // two fixes, one of them to a file that decides a race, and one with a line that the version does not know
  repo.commit('Mend the menus\n\nLive: the menus', { 'src/ui/menus.js': repo.text('src/ui/menus.js') + '\nglobalThis.BK_MENDED = true;\n' });
  repo.commit('Mend a sign\n\nLive: a sign', { 'src/tracks/davos.js': repo.text('src/tracks/davos.js') + '\nglobalThis.BK_PAINTED = true;\n', 'tools/race-same.json': { same: { ...json('tools/race-same.json').same, 'src/tracks/davos.js': ['its own', 'the one before'] } } });
  server.live = repo.commit('A new button\n\nLive: a button', { 'src/ui/results.js': repo.text('src/ui/results.js') + "\nexport const later = () => t('Maybe another time');\n" });

  const [r] = await publishLive({ onSale: [{ platform: 'IOS', version: '1', commit: version }], clone: dir, state: join(home, 'state') }, { key, server });
  assert.equal(r.did, 'published', JSON.stringify(r));
  const app = server.app(version), lines = JSON.parse(app.has['i18n/live.json']);
  assert.deepEqual(Object.keys(app.files), [ads[0], 'i18n/live.json', 'src/tracks/davos.js', 'src/ui/menus.js']);
  assert.deepEqual([r.fixes.map(f => f.what), r.left.map(l => l.why)], [['the menus', 'a sign'], ['a new line for players: "Maybe another time"']]);
  assert.equal(lines.en[joke], better); assert.equal(lines.de['Quick Race'], 'Ganz schnelles Rennen');
  assert.ok(app.has['src/ui/menus.js'].includes('BK_MENDED') && app.has['src/tracks/davos.js'].includes('BK_PAINTED'));
  ok(`the game: ${r.why}, started in a browser with its own check, race version ${app.race} as before`);
}

if (process.argv.includes('--game')) await wholeGame(); else { await rules(); await history(); }
console.log('live-check: ok');
