import assert from 'node:assert/strict';
import test from 'node:test';
import { countTesters, insertCounts } from './testflight-counts.mjs';

test('one external tester across groups, including direct assignments but excluding internal-only and revoked testers', async () => {
  const page = (data, total = data.length, next) => ({ data, meta: { paging: { total } }, links: { next } });
  const groups = page([
    { id: 'team', attributes: { isInternalGroup: true } },
    { id: 'friends', attributes: { isInternalGroup: false, publicLinkEnabled: true, publicLinkLimitEnabled: true, publicLinkLimit: 10000 } },
    { id: 'other', attributes: { isInternalGroup: false } },
  ]);
  const tester = (id, state, ids, inviteType = 'EMAIL') => ({ id, attributes: { state, inviteType },
    relationships: { betaGroups: page(ids.map(id => ({ id }))) } });
  const first = page([tester('one', 'INSTALLED', ['team']), tester('two', 'INSTALLED', ['team', 'friends', 'other']),
    tester('three', 'ACCEPTED', ['friends'], 'PUBLIC_LINK')], 7, 'https://api.appstoreconnect.apple.com/v1/betaTesters?cursor=next');
  const last = page([tester('four', 'INSTALLED', ['friends'], 'PUBLIC_LINK'), tester('five', 'REVOKED', ['friends']),
    tester('six', 'INVITED', ['other']), tester('seven', 'INSTALLED', [])], 7);
  const get = url => url.pathname.includes('/apps/') ? groups : url.searchParams.has('cursor') ? last : first;
  const result = await countTesters('app', get, 'friends');
  assert.deepEqual(result, { signedUp: 4, installed: 3, viaLink: 2, installedViaLink: 1, pending: 1, linkEnabled: true, linkLimit: 10000 });
  assert.throws(() => insertCounts([{ ...result, checkedAt: 1, linkLimit: 'bad' }]));
  last.data.pop();
  await assert.rejects(countTesters('app', get, 'friends'), /Incomplete Apple list/);
  first.links.next = 'https://example.com/v1/betaTesters';
  await assert.rejects(countTesters('app', get, 'friends'), /Unexpected Apple address/);
  first.links.next = null;
  first.meta.paging.total = 3;
  first.data[1].relationships.betaGroups.data.pop();
  await assert.rejects(countTesters('app', get, 'friends'), /Incomplete group membership/);
});
