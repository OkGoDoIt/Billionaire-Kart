#!/usr/bin/env node
/* A read-only look at TestFlight feedback. Never request a tester, email address, comment, screenshot, or crash dump.
   For the full feedback, follow the build number into the account's own TestFlight page. */
async function submissions(type) {
  const { appId, token } = await import('./connect.mjs');
  const fields = 'createdDate,deviceFamily,osVersion,build';
  const params = new URLSearchParams({ include: 'build', ['fields[' + type + ']']: fields, 'fields[builds]': 'version', limit: '100' });
  const base = 'https://api.appstoreconnect.apple.com';
  let url = new URL('/v1/apps/' + appId + '/' + type + '?' + params, base);
  const rows = [];
  while (url) {
    if (url.origin !== base) throw Error('Unexpected feedback address');
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token() }, redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw Error('HTTP ' + r.status);
    const { data, included, links } = await r.json();
    const builds = new Map((included || []).filter(x => x.type === 'builds').map(x => [x.id, x.attributes.version]));
    for (const { attributes: a, relationships } of data) {
      const version = builds.get(relationships?.build?.data?.id) || 'unknown';
      rows.push([a.createdDate, type === 'betaFeedbackCrashSubmissions' ? 'Crash' : 'Screenshot', 'build ' + version, a.deviceFamily, a.osVersion].filter(Boolean).join(' · '));
    }
    url = links?.next ? new URL(links.next, base) : null;
  }
  return rows;
}
try {
  const rows = [...await submissions('betaFeedbackCrashSubmissions'), ...await submissions('betaFeedbackScreenshotSubmissions')];
  console.log('TestFlight feedback reports:', rows.length);
  for (const row of rows.sort().reverse()) console.log(row.replace(/[^\w .:·,+-]/g, ''));
} catch (error) {
  console.error('Could not read TestFlight feedback. Check App Store Connect access.', /^HTTP \d+$/.test(error.message) ? error.message : '');
  process.exitCode = 2;
}
