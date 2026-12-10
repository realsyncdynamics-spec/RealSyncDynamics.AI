import test from 'node:test';
import assert from 'node:assert/strict';
import { stages, projectReleaseChain, appendReleaseReceipt } from '../release-chain.mjs';

const identity = Object.freeze({
  tenantId:'tenant-test', jobId:'job-test', repository:'realsyncdynamics-spec/RealSyncDynamics.AI',
  branch:'sf-test', baseCommitSha:'a'.repeat(40), maxCostCents:1200
});
const release = 'b'.repeat(40);
const trace = () => stages.map((stage,i) => ({
  tenantId:identity.tenantId, jobId:identity.jobId, repository:identity.repository,
  baseCommitSha:identity.baseCommitSha, stage, actorId:'actor-'+i, externalId:'event-'+i,
  evidenceSha256:'c'.repeat(64), releaseCommitSha:i>=stages.indexOf('merge')?release:null,
  costCents:100, outcome:'passed', atMs:i+1
}));
test('each stage advances in order, PR is not completion, complete trace remains unverified', () => {
  let receipts=[];
  for (const [i,r] of trace().entries()) {
    const result=appendReleaseReceipt(identity,receipts,i,r);
    receipts=result.receipts;
    assert.equal(result.projection.version,i+1);
    assert.equal(result.projection.liveVerified,false);
    assert.equal(result.projection.evidenceAuthenticated,false);
    assert.deepEqual(result.projection.authority,{canExecute:false,canSpend:false,canMerge:false,canDeploy:false});
    assert.equal(result.projection.stage,stages[i+1]??null);
    assert.equal(result.projection.status,i===stages.length-1?'structurally_complete_unverified':'awaiting_evidence');
  }
  assert.equal(projectReleaseChain(identity,receipts).spentCents,1200);
  assert.throws(()=>appendReleaseReceipt(identity,receipts,12,trace()[0]),/chain_terminal/);
});
test('reject skipped, reordered, foreign, duplicate and malformed evidence',()=>{
  const t=trace();
  assert.throws(()=>projectReleaseChain(identity,[t[1]]),/chain_stage_order/);
  for (const key of ['tenantId','jobId','repository','baseCommitSha']) {
    assert.throws(()=>projectReleaseChain(identity,[{...t[0],[key]:'wrong'}]),/chain_identity_mismatch/);
  }
  assert.throws(()=>projectReleaseChain(identity,[t[0],{...t[1],externalId:t[0].externalId}]),/chain_duplicate_receipt/);
  assert.throws(()=>projectReleaseChain(identity,[{...t[0],evidenceSha256:'invalid'}]),/chain_receipt_invalid/);
  assert.throws(()=>projectReleaseChain(identity,[{...t[0],extra:true}]),/chain_receipt_invalid/);
  assert.throws(()=>projectReleaseChain(identity,[t[0],{...t[1],atMs:0}]),/chain_receipt_invalid/);
  const hiddenExtra=Object.defineProperty({...t[0]},'hidden',{value:true});
  assert.throws(()=>projectReleaseChain(identity,[hiddenExtra]),/chain_receipt_invalid/);
  const symbolExtra={...t[0],[Symbol('extra')]:true};
  assert.throws(()=>projectReleaseChain(identity,[symbolExtra]),/chain_receipt_invalid/);
});
test('budget and optimistic version fail closed',()=>{
  const t=trace();
  assert.throws(()=>projectReleaseChain({...identity,maxCostCents:99},[t[0]]),/chain_budget_exceeded/);
  assert.throws(()=>appendReleaseReceipt(identity,[t[0]],0,t[1]),/chain_version_conflict/);
  assert.throws(()=>projectReleaseChain(identity,[{...t[0],costCents:-1}]),/chain_receipt_invalid/);
});
test('review and approval must be independent',()=>{
  const t=trace(), impl=stages.indexOf('implementation'), rev=stages.indexOf('independent_review'), app=stages.indexOf('release_approval');
  const a=t.slice(0,rev+1); a[rev]={...a[rev],actorId:t[impl].actorId};
  assert.throws(()=>projectReleaseChain(identity,a),/chain_review_not_independent/);
  const b=t.slice(0,app+1); b[app]={...b[app],actorId:t[rev].actorId};
  assert.throws(()=>projectReleaseChain(identity,b),/chain_approval_not_independent/);
});
test('release SHA must bind merge, deploy, live verification and feedback',()=>{
  const t=trace(), m=stages.indexOf('merge');
  assert.throws(()=>projectReleaseChain(identity,[{...t[0],releaseCommitSha:release}]),/chain_premature_release_sha/);
  const a=t.slice(0,m+1); a[m]={...a[m],releaseCommitSha:null};
  assert.throws(()=>projectReleaseChain(identity,a),/chain_merge_sha_required/);
  for(let i=m+1;i<t.length;i++){
    const b=t.slice(0,i+1); b[i]={...b[i],releaseCommitSha:'d'.repeat(40)};
    assert.throws(()=>projectReleaseChain(identity,b),/chain_release_sha_mismatch/);
  }
});
test('failure or block stops further stages; no implicit retry or deployment',()=>{
  const t=trace();
  for(const outcome of ['failed','blocked']){
    const halted=[{...t[0],outcome}];
    assert.equal(projectReleaseChain(identity,halted).status,outcome);
    assert.throws(()=>appendReleaseReceipt(identity,halted,1,t[1]),/chain_terminal/);
    assert.throws(()=>projectReleaseChain(identity,[...halted,t[1]]),/chain_receipt_invalid/);
  }
});
