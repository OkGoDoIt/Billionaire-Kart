#!/usr/bin/env node
/* Read-only. By default give the feedback counts and device families, never tester identities, pictures, or comments.
   --build 1550 adds per-platform TestFlight totals and any diagnostics available from Apple. --comments is private. */
const base = 'https://api.appstoreconnect.apple.com';
const args = process.argv.slice(2), comments = args.includes('--comments'), json = args.includes('--json');
const build = args.includes('--build') ? args[args.indexOf('--build') + 1] : null;
if (build !== null && !/^\d+$/.test(build) || args.some(a => !['--build', '--comments', '--json', build].includes(a))) {
  console.error('Usage: node apps/apple/scripts/feedback.mjs [--build number] [--comments] [--json]');
  process.exit(2);
}

async function get(path, accept = 'application/json', optional = false) {
  const url = new URL(path, base);
  if (url.origin !== base || !url.pathname.startsWith('/v1/')) throw Error('Unexpected feedback address');
  const { token } = await import('./connect.mjs');
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token(), Accept: accept }, redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (optional && r.status === 404) return null; // A TestFlight build may have no published App Store diagnostics.
  if (!r.ok) throw Error('HTTP ' + r.status);
  return r.json();
}

async function* pages(path) {
  while (path) {
    const result = await get(path);
    yield result;
    path = result.links?.next;
  }
}

async function submissions(appId, type) {
  const fields = 'createdDate,deviceFamily,osVersion,build' + (comments ? ',comment' : '');
  const params = new URLSearchParams({ include: 'build', ['fields[' + type + ']']: fields, 'fields[builds]': 'version', limit: '100' });
  const rows = [];
  for await (const { data, included } of pages('/v1/apps/' + appId + '/' + type + '?' + params)) {
    const builds = new Map((included || []).filter(x => x.type === 'builds').map(x => [x.id, x.attributes.version]));
    for (const { attributes: a, relationships } of data) {
      const version = builds.get(relationships?.build?.data?.id) || 'unknown';
      if (build && build !== version) continue;
      rows.push({ at: a.createdDate, kind: type === 'betaFeedbackCrashSubmissions' ? 'Crash' : 'Screenshot', version,
        device: a.deviceFamily, os: a.osVersion, comment: comments ? a.comment : undefined });
    }
  }
  return rows;
}

async function metrics(appId) {
  const results = [];
  for (const platform of ['IOS', 'MAC_OS']) {
    const params = new URLSearchParams({ 'filter[app]': appId, 'filter[version]': build, 'filter[preReleaseVersion.platform]': platform });
    for await (const { data } of pages('/v1/builds?' + params)) for (const { id } of data) {
      const path = '/v1/builds/' + id;
      const usage = await get(path + '/metrics/betaBuildUsages', undefined, true);
      const points = usage?.data.flatMap(d => d.dataPoints || []) || [];
      const hangs = await get(path + '/diagnosticSignatures?filter[diagnosticType]=HANGS&limit=200', undefined, true);
      const perf = platform === 'IOS' ? await get(path + '/perfPowerMetrics?filter[metricType]=HANG,MEMORY,TERMINATION',
        'application/vnd.apple.xcode-metrics+json', true) : null;
      results.push({ platform, build, points, hangSignatures: hangs ? hangs.meta?.paging?.total ?? hangs.data.length : null,
        metrics: perf?.productData?.length ? perf.productData : null });
    }
  }
  if (!results.length) throw Error('No matching build');
  return results;
}

try {
  const { appId } = await import('./connect.mjs');
  const rows = [...await submissions(appId, 'betaFeedbackCrashSubmissions'), ...await submissions(appId, 'betaFeedbackScreenshotSubmissions')];
  rows.sort((a, b) => b.at.localeCompare(a.at));
  const builds = build ? await metrics(appId) : [];
  if (json) console.log(JSON.stringify({ builds, feedback: rows }, null, 2));
  else {
    console.log('TestFlight feedback reports:', rows.length);
    for (const r of rows) console.log([r.at, r.kind, 'build ' + r.version, r.device, r.os, r.comment].filter(Boolean).join(' · ').replace(/[\p{Cc}\p{Cf}]/gu, ' '));
    for (const b of builds) {
      console.log(b.platform, 'build', b.build);
      if (!b.points.length) console.log('  No usage figures available.');
      for (const { values: v, start, end } of b.points) console.log(' ', start || '', end || '', 'sessions', v.sessionCount ?? '?',
        '· crashes', v.crashCount ?? '?', '· installs', v.installCount ?? '?', '· feedback', v.feedbackCount ?? '?');
      console.log('  Hang signatures', b.hangSignatures ?? 'unavailable');
      if (b.platform === 'IOS') console.log('  Memory, hangs, and terminations', b.metrics ? JSON.stringify(b.metrics, null, 2) : 'unavailable');
    }
  }
} catch (error) {
  console.error('Could not read TestFlight feedback.', /^(HTTP \d+|No matching build)$/.test(error.message) ? error.message : 'Check App Store Connect access.');
  process.exitCode = 2;
}
