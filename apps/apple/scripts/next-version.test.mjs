import assert from 'node:assert/strict';
import test from 'node:test';
import { nextVersion } from './next-version.mjs';

test('the next build has a number that Apple still takes', () => {
  const next = (versions, project = '1.0.0') => nextVersion(versions.map(([version, state]) => ({ version, state })), project);
  assert.equal(next([]), '1.0.0');
  // 22 December 2026: the iPhone's waits, and the Mac's was sent back
  assert.equal(next([['1.0.0', 'WAITING_FOR_REVIEW'], ['1.0.0', 'REJECTED']]), '1.0.0');
  // approved on one of the two is enough: both get the same number
  for (const state of ['READY_FOR_DISTRIBUTION', 'PROCESSING_FOR_DISTRIBUTION', 'PENDING_DEVELOPER_RELEASE']) assert.equal(next([['1.0.0', state], ['1.0.0', 'REJECTED']]), '1.0.1');
  // one platform ahead, and still being looked at
  assert.equal(next([['1.0.10', 'IN_REVIEW'], ['1.0.0', 'REPLACED_WITH_NEW_VERSION'], ['1.0.9', 'READY_FOR_DISTRIBUTION']]), '1.0.10');
  assert.equal(next([['1.0.10', 'READY_FOR_DISTRIBUTION'], ['1.0.9', 'READY_FOR_DISTRIBUTION']]), '1.0.11');
  // somebody raised it in the project, and it has come out since
  assert.equal(next([['1.0.4', 'READY_FOR_DISTRIBUTION']], '1.1.0'), '1.1.0');
  assert.equal(next([['1.1.0', 'READY_FOR_DISTRIBUTION'], ['1.0.4', 'REPLACED_WITH_NEW_VERSION']], '1.1.0'), '1.1.1');
  assert.throws(() => next([['1.0.0', 'A_STATE_APPLE_ADDS_LATER']]), /nobody here knows/);
  assert.throws(() => next([['1.0.0; rm', 'IN_REVIEW']]), /nobody here knows/);
});
