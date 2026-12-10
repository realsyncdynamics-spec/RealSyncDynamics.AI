/**
 * SF-009: pure evidence-chain contract. Inputs are untrusted claims.
 * This is not authorization, persistence, attestation or a release runner.
 * Even a complete structural trace is NOT proof of a live release.
 */
export const stages = Object.freeze([
  'discovery', 'rea_analysis', 'prioritization', 'specification',
  'implementation', 'security_review', 'independent_review', 'release_approval',
  'merge', 'deployment', 'live_verification', 'feedback'
]);
const id = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const sha = x => typeof x === 'string' && /^[0-9a-f]{40}$/.test(x);
const digest = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const cents = x => Number.isSafeInteger(x) && x >= 0;
const require = (condition, reason) => { if (!condition) throw Error(reason); };
const shape = (x, keys) => x !== null && typeof x === 'object' &&
  (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null) &&
  Reflect.ownKeys(x).length === keys.length &&
  keys.every(k => Object.hasOwn(x,k) &&
    Object.hasOwn(Object.getOwnPropertyDescriptor(x,k) ?? {},'value'));
const identityKeys = ['tenantId','jobId','repository','branch','baseCommitSha','maxCostCents'];
const identityValid = x => shape(x,identityKeys) && id(x.tenantId) && id(x.jobId) &&
  x.repository === 'realsyncdynamics-spec/RealSyncDynamics.AI' &&
  typeof x.branch === 'string' && /^sf-[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(x.branch) &&
  sha(x.baseCommitSha) && cents(x.maxCostCents);
const receiptKeys = ['tenantId','jobId','repository','baseCommitSha','stage','actorId',
  'externalId','evidenceSha256','releaseCommitSha','costCents','outcome','atMs'];
const denied = Object.freeze({canExecute:false,canSpend:false,canMerge:false,canDeploy:false});
/** Project an append-only candidate trace without granting any permissions. */
export function projectReleaseChain(identity, receipts) {
  require(identityValid(identity),'chain_identity_invalid');
  require(Array.isArray(receipts) && receipts.length <= stages.length,'chain_trace_invalid');
  const seen = new Set();
  let spentCents = 0, previousTime = 0, released = null, implementer = null,
    reviewer = null, terminal = null;
  for (let i=0;i<receipts.length;i++) {
    const r=receipts[i];
    require(!terminal && shape(r,receiptKeys),'chain_receipt_invalid');
    require(r.tenantId === identity.tenantId && r.jobId === identity.jobId &&
      r.repository === identity.repository && r.baseCommitSha === identity.baseCommitSha,
      'chain_identity_mismatch');
    require(r.stage === stages[i],'chain_stage_order');
    require(id(r.actorId) && id(r.externalId) && digest(r.evidenceSha256) &&
      cents(r.costCents) && cents(r.atMs) && r.atMs >= previousTime &&
      ['passed','failed','blocked'].includes(r.outcome),'chain_receipt_invalid');
    require(!seen.has(r.externalId),'chain_duplicate_receipt');
    seen.add(r.externalId);
    require(r.costCents <= identity.maxCostCents-spentCents,'chain_budget_exceeded');
    spentCents += r.costCents; previousTime = r.atMs;
    if (r.stage === 'implementation') implementer = r.actorId;
    if (r.stage === 'independent_review') {
      require(r.actorId !== implementer,'chain_review_not_independent');
      reviewer = r.actorId;
    }
    if (r.stage === 'release_approval') require(r.actorId !== implementer &&
      r.actorId !== reviewer,'chain_approval_not_independent');
    if (r.stage === 'merge' && r.outcome === 'passed') {
      require(sha(r.releaseCommitSha),'chain_merge_sha_required'); released=r.releaseCommitSha;
    } else if (released !== null) {
      require(r.releaseCommitSha === released,'chain_release_sha_mismatch');
    } else require(r.releaseCommitSha === null,'chain_premature_release_sha');
    if (r.outcome !== 'passed') terminal=r.outcome;
  }
  const complete = !terminal && receipts.length === stages.length;
  return Object.freeze({
    schemaVersion:1, jobId:identity.jobId, tenantId:identity.tenantId,
    repository:identity.repository, branch:identity.branch, baseCommitSha:identity.baseCommitSha,
    version:receipts.length, spentCents, releaseCommitSha:released,
    stage:terminal ? receipts.at(-1).stage : (complete ? null : stages[receipts.length]),
    status:terminal ? terminal : complete ? 'structurally_complete_unverified' : 'awaiting_evidence',
    evidenceAuthenticated:false, liveVerified:false, authority:denied
  });
}
/** Optimistic version validation only; durable CAS must be performed server-side. */
export function appendReleaseReceipt(identity, receipts, expectedVersion, receipt) {
  const before=projectReleaseChain(identity,receipts);
  require(expectedVersion === before.version,'chain_version_conflict');
  require(before.status === 'awaiting_evidence','chain_terminal');
  const next=[...receipts,Object.freeze({...receipt})];
  const projection=projectReleaseChain(identity,next);
  return Object.freeze({receipts:Object.freeze(next),projection});
}
