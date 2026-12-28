import { getSupabase } from '../../../lib/supabase';

export async function readCloud(scope: string) {
  const { data, error } = await getSupabase()
    .from('agency_owner_vaults')
    .select('revision,ciphertext')
    .eq('tenant_id', scope)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  if (!data.revision || typeof data.ciphertext !== 'string')
    throw Error('Kartei prüfen');
  return {
    revision: String(data.revision),
    ciphertext: data.ciphertext as string,
  };
}

// Insert only for a new empty vault. An outdated revision must never overwrite a newer one.
export async function writeCloud(
  scope: string,
  ciphertext: string,
  previous: string | null,
) {
  const table = getSupabase().from('agency_owner_vaults');
  const query = previous
    ? table
        .update({ ciphertext, revision: crypto.randomUUID() })
        .eq('tenant_id', scope)
        .eq('revision', previous)
    : table.insert({ tenant_id: scope, ciphertext });
  const { data, error } = await query.select('revision').single();
  if (error || !data?.revision) throw Error('Speicherkonflikt');
  return String(data.revision);
}
