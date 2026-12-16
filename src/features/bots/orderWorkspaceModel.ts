import type { BotOrder } from './types';

export const ORDER_PAGE_SIZE = 100;
export type OrderStatusFilter = 'all' | BotOrder['status'];
export type OrderFulfillmentFilter = 'all' | 'delivery' | 'pickup' | 'other';

export const ORDER_STATUS_LABELS: Record<BotOrder['status'], string> = {
  new: 'Neu',
  confirmed: 'Intern bestätigt',
  fulfilled: 'Erfüllt',
  cancelled: 'Storniert',
};

/** Preserve the existing inbox actions. No invented kitchen, payment or delivery states. */
export function canChangeOrderStatus(from: BotOrder['status'], to: BotOrder['status']): boolean {
  return (from === 'new' && (to === 'confirmed' || to === 'fulfilled'))
    || (from === 'confirmed' && to === 'fulfilled');
}

export function orderFulfillment(order: BotOrder): Exclude<OrderFulfillmentFilter, 'all'> {
  const value = order.metadata?.fulfillment;
  return value === 'delivery' || value === 'pickup' ? value : 'other';
}

export function scopedOrderRows(rows: readonly BotOrder[], tenantId: string): BotOrder[] {
  return tenantId ? rows.filter(row => row.tenant_id === tenantId) : [];
}

/** Counts describe only the authorized loaded slice, not all orders or paid revenue. */
export function summarizeOrders(rows: readonly BotOrder[], tenantId: string) {
  const scoped = scopedOrderRows(rows, tenantId);
  return {
    total: scoped.length,
    new: scoped.filter(row => row.status === 'new').length,
    confirmed: scoped.filter(row => row.status === 'confirmed').length,
    fulfilled: scoped.filter(row => row.status === 'fulfilled').length,
    cancelled: scoped.filter(row => row.status === 'cancelled').length,
  };
}

function normalized(value: string): string {
  return value.toLocaleLowerCase('de-DE').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
}

export function filterOrders(rows: readonly BotOrder[], tenantId: string, status: OrderStatusFilter, fulfillment: OrderFulfillmentFilter, query: string): BotOrder[] {
  const terms = normalized(query.trim()).split(/\s+/).filter(Boolean);
  return scopedOrderRows(rows, tenantId).filter(order => {
    if (status !== 'all' && order.status !== status) return false;
    if (fulfillment !== 'all' && orderFulfillment(order) !== fulfillment) return false;
    if (!terms.length) return true;
    const items = Array.isArray(order.items) ? order.items : [];
    const text = normalized([order.id, order.customer_name, ...items.map(item => item?.name)].join(' '));
    return terms.every(term => text.includes(term));
  });
}
