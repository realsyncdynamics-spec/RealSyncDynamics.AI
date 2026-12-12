import { getSupabase } from '../../lib/supabase';
import type { ActivityRow, ActivitySource } from './customerActivityModel';

const LIMIT = 100;
type Conversation = { id: string; tenant_id: string; bot_id: string; contact_label: string | null; status: string; last_message_at: string | null; created_at: string };
type Order = { id: string; tenant_id: string; bot_id: string; conversation_id: string | null; customer_name: string; status: string; created_at: string };
type Appointment = Order;

export interface ActivitySnapshot {
  tenantId: string;
  rows: ActivityRow[];
  errors: ActivitySource[];
  truncated: ActivitySource[];
}

/** Existing RLS-protected tables. No messages, contact numbers, addresses, notes or payment data. */
export async function loadCustomerActivity(tenantId: string): Promise<ActivitySnapshot> {
  if (!tenantId) throw new Error('Arbeitsbereich fehlt.');
  const sb = getSupabase();
  const results = await Promise.allSettled([
    sb.from('bot_conversations').select('id, tenant_id, bot_id, contact_label, status, last_message_at, created_at').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(LIMIT + 1),
    sb.from('bot_orders').select('id, tenant_id, bot_id, conversation_id, customer_name, status, created_at').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(LIMIT + 1),
    sb.from('bot_appointments').select('id, tenant_id, bot_id, conversation_id, customer_name, status, created_at').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(LIMIT + 1),
  ]);
  const errors: ActivitySource[] = [];
  const truncated: ActivitySource[] = [];
  const rows: ActivityRow[] = [];
  const [conversations, orders, appointments] = results;
  if (conversations.status === 'rejected' || conversations.value.error) errors.push('conversation');
  else {
    const data = (conversations.value.data ?? []) as Conversation[];
    if (data.length > LIMIT) truncated.push('conversation');
    for (const row of data.slice(0, LIMIT)) if (row.tenant_id === tenantId) rows.push({ id: row.id, tenant_id: row.tenant_id, bot_id: row.bot_id, conversation_id: null, source: 'conversation', label: row.contact_label || 'Kontakt nicht bezeichnet', status: row.status, at: row.last_message_at ?? row.created_at });
  }
  for (const [source, result] of [['order', orders], ['appointment', appointments]] as const) {
    if (result.status === 'rejected' || result.value.error) { errors.push(source); continue; }
    const data = (result.value.data ?? []) as (Order | Appointment)[];
    if (data.length > LIMIT) truncated.push(source);
    for (const row of data.slice(0, LIMIT)) if (row.tenant_id === tenantId) rows.push({ id: row.id, tenant_id: row.tenant_id, bot_id: row.bot_id, conversation_id: row.conversation_id, source, label: row.customer_name || 'Kontakt nicht bezeichnet', status: row.status, at: row.created_at });
  }
  return { tenantId, rows, errors, truncated };
}
