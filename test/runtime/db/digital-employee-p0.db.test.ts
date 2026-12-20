/** Runs the real migration/RLS/rollback SQL in its own empty local database.
 * Does not modify the existing shared test schema or any remote database. */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { expect, it } from 'vitest';

const url = process.env.TEST_DB_URL;
if (!url && process.env.REQUIRE_DB_TESTS === '1') {
  it('requires TEST_DB_URL for P0 database verification', () => { throw new Error('TEST_DB_URL missing'); });
} else if (!url) {
  it.skip('P0 database verification requires TEST_DB_URL');
} else {
  it('P0 schema, roles, consent, dedup and empty rollback on real Postgres', async () => {
    const connection = new URL(url);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname)) {
      throw new Error('P0 fixture requires a local disposable PostgreSQL server');
    }
    const database = `realsync_p0_test_${randomUUID().replaceAll('-', '')}`;
    const admin = new Client({ connectionString: url });
    await admin.connect();
    let created = false;
    try {
      await admin.query(`CREATE DATABASE "${database}"`);
      created = true;
      const result = spawnSync('psql', ['-X', '--no-password', '-v', 'ON_ERROR_STOP=1', '-f',
        fileURLToPath(new URL('../../db/digital-employee-p0.integration.sql', import.meta.url))], {
        encoding: 'utf8', timeout: 30000,
        env: { ...process.env, PGHOST: connection.hostname.replaceAll(/[\[\]]/g, ''),
          PGPORT: connection.port || '5432', PGUSER: decodeURIComponent(connection.username),
          PGPASSWORD: decodeURIComponent(connection.password), PGDATABASE: database },
      });
      if (result.error) throw new Error(`P0 psql unavailable: ${result.error.name}`);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('P0 minimal-fixture checks and empty rollback passed');
    } finally {
      try {
        if (created) await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`);
      } finally { await admin.end(); }
    }
  }, 45000);
}
