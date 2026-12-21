/** Read-only KPIs for existing platform sources; no customer contact content is fetched. */
export const OVERVIEW_SOURCES = [
  { key: 'inquiries', table: 'site_inquiries', title: 'Website-Anfragen', description: 'Vorhandene Website-Anfragen', href: '/app/anfragen' },
  { key: 'conversations', table: 'bot_conversations', title: 'Bot-Gespräche', description: 'Gespräche im vorhandenen Bot-Postfach', href: '/app/bots/inbox' },
  { key: 'appointments', table: 'bot_appointments', title: 'Terminanfragen', description: 'Anfragen aus vorhandenen Bots', href: '/app/bots/inbox' },
  { key: 'websites', table: 'website_projects', title: 'Website-Projekte', description: 'Vorhandene SiteOS-Projekte', href: '/app/websites' },
  { key: 'apps', table: 'app_builder_projects', title: 'App-Projekte', description: 'Vorhandene App-Builder-Projekte', href: null },
] as const;
export type Source = typeof OVERVIEW_SOURCES[number];
export type Metric = { key: Source['key']; value: number | null; state: 'available' | 'unavailable' };
export type Overview = { tenantId: string; userId: string; observedAt: string; metrics: Metric[] };
export type CountSource = (table: Source['table'], tenantId: string) => Promise<number | null>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validIdentity(id: unknown): id is string { return typeof id === 'string' && uuid.test(id); }
export async function collectOverview(tenantId: string, userId: string, countSource: CountSource): Promise<Overview> {
  if (!validIdentity(tenantId) || !validIdentity(userId)) throw new Error('Ungültiger Mandanten- oder Benutzerkontext');
  const metrics = await Promise.all(OVERVIEW_SOURCES.map(async source => {
    try {
      const count = await countSource(source.table, tenantId);
      if (count === null || !Number.isSafeInteger(count) || count < 0) throw new Error('Zähler nicht verfügbar');
      return { key: source.key, value: count, state: 'available' } as const;
    } catch { return { key: source.key, value: null, state: 'unavailable' } as const; }
  }));
  return {tenantId,userId,observedAt:new Date().toISOString(),metrics};
}
/** A result is only renderable if it still belongs to the current authenticated scope. */
export function visibleOverview(data: Overview | null, tenantId: string | null, userId: string | null): Overview | null {
  return data && data.tenantId === tenantId && data.userId === userId ? data : null;
}

export interface OverviewReader {
  getUserId: () => Promise<string | null>;
  isMember: (tenantId: string, userId: string) => Promise<boolean>;
  count: CountSource;
}

/** Read guard for this feature only. Database RLS remains authoritative for every count. */
export async function collectAuthorizedOverview(tenantId: string, reader: OverviewReader): Promise<Overview> {
  if (!validIdentity(tenantId)) throw new Error('Mandant fehlt');
  const userId = await reader.getUserId();
  if (!validIdentity(userId)) throw new Error('Anmeldung erforderlich');
  if (await reader.isMember(tenantId, userId) !== true) throw new Error('Mandantenzugriff nicht bestätigt');
  const result = await collectOverview(tenantId, userId, reader.count);
  if (await reader.getUserId() !== userId) throw new Error('Sitzung hat sich geändert');
  if (await reader.isMember(tenantId, userId) !== true) throw new Error('Mandantenzugriff nicht mehr bestätigt');
  return result;
}

/** App Builder persists one row per version. Count distinct non-archived project slugs.
 * Do not present an incomplete page or an oversized result as an exact KPI. */
export async function countDistinctAppProjects(
  fetchPage: (offset: number, limit: number) => Promise<{rows: readonly {slug: string}[]; count: number | null}>,
): Promise<number> {
  const pageSize=200, maxRows=10000, slugs=new Set<string>();
  let total:number|null=null;
  for(let offset=0; ; offset+=pageSize){
    const {rows,count}=await fetchPage(offset,pageSize);
    if(count===null||!Number.isSafeInteger(count)||count<0||count>maxRows||
       (total!==null&&total!==count)||rows.length!==Math.min(pageSize,count-offset)){
      throw new Error('App-Projektzahl nicht vollständig bestätigt');
    }
    total=count;
    for(const row of rows){if(typeof row.slug!=='string'||!row.slug)throw new Error('Ungültiger Projektbezeichner');slugs.add(row.slug);}
    if(offset+rows.length>=total)return slugs.size;
  }
}
