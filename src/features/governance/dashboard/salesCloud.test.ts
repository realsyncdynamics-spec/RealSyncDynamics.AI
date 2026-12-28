import { describe, expect, it, vi } from 'vitest';
import { readCloud, writeCloud } from './salesCloud';
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../../../lib/supabase', () => ({ getSupabase: () => ({ from }) }));
function setup(data: unknown, error: unknown = null) {
  const db = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error }),
    single: vi.fn().mockResolvedValue({ data, error }),
  };
  from.mockReturnValue(db);
  return db;
}
describe('Eigentümerkartei', () => {
  it('trennt eine leere Kartei von einem Lesefehler', async () => {
    const db = setup(null);
    expect(await readCloud('a')).toBeNull();
    expect(db.eq).toHaveBeenCalledWith('tenant_id', 'a');
    setup(null, new Error('offline'));
    await expect(readCloud('a')).rejects.toThrow();
  });
  it('legt nur neu an und überschreibt bei Konflikt keine Daten', async () => {
    const db = setup({ revision: 'r1' });
    expect(await writeCloud('a', 'cipher', null)).toBe('r1');
    expect(db.insert).toHaveBeenCalledWith({
      tenant_id: 'a',
      ciphertext: 'cipher',
    });
    const conflict = setup(null, new Error('conflict'));
    await expect(writeCloud('a', 'next', 'r1')).rejects.toThrow();
    expect(conflict.eq).toHaveBeenCalledWith('tenant_id', 'a');
    expect(conflict.eq).toHaveBeenCalledWith('revision', 'r1');
    expect(conflict.insert).not.toHaveBeenCalled();
  });
});
