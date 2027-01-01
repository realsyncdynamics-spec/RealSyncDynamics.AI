/** Include the portable Worker contracts in the existing Vitest CI suite. */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';

it('portable digital employee store contracts', () => {
  execFileSync(process.execPath, ['--test', fileURLToPath(new URL('./digital-employee-store.test.mjs', import.meta.url))], {
    stdio: 'pipe', timeout: 20000,
  });
}, 25000);
