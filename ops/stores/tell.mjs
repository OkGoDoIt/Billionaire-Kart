/* What only the owner can settle, in needs-owner.json: [{ at, platform, what, nextStep }]. An entry stays for as long as the
   job finds the same thing, and is gone with the first wake that does not. A new one is also shown once as a notification. */
import { execFileSync } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const read = (file, missing) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return missing; throw e; } };
export function save(file, value) { writeFileSync(file + '.tmp', JSON.stringify(value, null, 2) + '\n'); renameSync(file + '.tmp', file); }

/** On this Mac's screen. The text goes in as an argument, so nothing in it can be a command. */
export const banner = ({ platform, what }) => execFileSync('/usr/bin/osascript', ['-e', 'on run words', '-e', 'display notification (item 1 of words) with title "Billionaire Kart" subtitle (item 2 of words)', '-e', 'end run', '--', what, platform], { stdio: 'ignore' });

/** `problems` is everything this wake found. `unseen` says of an older entry that this wake could not look there. */
export function tell(dir, problems, { unseen = () => false, notify = banner } = {}) {
  const file = join(dir, 'needs-owner.json'), had = read(file, []), same = (a, b) => a.platform === b.platform && a.what === b.what;
  const fresh = problems.filter((p, i) => !had.some(h => same(h, p)) && problems.findIndex(o => same(o, p)) === i);
  const list = [...had.filter(h => unseen(h) || problems.some(p => same(h, p))), ...fresh.map(p => ({ at: new Date().toISOString(), ...p }))];
  if (JSON.stringify(list) === JSON.stringify(had)) return list;
  save(file, list);
  for (const p of fresh) { console.log(`Needs the owner, ${p.platform}: ${p.what} ${p.nextStep}`); try { notify(p); } catch { /* nobody is logged in: the file says it */ } }
  return list;
}
