import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTenantAuditPipeline } from '../../supabase/functions/tenant-audit/pipeline.ts';

const input = { tenantId: 'tenant', websiteId: null, url: 'https://example.com', userId: 'user' };
const good = {
  ok: true, audit_id: 'audit', domain: 'example.com', score: 100, severity: 'pass',
  fetched: true, fetched_status: 200, fetch_error: null, coverage: 'full', issues: [],
};

function setup(response) {
  const state = { runs: [], evidence: [], events: [], updates: [], findings: [
    { id: 'old', dedupe_key: 'gdpr_audit.old:example.com', status: 'open', raw_payload: {} },
  ] };
  const admin = { from: () => ({
    insert: async (row) => { state.runs.push(row); return { error: null }; },
    update: (patch) => ({ eq: async (_col, id) => {
      Object.assign(state.runs.find((run) => run.id === id), patch);
      return { error: null };
    } }),
    select: () => ({ eq: async () => ({ data: [], error: null }) }),
  }) };
  const repo = {
    listWebsites: async () => [],
    latestEvidenceHash: async () => null,
    appendEvidence: async (row) => { state.evidence.push(row); return { id: row.id }; },
    listTrackedFindings: async () => state.findings,
    updateFinding: async (id, _status, patch) => {
      state.updates.push(patch); Object.assign(state.findings.find((f) => f.id === id), patch); return 1;
    },
    insertFinding: async () => { throw new Error('unexpected finding insert'); },
  };
  return { state, deps: { admin, repo, callGdprAudit: async () => response,
    emit: async (event) => { state.events.push(event); } } };
}

for (const [name, diagnostic, code] of [
  ['DNS failure', { fetched: false, fetched_status: null, fetch_error: 'DNS', coverage: 'failed' }, 'TARGET_UNREACHABLE'],
  ['HTTP 404', { fetched_status: 404 }, 'TARGET_NOT_ASSESSABLE'],
  ['HTTP 500', { fetched_status: 500 }, 'TARGET_NOT_ASSESSABLE'],
  ['JavaScript shell', { coverage: 'limited' }, 'TARGET_NOT_ASSESSABLE'],
  ['persisted fetch failure', { issues: [{ id: 'fetch_failed' }] }, 'TARGET_NOT_ASSESSABLE'],
  ['persisted limited coverage', { issues: [{ id: 'scan_coverage_limited' }] }, 'TARGET_NOT_ASSESSABLE'],
  ['missing fetch status', { fetched_status: null }, 'TARGET_NOT_ASSESSABLE'],
]) test(`${name}: no score, evidence, completion or resolved findings`, async () => {
  const { state, deps } = setup({ ...good, ...diagnostic, score: 88 });
  const result = await runTenantAuditPipeline(deps, input);
  assert.equal(result.ok, false);
  assert.equal(result.code, code);
  assert.equal('score' in result, false);
  assert.equal(state.runs[0].status, 'failed');
  assert.equal(state.evidence.length, 0);
  assert.equal(state.updates.length, 0);
  assert.equal(state.findings[0].status, 'open');
  assert.equal(state.events.some((e) => e.type === 'audit.scan_completed'), false);
  assert.equal(JSON.stringify(state.events).includes('"score"'), false);
});

test('successful full-coverage scan still completes and resolves absent findings', async () => {
  const { state, deps } = setup(good);
  const result = await runTenantAuditPipeline(deps, input);
  assert.equal(result.ok, true);
  assert.equal(result.score, 100);
  assert.equal(state.runs[0].status, 'completed');
  assert.equal(state.evidence.length, 1);
  assert.equal(state.findings[0].status, 'resolved');
  assert.equal(state.events.at(-1).type, 'audit.scan_completed');
});
