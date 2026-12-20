import { getSupabase } from '../../lib/supabase';
import { collectAuthorizedOverview, type Overview } from './overviewModel';

/** Existing Supabase browser session and live RLS. No service-role key and no write access. */
export async function loadErpOverview(tenantId: string): Promise<Overview> {
  const sb = getSupabase();
  return collectAuthorizedOverview(tenantId, {
    async getUserId() {
      const { data, error } = await sb.auth.getUser();
      if (error) return null;
      return data.user?.id ?? null;
    },
    async isMember(scopedTenantId, userId) {
      const { data, error } = await sb.from('memberships').select('tenant_id')
        .eq('tenant_id', scopedTenantId).eq('user_id', userId).maybeSingle();
      return !error && data?.tenant_id === scopedTenantId;
    },
    async count(table, scopedTenantId) {
      // Only HEAD + exact count of existing source IDs; never retrieve contact data or messages.
      const { count, error } = await sb.from(table).select('id', { count: 'exact', head: true })
        .eq('tenant_id', scopedTenantId);
      if (error) throw new Error('Quelle nicht verfügbar');
      return count;
    },
  });
}
