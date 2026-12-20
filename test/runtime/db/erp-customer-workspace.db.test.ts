import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
    const result = execFileSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '--dbname', db], {
      input: 'BEGIN;\n' + schema + '\n' + assertions + '\nROLLBACK;\n',
      encoding: 'utf8', timeout: 45_000, maxBuffer: 1024 * 1024,
      env: { ...process.env, PGCONNECT_TIMEOUT: '5' },
    });
    expect(result).toContain('ERP_SQL_ACCEPTANCE_OK');
    expect(result).toContain('ROLLBACK');
  }, 50_000);
});
