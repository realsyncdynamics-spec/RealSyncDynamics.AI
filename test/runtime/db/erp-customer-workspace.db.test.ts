import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const db = process.env.TEST_DB_URL;
const required = process.env.REQUIRE_DB_TESTS === '1';

// The ERP schema is a candidate, not an applied migration. Run it against the
// existing, fully migrated *local* PostgreSQL CI harness in one rolled-back
// transaction. Never accept a remote database URL for this test.
describe('ERP customer workspace — real PostgreSQL grants, constraints, RLS and RPC', () => {
  const dbIt = !db && !required ? it.skip : it;
  dbIt('executes the isolated schema and customer workflow, then rolls everything back', () => {
    if (!db) {
      if (required) throw new Error('ERP DB test requires TEST_DB_URL');
      console.warn('ERP DB test not executed: TEST_DB_URL missing');
      return;
    }
    const url = new URL(db);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        !['postgres:', 'postgresql:'].includes(url.protocol) || url.search || url.hash) {
      throw new Error('ERP migration test permits only a local PostgreSQL test DB');
    }
    const fixtures = resolve(process.cwd(), 'test/runtime/db/fixtures/erp');
    const schema = readFileSync(resolve(fixtures,'schema.sql'), 'utf8');
    const assertions = readFileSync(resolve(fixtures,'acceptance.sql'), 'utf8');
    const args=['-X','-v','ON_ERROR_STOP=1','--dbname',db];
    // After the additive migration is committed, prove the schema was actually
    // installed by the migration harness, not silently by this test fixture.
    const exists = execFileSync('psql',[...args,'-Atc',
      "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('erp_customers','erp_team_members','erp_team_costs','erp_projects','erp_time_entries','erp_invoice_drafts','erp_invoice_draft_lines')"],{encoding:'utf8',timeout:10000}).trim();
    const migrationCommitted=existsSync(resolve(process.cwd(),'supabase/migrations/20261220195000_erp_customer_workspace.sql'));
    if(exists!=='0'&&exists!=='7')throw new Error('Partially installed ERP schema');
    if(migrationCommitted&&exists!=='7')throw new Error('ERP migration present but not applied in DB harness');
    // Exercise the real, data-preserving emergency containment script inside
    // this same rolled-back synthetic transaction, never committing its DDL.
    const rollbackPath=resolve(process.cwd(),'supabase/rollback/20261220195000_erp_customer_workspace.sql');
    let containment='';
    if(migrationCommitted){
      const rollback=readFileSync(rollbackPath,'utf8');
      if(!/^BEGIN;$/m.test(rollback)||!/^COMMIT;$/m.test(rollback) ||
        (rollback.match(/^BEGIN;$/gm)?.length??0)!==1 || (rollback.match(/^COMMIT;$/gm)?.length??0)!==1){
        throw new Error('ERP containment transaction wrapper changed');
      }
      containment=rollback.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'')+'\n'+readFileSync(resolve(fixtures,'containment.sql'),'utf8');
    }
    const result = execFileSync('psql', args, {
      input: 'BEGIN;\n' + (exists==='0'?schema:'') + '\n' + assertions + '\n' + containment + '\nROLLBACK;\n',
      encoding: 'utf8', timeout: 45_000, maxBuffer: 1024 * 1024,
      env: { ...process.env, PGCONNECT_TIMEOUT: '5' },
    });
    expect(result).toContain('ERP_SQL_ACCEPTANCE_OK');
    if(migrationCommitted)expect(result).toContain('ERP_SQL_CONTAINMENT_OK');
    expect(result).toContain('ROLLBACK');
  }, 50_000);
});
