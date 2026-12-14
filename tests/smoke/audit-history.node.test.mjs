import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessAuditHistory } from '../../src/features/audit/scanHistory.ts';

const current = '2026-12-07T12:00:00Z';
const point = (changes = {}) => ({
  score: 72, severity: 'medium', issue_count: 0, created_at: '2026-12-06T12:00:00Z',
  coverage: 'full', fetched_status: 200, issues: [], ...changes,
});

test('legacy history without fetch diagnostics cannot supply a score trend or delta', () => {
  assert.deepEqual(assessAuditHistory([
    { score: 88, severity: 'high', issue_count: 1, created_at: '2026-12-06T12:00:00Z' },
  ], current), { history: [], previous_score: null, previous_at: null });
});

test('failed and limited history is excluded even with contradictory full coverage', () => {
  for (const diagnostic of [
    { issues: [{ id: 'fetch_failed' }] }, { issues: [{ id: 'scan_coverage_limited' }] },
    { fetched: false }, { fetched_status: null }, { fetched_status: 404 },
    { coverage: 'limited' }, { coverage: 'failed' }, { fetch_error: 'timeout' },
  ]) assert.equal(assessAuditHistory([point(diagnostic)], current).history.length, 0);
});

test('verified history is chronological and delta uses only an earlier verified scan', () => {
  const future = point({ created_at: '2026-12-08T12:00:00Z', score: 99 });
  const old = point({ created_at: '2026-12-05T12:00:00Z', score: 70 });
  const previous = point({ score: 75 });
  const result = assessAuditHistory([future, previous, old], current);
  assert.deepEqual(result.history.map((p) => p.score), [70, 75, 99]);
  assert.equal(result.previous_score, 75);
  assert.equal(result.previous_at, previous.created_at);
});

test('invalid scores/dates and missing findings cannot supply history', () => {
  for (const bad of [
    { score: NaN }, { score: Infinity }, { score: -1 }, { score: 101 },
    { created_at: 'invalid' }, { issues: undefined },
  ]) assert.equal(assessAuditHistory([point(bad)], current).history.length, 0);
  assert.deepEqual(assessAuditHistory(null, current).history, []);
});
