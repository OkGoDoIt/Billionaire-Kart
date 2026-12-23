/* tools/with-slot.mjs: a command's exit code comes through, and stopping it stops all that the command started before the
   slot is free again. Slots of its own, in a folder of its own, so it neither waits for the machine's nor takes one. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'bk-slot-check-')), TOOL = join(dirname(fileURLToPath(import.meta.url)), 'with-slot.mjs'), slot = join(dir, 'billionaire-kart-slots', 'slot-0');
const wait = ms => new Promise(r => setTimeout(r, ms)), alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (what, ms = 15000) => { for (const end = Date.now() + ms; !what(); await wait(20)) assert.ok(Date.now() < end, `not in time: ${what}`); };
const run = script => { const p = spawn(process.execPath, [TOOL, 'bash', '-c', script], { env: { ...process.env, CI: '', TMPDIR: dir, DIR: dir }, stdio: 'ignore' }); p.done = new Promise(r => p.on('exit', (code, signal) => r(signal || code))); return p; };
try {
  for (const code of [0, 7]) assert.equal(await run(`exit ${code}`).done, code);
  assert.equal(await run('kill -9 $$').done, 1);
  { const p = run('exec sleep 60'); await until(() => existsSync(slot)); await wait(300); p.kill('SIGINT'); assert.equal(await p.done, 130); }
  // a build with children: one of them takes a second to clean up, and one does not listen until it is told a second time
  for (const [signal, child, code, least] of [['SIGHUP', 'sleep 60', 129, 0], ['SIGTERM', "trap 'sleep 1; exit' TERM; while :; do sleep 0.1; done", 143, 900], ['SIGTERM', "trap '' TERM; while :; do sleep 0.1; done", 143, 1000]]) {
    rmSync(join(dir, 'pids'), { force: true });
    const p = run(`(${child}) & echo $! > "$DIR/child"; echo $$ $! > "$DIR/pids"; wait; sleep 60`);
    await until(() => existsSync(join(dir, 'pids')) && readFileSync(join(dir, 'pids'), 'utf8').endsWith('\n')); await wait(200);
    const pids = readFileSync(join(dir, 'pids'), 'utf8').trim().split(' ').map(Number), at = Date.now();
    assert.ok(pids.every(alive) && existsSync(slot)); p.kill(signal);
    if (child.startsWith("trap ''")) { await wait(1000); assert.ok(alive(pids[1]) && existsSync(slot)); p.kill(signal); }
    await until(() => { if (!pids.some(alive)) return true; assert.ok(existsSync(slot) || !pids.some(alive), 'the slot is taken while anything still runs'); });
    assert.equal(await p.done, code); assert.ok(!existsSync(slot), 'and free afterwards'); assert.ok(Date.now() - at >= least, 'it was given the time to end by itself');
  }
  console.log('slot-check: ok');
} finally { rmSync(dir, { recursive: true, force: true }); }
