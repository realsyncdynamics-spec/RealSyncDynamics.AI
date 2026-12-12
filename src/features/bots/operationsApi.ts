import { getSupabase } from '../../lib/supabase';
import { listBots } from './api';
import { OPERATIONS_LIMIT, type OperationsSnapshot, type OperationsSource } from './operationsModel';
import type { BotAppointment, BotConversation, BotOrder } from './types';

/** Existing tables and RLS only; no runtime health or calendar availability is inferred. */
export async function loadBotOperations(tenantId: string): Promise<OperationsSnapshot> {
  const sb = getSupabase();
  const now = new Date().toISOString();
  const results = await Promise.allSettled([
    listBots(tenantId),
    sb.from('bot_conversations').select('*').eq('tenant_id', tenantId)
      .eq('status', 'open').order('last_message_at', { ascending: false, nullsFirst: false }).limit(OPERATIONS_LIMIT + 1)
      .then(({ data, error }) => { if (error) throw error; return (data ?? []) as BotConversation[]; }),
    sb.from('bot_appointments').select('*').eq('tenant_id', tenantId)
      .or(`requested_at.gte.${now},and(requested_at.is.null,status.eq.requested)`)
      .order('requested_at', { ascending: true, nullsFirst: false }).limit(OPERATIONS_LIMIT + 1)
      .then(({ data, error }) => { if (error) throw error; return (data ?? []) as BotAppointment[]; }),
    sb.from('bot_orders').select('*').eq('tenant_id', tenantId).in('status', ['new', 'confirmed'])
      .order('created_at', { ascending: false }).limit(OPERATIONS_LIMIT + 1)
      .then(({ data, error }) => { if (error) throw error; return (data ?? []) as BotOrder[]; }),
  ]);
  const sources: OperationsSource[] = ['bots', 'conversations', 'appointments', 'orders'];
  const errors = sources.filter((_, index) => results[index]!.status === 'rejected');
  const truncated = sources.filter((_, index) => {
    const result = results[index]!;
    return result.status === 'fulfilled' && result.value.length >= (index === 0 ? 1000 : OPERATIONS_LIMIT + 1);
  });
  const [bots, conversations, appointments, orders] = results;
  return {
    tenantId, loadedAt: new Date().toISOString(), errors, truncated,
    bots: bots.status === 'fulfilled' ? bots.value : null,
    conversations: conversations.status === 'fulfilled' ? conversations.value.slice(0, OPERATIONS_LIMIT) : null,
    appointments: appointments.status === 'fulfilled' ? appointments.value.slice(0, OPERATIONS_LIMIT) : null,
    orders: orders.status === 'fulfilled' ? orders.value.slice(0, OPERATIONS_LIMIT) : null,
  };
}
