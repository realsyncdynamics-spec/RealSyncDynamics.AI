import { describe, it } from 'vitest';
import { topupCases } from './voice-topup-contract';
describe('Voice 250-minute sandbox-only top-up', () => {
  for (const [name, run] of Object.entries(topupCases)) it(name, run);
});
