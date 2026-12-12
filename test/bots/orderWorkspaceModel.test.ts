import { describe, expect, it } from 'vitest';
import { canChangeOrderStatus, filterOrders, orderFulfillment, scopedOrderRows, summarizeOrders } from '../../src/features/bots/orderWorkspaceModel';
import type { BotOrder } from '../../src/features/bots/types';

function order(id: string, tenant_id = 'tenant-a', status: BotOrder['status'] = 'new', metadata: Record<string, unknown> = {}): BotOrder {
  return { id, tenant_id, status, metadata, bot_id: 'bot', conversation_id: null, customer_name: 'Müller', contact: null, items: [{ name: 'Pizza Käse', qty: 2 }], total_amount: 20, currency: 'EUR', notes: null, created_at: '2026-12-11T12:00:00Z' };
}

describe('order workspace', () => {
  const rows = [order('one', 'tenant-a', 'new', { fulfillment: 'delivery' }), order('two', 'tenant-a', 'confirmed', { fulfillment: 'pickup' }), order('three', 'tenant-b'), order('four', 'tenant-a', 'fulfilled'), order('five', 'tenant-a', 'cancelled')];
  it('excludes all other tenant rows and rejects empty tenant', () => {
    expect(scopedOrderRows(rows, 'tenant-a').map(row => row.id)).toEqual(['one', 'two', 'four', 'five']);
    expect(scopedOrderRows(rows, '')).toEqual([]);
  });
  it('counts only the loaded tenant slice', () => {
    expect(summarizeOrders(rows, 'tenant-a')).toEqual({ total: 4, new: 1, confirmed: 1, fulfilled: 1, cancelled: 1 });
  });
  it('combines status, fulfillment and normalized text search', () => {
    expect(filterOrders(rows, 'tenant-a', 'new', 'delivery', 'muller KASE').map(row => row.id)).toEqual(['one']);
    expect(filterOrders(rows, 'tenant-a', 'confirmed', 'delivery', '')).toEqual([]);
    expect(filterOrders(rows, 'tenant-a', 'all', 'all', 'three')).toEqual([]);
    expect(filterOrders(rows, 'tenant-a', 'all', 'other', '').map(row => row.id)).toEqual(['four', 'five']);
  });
  it('does not infer delivery from missing or unsupported metadata', () => {
    expect(orderFulfillment(order('x'))).toBe('other');
    expect(orderFulfillment(order('x', 'tenant-a', 'new', { fulfillment: 'courier' }))).toBe('other');
  });
  it('preserves existing transitions and rejects terminal state changes', () => {
    expect(canChangeOrderStatus('new', 'confirmed')).toBe(true);
    expect(canChangeOrderStatus('confirmed', 'fulfilled')).toBe(true);
    expect(canChangeOrderStatus('new', 'fulfilled')).toBe(true);
    expect(canChangeOrderStatus('fulfilled', 'confirmed')).toBe(false);
    expect(canChangeOrderStatus('cancelled', 'new')).toBe(false);
    expect(canChangeOrderStatus('confirmed', 'confirmed')).toBe(false);
  });
});
