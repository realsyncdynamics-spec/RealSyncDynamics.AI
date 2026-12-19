import { describe, expect, it } from 'vitest';
import { safeInternalPath } from '../../src/lib/safeInternalPath';

describe('same-origin auth return paths', () => {
  it.each([
    '/\\example.invalid',
    '/app\\settings',
    '/\nexample.invalid',
    '/app\u0000',
    '/app\u007f',
    '//example.invalid',
    'https://example.invalid',
  ])('rejects ambiguous or external next values: %j', (path) => {
    expect(safeInternalPath(path)).toBeNull();
  });

  it.each([
    '/app/workflows?tab=history',
    '/market-gaps?industry=glas',
    '/outreach?gap_id=sample',
    '/checkout/starter?source=workspace',
    '/app/dashboard#evidence',
  ])('keeps an internal path and its parameters: %s', (path) => {
    expect(safeInternalPath(path)).toBe(path);
  });

  it('keeps ordinary surrounding spaces compatible', () => {
    expect(safeInternalPath(' /app/dashboard ')).toBe('/app/dashboard');
  });
});
