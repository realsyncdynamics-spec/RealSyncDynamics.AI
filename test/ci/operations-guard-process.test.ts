// @vitest-environment node
import { it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';

// Die Prüfung ersetzt `supabase`/`psql` durch /bin/sh-Skripte auf einem
// isolierten PATH. Unter Windows gibt es weder /bin/sh noch ausführbare
// Shebang-Dateien — der Lauf scheitert dort am Aufbau, nicht an den Guards.
// Maßgeblich ist die CI unter Linux.
it.skipIf(process.platform === 'win32')('Betriebs-Guards melden ohne vollstaendige Messung keine Entwarnung', () => {
  const result = spawnSync(process.execPath, [
    '--test', 'scripts/tests/operations-guard-process.test.mjs',
  ], { encoding: 'utf8', timeout: 30000 });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 30000);
