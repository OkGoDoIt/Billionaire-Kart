#!/usr/bin/env node
/* Run any heavy command under the four-heavy-jobs rule (see slot.mjs): waits for a free slot, runs the
   command, and passes its exit code through. Use it for builds and test runs that are not one of the
   tools here, for example:  node tools/with-slot.mjs dotnet test server
   Stopped (Ctrl-C, SIGTERM, a timeout), it stops the command and everything that one started, and keeps the slot until
   they have ended. What is still there after ten seconds, or at a second signal, is killed. */
import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { takeSlot } from './slot.mjs';

const GRACE_MS = 10000, SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const [cmd, ...args] = process.argv.slice(2);
if (!cmd) { console.error('usage: node tools/with-slot.mjs <command> [args...]'); process.exit(2); }
await takeSlot(cmd);
const group = process.platform !== 'win32';   // a process group of its own, so that a build's own children can be reached
const child = spawn(cmd, args, { stdio: 'inherit', detached: group });
const tell = signal => { try { if (group) process.kill(-child.pid, signal); else child.kill(signal); return true; } catch (e) { return e.code === 'EPERM'; } };
let stopped = null;
for (const signal of SIGNALS) {
  process.removeAllListeners(signal);         // slot.mjs gives the slot back at once: here only when the command has ended
  process.on(signal, () => {
    if (stopped) return tell('SIGKILL');
    stopped = signal; tell(signal);
    setTimeout(() => tell('SIGKILL'), GRACE_MS);
    const code = 128 + constants.signals[signal];
    setInterval(() => { if (group ? !tell(0) : child.exitCode !== null || child.signalCode) process.exit(code); }, 100);
  });
}
child.on('exit', (code, signal) => { if (!stopped) process.exit(signal ? 1 : code ?? 1); });
child.on('error', e => { console.error(String(e)); process.exit(127); });
