import { describe, expect, it } from 'vitest';
import { activityHref, filterActivity, groupCustomerActivity, type ActivityRow, type ActivitySource } from '../../../src/features/crm/customerActivityModel';

function row(id: string, source: ActivitySource, extra: Partial<ActivityRow> = {}): ActivityRow {
  return { id, source, tenant_id: 'a', bot_id: 'bot-a', conversation_id: null, label: 'Muster', status: 'open', at: '2026-12-11T12:00:00Z', ...extra };
}
const conversation = row('c', 'conversation');
const order = row('o', 'order', { conversation_id: 'c', at: '2026-12-11T13:00:00Z' });
const appointment = row('a', 'appointment', { conversation_id: 'c', at: '2026-12-11T14:00:00Z' });

describe('customer activity', () => {
  it('joins explicit same-bot conversation references and sorts newest first', () => {
    const groups = groupCustomerActivity([order, appointment, conversation], 'a');
    expect(groups).toHaveLength(1);
    expect(groups[0]?.events.map(event => event.id)).toEqual(['a', 'o', 'c']);
    expect(groups[0]?.lastAt).toBe(appointment.at);
  });
  it('excludes other tenants and rejects empty scope', () => {
    expect(groupCustomerActivity([conversation, row('x', 'order', { tenant_id: 'b' })], 'a')).toHaveLength(1);
    expect(groupCustomerActivity([conversation], '')).toEqual([]);
  });
  it('keeps mismatching bot, missing parent and same-name records separate', () => {
    const groups = groupCustomerActivity([conversation, row('x', 'order', { conversation_id: 'c', bot_id: 'bot-b' }), row('y', 'appointment', { conversation_id: 'missing' }), row('z', 'order')], 'a');
    expect(groups).toHaveLength(4);
    expect(groups.filter(group => group.linked)).toHaveLength(1);
  });
  it('never groups with a parent from another tenant', () => {
    const groups = groupCustomerActivity([{ ...conversation, tenant_id: 'b' }, order], 'a');
    expect(groups[0]?.key).toBe('order:o');
    expect(groups[0]?.linked).toBe(false);
  });
  it('deduplicates within source without conflating different sources', () => {
    const groups = groupCustomerActivity([conversation, order, order, row('o', 'appointment', { conversation_id: 'c' })], 'a');
    expect(groups[0]?.events).toHaveLength(3);
  });
  it('filters groups without removing their linked history', () => {
    const groups = groupCustomerActivity([conversation, order, appointment], 'a');
    expect(filterActivity(groups, 'MUSTER', 'order')).toHaveLength(1);
    expect(filterActivity(groups, 'no match', 'all')).toEqual([]);
    expect(filterActivity(groups, 'o', 'order')[0]?.events).toHaveLength(3);
  });
  it('places invalid dates last and uses existing workflow routes', () => {
    expect(groupCustomerActivity([conversation, row('x', 'order', { at: 'invalid' })], 'a').at(-1)?.key).toBe('order:x');
    expect(activityHref('order')).toBe('/app/dashboard?view=orders');
    expect(activityHref('conversation')).toBe('/app/bots/inbox?tab=conversations');
    expect(activityHref('appointment')).toBe('/app/bots/inbox?tab=appointments');
  });
});
