import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessAuditResult } from '../../src/features/audit/scanAssessment.ts';

test('a DNS failure cannot become a green 88/100 result', () => {
  const result = assessAuditResult({
    fetched: false, fetched_status: null, fetch_error: 'target host does not resolve',
    issues: [{ id: 'fetch_failed' }],
  });
  assert.equal(result.assessable, false);
  assert.equal(result.coverage, 'failed');
});

test('shared legacy reports retain the failure even without fetch metadata', () => {
  assert.equal(assessAuditResult({ issues: [{ id: 'fetch_failed' }] }).assessable, false);
});

test('explicit fetch failure overrides contradictory full coverage', () => {
  for (const diagnostic of [
    { fetched: false }, { fetched_status: null }, { fetch_error: 'timeout' },
    { coverage: 'failed' }, { issues: [{ id: 'fetch_failed' }] },
  ]) {
    assert.equal(assessAuditResult({ coverage: 'full', ...diagnostic }).assessable, false);
  }
});

test('error pages do not score as the requested website', () => {
  for (const status of [403, 404, 429, 500, 503]) {
    const result = assessAuditResult({ fetched: true, fetched_status: status });
    assert.equal(result.assessable, false);
    assert.match(result.notice, new RegExp(`HTTP ${status}`));
  }
});

test('limited rendering stays limited in a cold shared report', () => {
  const notice = 'Nur das JavaScript-Grundgerüst wurde erfasst.';
  assert.deepEqual(
    assessAuditResult({ issues: [{ id: 'scan_coverage_limited', detail: notice }] }),
    { assessable: false, coverage: 'limited', notice },
  );
  assert.equal(assessAuditResult({ coverage: 'limited' }).assessable, false);
});

test('successful website scans still render their measured result', () => {
  for (const issues of [[], [{ id: 'no_hsts' }], [{ id: 'tracker_no_consent' }]]) {
    assert.equal(assessAuditResult({ fetched: true, fetched_status: 200, coverage: 'full', issues }).assessable, true);
    assert.equal(assessAuditResult({ issues }).assessable, true);
  }
});
