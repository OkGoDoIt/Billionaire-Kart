#!/usr/bin/env node
/* What is wrong with the game right now, from the server's loopback port. On another computer, use an SSH tunnel.
   --check exits 1 for an alert, 0 for no alert, and 2 if the check itself failed. See docs/problems.md. */
import { parseArgs, stripVTControlCharacters } from 'node:util';
try {
  const { values: { port, days, all, tests, check } } = parseArgs({ options: {
    port: { type: 'string', default: '5105' }, days: { type: 'string', default: '7' },
    all: { type: 'boolean' }, tests: { type: 'boolean' }, check: { type: 'boolean' },
  } });
  if (!/^\d{1,5}$/.test(port) || !/^\d{1,3}$/.test(days) || +days < 1 || +days > 365) throw Error('Expected --port PORT and --days 1…365.');
  const params = new URLSearchParams({ days, all: !!all, tests: !!tests });
  const response = await fetch('http://127.0.0.1:' + port + '/ops/problems?' + params, {
    headers: { 'X-BK-Command': 'problems' }, redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error('Server returned HTTP ' + response.status);
  const s = await response.json();
  const line = v => console.log(stripVTControlCharacters(v).replace(/[\x00-\x1f\x7f-\x9f]/g, ' '));
  line(`${tests ? 'Tests' : 'Players'} · ${days}d · ${s.now.visits} visits, ${s.now.crashedVisits} crashed · ${s.now.races} races, ${s.now.crashedRaces} crashed · ${s.now.vanished} disappeared`);
  for (const warning of s.why) line('! ' + warning);
  for (const p of s.problems) line(`#${p.id} ${p.status} · ${p.people} affected · ${p.times} reports · ${p.title}${p.place ? ' · ' + p.place : ''} · ${p.last} · /admin/problems/${tests ? 'tests' : p.status === 'Open' ? 'current' : 'fixed'}/p${p.id}`);
  if (!s.problems.length) line('No problems in this period.');
  if (check && s.state !== 'ok') process.exitCode = 1;
} catch (error) {
  console.error('problems:', error.message);
  process.exitCode = 2;
}
