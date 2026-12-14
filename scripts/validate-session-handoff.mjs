// SYNC-HANDOFF-001: structural validation only, not a permission or secret scanner.
import { readFileSync } from 'node:fs';

function validateHandoff(value) {
  const keys = ['schema_version','task_id','source_agent','target_agent','repository','branch','commit','context_summary','known_facts','open_questions','lessons','evidence','recommended_next_step'];
  const errors = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['expected object'];
  if (Object.keys(value).some(k => !keys.includes(k))) errors.push('unknown field');
  if (keys.some(k => !Object.prototype.hasOwnProperty.call(value,k))) errors.push('missing field');
  const plain = (s,max) => typeof s === 'string' && s.trim().length > 0 && s.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(s);
  if (value.schema_version !== 1) errors.push('unsupported schema version');
  for (const k of ['task_id','source_agent','target_agent','repository','branch']) if (!plain(value[k],160)) errors.push(k);
  if (typeof value.commit !== 'string' || !/^[0-9a-f]{40}$/i.test(value.commit)) errors.push('commit');
  if (!plain(value.context_summary,2048)) errors.push('context_summary');
  if (!plain(value.recommended_next_step,800)) errors.push('recommended_next_step');
  for (const k of ['known_facts','open_questions','lessons','evidence']) if (!Array.isArray(value[k]) || value[k].length > 8 || value[k].some(s => !plain(s,400))) errors.push(k);
  if (JSON.stringify(value).length > 8000) errors.push('packet exceeds 8000 characters');
  return errors;
}

function selfTest() {
  const base = {schema_version:1,task_id:'TEST-001',source_agent:'Claude Code',target_agent:'Codex',repository:'owner/repo',branch:'feat/test',commit:'a'.repeat(40),context_summary:'Verified task state',known_facts:['One fact'],open_questions:[],lessons:[],evidence:['git commit reference'],recommended_next_step:'Verify the next test'};
  const cases = [
    [base,true],
    [{...base,target_agent:'Claude Code'},true],
    [null,false],
    [[],false],
    [{...base,schema_version:2},false],
    [{...base,commit:'not-a-sha'},false],
    [{...base,unknown:true},false],
    [{...base,lessons:['x'.repeat(401)]},false],
    [{...base,known_facts:Array(9).fill('fact')},false],
    [{...base,recommended_next_step:' '},false],
    [{...base,context_summary:'a\nb'},false],
    [{...base,known_facts:Array(8).fill('x'.repeat(400)),lessons:Array(8).fill('x'.repeat(400)),evidence:Array(8).fill('x'.repeat(400))},false],
    [Object.fromEntries(Object.entries(base).filter(([k])=>k!=='evidence')),false]
  ];
  for (const [i,[value,expected]] of cases.entries()) {
    if ((validateHandoff(value).length===0)!==expected) throw new Error('test failed: '+i);
  }
  return cases.length;
}

if (process.argv.includes('--self-test')) {
  console.log('SYNC handoff: '+selfTest()+' tests passed');
} else {
  try {
    const raw = readFileSync(0,'utf8');
    if (raw.length > 16000) throw new Error('input too large');
    const errors = validateHandoff(JSON.parse(raw));
    if (errors.length) { console.error(errors.join('; ')); process.exitCode = 1; }
    else console.log('VALID: structure only; not a security or truth attestation');
  } catch { console.error('INVALID: unreadable, oversized or malformed JSON'); process.exitCode = 1; }
}
