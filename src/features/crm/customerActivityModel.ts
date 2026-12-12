/** Source-linked activity, not a contact master or identity resolution. */
export type ActivitySource = 'conversation' | 'order' | 'appointment';
export interface ActivityRow {
  id: string;
  tenant_id: string;
  bot_id: string;
  conversation_id: string | null;
  source: ActivitySource;
  label: string;
  status: string;
  at: string;
}
export interface ActivityGroup {
  key: string;
  label: string;
  events: ActivityRow[];
  lastAt: string;
  linked: boolean;
}

export function groupCustomerActivity(rows: readonly ActivityRow[], tenantId: string): ActivityGroup[] {
  if (!tenantId) return [];
  const scoped = rows.filter(row => row.tenant_id === tenantId && row.id && row.bot_id);
  const conversations = new Map(scoped.filter(row => row.source === 'conversation').map(row => [row.id, row]));
  const groups = new Map<string, ActivityGroup>();
  const seen = new Set<string>();
  for (const row of scoped) {
    const eventKey = row.source + ':' + row.id;
    if (seen.has(eventKey)) continue;
    seen.add(eventKey);
    const parent = row.source === 'conversation' ? row : row.conversation_id ? conversations.get(row.conversation_id) : undefined;
    const linked = Boolean(parent && parent.bot_id === row.bot_id);
    const key = linked && parent ? 'conversation:' + parent.id : eventKey;
    let group = groups.get(key);
    if (!group) {
      group = { key, label: linked && parent ? parent.label : row.label, events: [], lastAt: row.at, linked };
      groups.set(key, group);
    }
    group.events.push(row);
  }
  for (const group of groups.values()) {
    group.events.sort((a, b) => timestamp(b.at) - timestamp(a.at) || a.id.localeCompare(b.id));
    group.lastAt = group.events[0]?.at ?? '';
  }
  return [...groups.values()].sort((a, b) => timestamp(b.lastAt) - timestamp(a.lastAt) || a.key.localeCompare(b.key));
}
function timestamp(value: string): number {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : -Infinity;
}
export function activityHref(source: ActivitySource): string {
  return source === 'order' ? '/app/dashboard?view=orders'
    : source === 'appointment' ? '/app/bots/inbox?tab=appointments' : '/app/bots/inbox?tab=conversations';
}
export function filterActivity(groups: readonly ActivityGroup[], query: string, source: ActivitySource | 'all'): ActivityGroup[] {
  const needle = query.trim().toLocaleLowerCase('de-DE');
  return groups.filter(group => (source === 'all' || group.events.some(event => event.source === source))
    && (!needle || [group.label, ...group.events.flatMap(event => [event.id, event.label])].some(value => value.toLocaleLowerCase('de-DE').includes(needle))));
}
