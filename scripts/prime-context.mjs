// SYNC-PRIME-001: read exactly one existing canonical task profile; no writes or model calls.
import { readFileSync } from 'node:fs';

const headings = Object.freeze({
  "website": "Profil Website (Landing, SEO, UI, Performance)",
  "voice-runtime": "Profil Voice Runtime",
  "security": "Profil Security",
  "database": "Profil Database (Supabase, RLS, Migrationen, Edge Functions)",
  "devops": "Profil DevOps (CI, Build, Deploy, Monitoring)",
  "qa": "Profil QA (Tests, Regressionen, E2E, Sicherheitsnachweise)"
});

function selectProfile(policy, profile) {
  if (!Object.hasOwn(headings,profile)) throw new Error("Unknown profile: use website, voice-runtime, security, database, devops or qa");
  if (typeof policy !== "string" || policy.length > 200000) throw new Error("Invalid or oversized policy");
  const lines=policy.split(/\r?\n/);
  const marker="### "+headings[profile];
  const starts=lines.flatMap((line,index)=>line===marker?[index]:[]);
  if(starts.length!==1) throw new Error("Expected exactly one canonical profile heading");
  const start=starts[0];
  let end=start+1;
  while(end<lines.length&&!/^#{1,3}\s/.test(lines[end])) end++;
  const result=lines.slice(start,end).join("\n").trimEnd();
  if(result.length>16000||result.trim()===marker) throw new Error("Empty or oversized profile");
  return result;
}

function selfTest(policy) {
  let passed=0;
  function check(condition) { if(!condition) throw new Error("Self-test failed at "+(passed+1)); passed++; }
  function rejects(fn) { try { fn(); return false; } catch { return true; } }
  for(const [profile,heading] of Object.entries(headings)) {
    const result=selectProfile(policy,profile);
    check(result.startsWith("### "+heading+"\n"));
    check(!Object.values(headings).some(h=>h!==heading&&result.split(/\r?\n/).includes("### "+h)));
  }
  check(rejects(()=>selectProfile(policy,"unknown")));
  check(rejects(()=>selectProfile(policy,"__proto__")));
  check(rejects(()=>selectProfile(policy,"../website")));
  check(rejects(()=>selectProfile("", "website")));
  check(rejects(()=>selectProfile("### "+headings.website+"\ntext\n### "+headings.website+"\nother","website")));
  check(rejects(()=>selectProfile("### "+headings.website,"website")));
  check(rejects(()=>selectProfile("### "+headings.website+"\n"+"x".repeat(16001),"website")));
  check(rejects(()=>selectProfile("x".repeat(200001),"website")));
  check(selectProfile("### "+headings.qa+"\r\n#### Test\r\nok\r\n## Next\r\nhidden","qa").endsWith("ok"));
  return passed;
}

try {
  const args=process.argv.slice(2);
  if(args.length!==1) throw new Error('Usage: node scripts/prime-context.mjs <profile|--self-test>');
  const policy=readFileSync(new URL('../docs/claude/CONTEXT_POLICY.md',import.meta.url),'utf8');
  if(args[0]==='--self-test') console.log('SYNC prime: '+selfTest(policy)+' tests passed');
  else console.log(selectProfile(policy,args[0]));
} catch(error) {
  console.error('SYNC prime: '+error.message);
  process.exitCode=1;
}
