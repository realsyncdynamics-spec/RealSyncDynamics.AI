import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { invalidateEntitlementsCache, useEntitlements } from '../../../src/core/billing/useEntitlements';

const state = vi.hoisted(() => ({ tenantId: 'tenant-a' as string | null, rpc: vi.fn(), subscription: vi.fn() }));
vi.mock('../../../src/core/access/TenantProvider', () => ({
  useTenant: () => ({ activeTenantId: state.tenantId }),
}));
vi.mock('../../../src/lib/supabase', () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => ({
    rpc: state.rpc,
    from: () => ({
      select: () => ({
        eq: (_column: string, tenantId: string) => ({
          order: () => ({ limit: () => ({ maybeSingle: () => state.subscription(tenantId) }) }),
        }),
      }),
    }),
  }),
}));

describe('payment warning on dashboard/module remount', () => {
  beforeEach(() => {
    invalidateEntitlementsCache();
    state.tenantId = 'tenant-a';
    state.rpc.mockReset().mockResolvedValue({ data: [], error: null });
    state.subscription.mockReset().mockImplementation(async (id: string) => ({
      data: id === 'tenant-a'
        ? { plan_key: 'growth', status: 'past_due', past_due_since: new Date(Date.now() - 86400000).toISOString() }
        : { plan_key: 'free', status: 'active', past_due_since: null },
      error: null,
    }));
  });
  afterEach(() => invalidateEntitlementsCache());

  it('restores status and grace period on a fresh hook instance without fetching again', async () => {
    const first = renderHook(() => useEntitlements());
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    const payment = first.result.current.paymentState;
    expect(payment.status).toBe('past_due');
    expect(payment.graceDaysRemaining).toBeGreaterThan(0);
    first.unmount();
    const second = renderHook(() => useEntitlements());
    await waitFor(() => expect(second.result.current.loading).toBe(false));
    expect(second.result.current.paymentState).toEqual(payment);
    expect(state.rpc).toHaveBeenCalledTimes(1);
    expect(state.subscription).toHaveBeenCalledTimes(1);
  });

  it('never restores a payment warning from another tenant', async () => {
    const view = renderHook(() => useEntitlements());
    await waitFor(() => expect(view.result.current.paymentState.status).toBe('past_due'));
    state.tenantId = 'tenant-b';
    view.rerender();
    expect(view.result.current.paymentState.status).not.toBe('past_due');
    await waitFor(() => expect(view.result.current.paymentState.status).toBe('active'));
    expect(state.subscription).toHaveBeenCalledWith('tenant-b');
    state.tenantId = null;
    view.rerender();
    expect(view.result.current.paymentState.status).toBeNull();
  });
});
