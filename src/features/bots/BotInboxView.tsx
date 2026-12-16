import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Inbox, CalendarClock, ShoppingCart, MessageSquare } from 'lucide-react';
import { AuthGate } from '../kodee/connections/AuthGate';
import { useTenant } from '../../core/access/TenantProvider';
import { Button } from '../../enterprise-os/components/Button';
import {
  listConversations, listMessages, listAppointments, listOrders,
  setAppointmentStatus, setOrderStatus,
} from './api';
import type { BotConversation, BotMessage, BotAppointment, BotOrder } from './types';
import { ORDER_PAGE_SIZE, ORDER_STATUS_LABELS, filterOrders, scopedOrderRows, summarizeOrders, type OrderStatusFilter, type OrderFulfillmentFilter } from './orderWorkspaceModel';
import '../../styles/workspace-layout.css';

type Tab = 'conversations' | 'appointments' | 'orders';

/** /app/bots/inbox — Posteingang: Konversationen, Termine, Bestellungen. */
export function BotInboxView() {
  return <AuthGate>{() => <BotInboxInner />}</AuthGate>;
}

function fmt(ts: string | null): string {
  if (!ts) return '—';
  try { return new Date(ts).toLocaleString('de-DE'); } catch { return ts; }
}

function metadataText(metadata: Record<string, unknown> | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function metadataNumber(metadata: Record<string, unknown> | undefined, key: string): number | null {
  const value = metadata?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function money(value: number, currency: string): string {
  return value.toLocaleString('de-DE', { style: 'currency', currency: currency || 'EUR' });
}

function BotInboxInner() {
  const { activeTenantId } = useTenant();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab');
  const tab: Tab = rawTab === 'appointments' || rawTab === 'orders' ? rawTab : 'conversations';
  const setTab = (next: Tab) => setParams((previous) => { const updated = new URLSearchParams(previous); updated.set('tab', next); return updated; });

  return (
    <div className="min-h-screen bg-obsidian-950 text-titanium-100">
      <header className="flex h-14 items-center justify-between border-b border-titanium-900 bg-obsidian-900 px-4">
        <div className="flex items-center gap-3">
          <Link to="/app/bots" className="p-1.5 text-titanium-400 hover:bg-obsidian-800 hover:text-titanium-200">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center bg-gradient-to-br from-security-500 to-blue-700">
              <Inbox className="h-4 w-4 text-white" />
            </div>
            <h1 className="font-display text-sm font-semibold tracking-tight text-titanium-50">Bot-Posteingang</h1>
          </div>
        </div>
      </header>

      <div className="border-b border-titanium-900 bg-obsidian-900 px-4">
        <nav className="flex gap-1">
          <TabButton active={tab === 'conversations'} onClick={() => setTab('conversations')} icon={<MessageSquare className="h-3.5 w-3.5" />} label="Konversationen" />
          <TabButton active={tab === 'appointments'} onClick={() => setTab('appointments')} icon={<CalendarClock className="h-3.5 w-3.5" />} label="Termine" />
          <TabButton active={tab === 'orders'} onClick={() => setTab('orders')} icon={<ShoppingCart className="h-3.5 w-3.5" />} label="Bestellungen" />
        </nav>
      </div>

      <div className="sync-workspace mx-auto max-w-5xl px-4 py-6 sm:px-6">
        {!activeTenantId ? (
          <p className="font-mono text-xs text-titanium-500">Kein Tenant ausgewählt.</p>
        ) : tab === 'conversations' ? (
          <ConversationsPane key={activeTenantId} tenantId={activeTenantId} />
        ) : tab === 'appointments' ? (
          <AppointmentsPane key={activeTenantId} tenantId={activeTenantId} />
        ) : (
          <OrdersPane key={activeTenantId} tenantId={activeTenantId} />
        )}
      </div>
    </div>
  );
}

function TabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${
        active ? 'border-security-500 text-titanium-50' : 'border-transparent text-titanium-500 hover:text-titanium-300'
      }`}
    >
      {icon} {label}
    </button>
  );
}

function useAsync<T>(loader: () => Promise<T>, deps: unknown[]): { data: T | null; loading: boolean; error: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(() => {
    setLoading(true); setError(null);
    loader().then(setData).catch((e) => setError((e as Error).message)).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { data, loading, error, reload: run };
}

function ConversationsPane({ tenantId }: { tenantId: string }) {
  const { data: convos, loading, error } = useAsync<BotConversation[]>(() => listConversations(tenantId), [tenantId]);
  const [selected, setSelected] = useState<string | null>(null);

  if (loading) return <p className="font-mono text-xs text-titanium-500">Lade…</p>;
  if (error) return <ErrorBox msg={error} />;
  if (!convos || convos.length === 0) return <EmptyBox msg="Noch keine Konversationen." />;

  return (
    <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
      <div className="space-y-1">
        {convos.map((c) => (
          <button
            key={c.id}
            onClick={() => setSelected(c.id)}
            className={`w-full border px-3 py-2 text-left transition-colors ${
              selected === c.id ? 'border-security-500 bg-obsidian-800' : 'border-titanium-800 hover:border-titanium-600'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="truncate text-xs text-titanium-200">{c.contact_label || c.external_ref || 'Anonym'}</span>
              <span className="font-mono text-[9px] uppercase tracking-wider text-titanium-600">{c.channel}</span>
            </div>
            <span className="font-mono text-[10px] text-titanium-600">{fmt(c.last_message_at)}</span>
          </button>
        ))}
      </div>
      <div>{selected ? <MessageThread tenantId={tenantId} conversationId={selected} /> : <EmptyBox msg="Konversation auswählen." />}</div>
    </div>
  );
}

function MessageThread({ tenantId, conversationId }: { tenantId: string; conversationId: string }) {
  const { data: messages, loading, error } = useAsync<BotMessage[]>(() => listMessages(tenantId, conversationId), [tenantId, conversationId]);
  if (loading) return <p className="font-mono text-xs text-titanium-500">Lade Nachrichten…</p>;
  if (error) return <ErrorBox msg={error} />;
  if (!messages || messages.length === 0) return <EmptyBox msg="Keine Nachrichten." />;
  return (
    <div className="space-y-2">
      {messages.map((m) => (
        <div key={m.id} className={`max-w-[85%] border px-3 py-2 ${m.role === 'assistant' ? 'ml-auto border-security-500/40 bg-security-500/5' : 'border-titanium-800 bg-obsidian-900'}`}>
          <p className="mb-1 font-mono text-[9px] uppercase tracking-wider text-titanium-600">
            {m.role === 'assistant' ? 'Bot' : m.role === 'user' ? 'Nutzer' : 'System'} · {fmt(m.created_at)}
          </p>
          <p className="whitespace-pre-wrap text-sm text-titanium-100">{m.content}</p>
        </div>
      ))}
    </div>
  );
}

function AppointmentsPane({ tenantId }: { tenantId: string }) {
  const { data, loading, error, reload } = useAsync<BotAppointment[]>(() => listAppointments(tenantId), [tenantId]);
  async function setStatus(id: string, status: BotAppointment['status']) {
    await setAppointmentStatus(tenantId, id, status); reload();
  }
  if (loading) return <p className="font-mono text-xs text-titanium-500">Lade…</p>;
  if (error) return <ErrorBox msg={error} />;
  if (!data || data.length === 0) return <EmptyBox msg="Keine Terminanfragen." />;
  return (
    <div className="space-y-2">
      {data.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 border border-titanium-800 px-4 py-3">
          <div>
            <p className="text-sm text-titanium-100">{a.customer_name}{a.service ? ` · ${a.service}` : ''}</p>
            <p className="font-mono text-[10px] text-titanium-500">
              Wunsch: {fmt(a.requested_at)}{a.contact ? ` · ${a.contact}` : ''}
            </p>
            {a.notes && <p className="mt-1 text-xs text-titanium-400">{a.notes}</p>}
          </div>
          <div className="flex items-center gap-2">
            <StatusChip status={a.status} />
            {a.status === 'requested' && (
              <>
                <Button size="sm" variant="secondary" onClick={() => setStatus(a.id, 'confirmed')}>Bestätigen</Button>
                <Button size="sm" variant="ghost" onClick={() => setStatus(a.id, 'cancelled')}>Ablehnen</Button>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Shared with the dashboard. Callers must mount with key=tenantId and enforce access. */
export function OrdersPane({ tenantId }: { tenantId: string }) {
  const [snapshot, setSnapshot] = useState<{ tenantId: string; rows: BotOrder[]; truncated: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('all');
  const [fulfillmentFilter, setFulfillmentFilter] = useState<OrderFulfillmentFilter>('all');
  const [query, setQuery] = useState('');
  const [actionMessage, setActionMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const writeLock = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    listOrders(tenantId, ORDER_PAGE_SIZE + 1).then(rows => {
      if (!cancelled) setSnapshot({ tenantId, rows: scopedOrderRows(rows, tenantId).slice(0, ORDER_PAGE_SIZE), truncated: rows.length > ORDER_PAGE_SIZE });
    }).catch(() => {
      if (!cancelled) { setSnapshot(null); setError(true); }
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tenantId, revision]);

  const current = snapshot?.tenantId === tenantId ? snapshot : null;
  const rows = current?.rows ?? [];
  const counts = summarizeOrders(rows, tenantId);
  const filtered = filterOrders(rows, tenantId, statusFilter, fulfillmentFilter, query);

  async function setStatus(order: BotOrder, status: BotOrder['status']) {
    if (writeLock.current || loading || error || order.tenant_id !== tenantId) return;
    writeLock.current = true;
    setBusy(true);
    setActionMessage(null);
    try {
      await setOrderStatus(tenantId, order.id, status, order.status);
      setActionMessage({ text: 'Statusänderung gespeichert und bestätigt.', failed: false });
    } catch {
      setActionMessage({ text: 'Statusänderung nicht bestätigt. Bitte aktualisierte Bestellung prüfen.', failed: true });
    } finally {
      setLoading(true);
      setRevision(value => value + 1);
      writeLock.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="shared-order-workspace">
      <div className="sync-panel" aria-label="Bestellübersicht">
        <h2>Bestellübersicht</h2>
        <p>Letzte {ORDER_PAGE_SIZE} gespeicherte Bot-Bestellungen, nicht der gesamte Umsatz oder Lieferbestand.</p>
        <div className="sync-actions">
          <button type="button" className="sync-button" disabled={loading || busy} onClick={() => { setLoading(true); setRevision(value => value + 1); }}>Aktualisieren</button>
        </div>
        {current && !loading && !error && <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Status im geladenen Ausschnitt">
          {(['new', 'confirmed', 'fulfilled', 'cancelled'] as const).map(status => <button key={status} type="button" className="sync-button" aria-pressed={statusFilter === status} onClick={() => setStatusFilter(value => value === status ? 'all' : status)}>{ORDER_STATUS_LABELS[status]} · {counts[status]}</button>)}
        </div>}
        <div className="grid gap-2 sm:grid-cols-3">
          <label>Bestellungen suchen<input type="search" className="sync-input" value={query} onChange={event => setQuery(event.target.value)} placeholder="Bestell-ID, Name, Gericht" /></label>
          <label>Status<select className="sync-input" value={statusFilter} onChange={event => {
            const value = event.target.value;
            if (value === 'all' || value === 'new' || value === 'confirmed' || value === 'fulfilled' || value === 'cancelled') setStatusFilter(value);
          }}><option value="all">Alle</option>{Object.entries(ORDER_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Auftragsart<select className="sync-input" value={fulfillmentFilter} onChange={event => {
            const value = event.target.value;
            if (value === 'all' || value === 'delivery' || value === 'pickup' || value === 'other') setFulfillmentFilter(value);
          }}><option value="all">Alle</option><option value="delivery">Lieferung</option><option value="pickup">Abholung</option><option value="other">Andere / ungeklärt</option></select></label>
        </div>
        {current?.truncated && <p>Weitere Bestellungen vorhanden; dieser Ausschnitt ist nicht vollständig.</p>}
      </div>
      {actionMessage && <p role={actionMessage.failed ? 'alert' : 'status'}>{actionMessage.text}</p>}
      {loading && <p role="status">Bestellungen werden geladen …</p>}
      {error && <p role="alert">Bestellungen konnten nicht geladen werden. Bitte aktualisieren.</p>}
      {!loading && !error && current && <p role="status">{filtered.length} von {rows.length} geladenen Bestellungen</p>}
      {!loading && !error && current && filtered.length === 0 && <EmptyBox msg="Keine passenden Bestellungen." />}
      {!loading && !error && filtered.map((o) => {
        const isRestaurant = o.metadata?.vertical === 'restaurant';
        const fulfillment = metadataText(o.metadata, 'fulfillment');
        const deliveryAddress = metadataText(o.metadata, 'delivery_address');
        const pricingAuthority = metadataText(o.metadata, 'pricing_authority');
        const subtotal = metadataNumber(o.metadata, 'subtotal');
        const deliveryFee = metadataNumber(o.metadata, 'delivery_fee');
        const customerConfirmed = o.metadata?.customer_confirmed === true;
        const eta = metadataNumber(o.metadata, 'estimated_delivery_minutes');

        return (
          <div key={o.id} className="border border-titanium-800 px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm text-titanium-100">{o.customer_name}</p>
                  {isRestaurant && (
                    <span className="border border-security-500/30 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-security-400">
                      Restaurant
                    </span>
                  )}
                  {fulfillment && (
                    <span className="border border-titanium-700 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-titanium-400">
                      {fulfillment === 'delivery' ? 'Lieferung' : fulfillment === 'pickup' ? 'Abholung' : fulfillment}
                    </span>
                  )}
                </div>
                <p className="font-mono text-[10px] text-titanium-500">
                  {fmt(o.created_at)}{o.contact ? ` · ${o.contact}` : ''}
                </p>
                <p className="break-all text-[10px] text-titanium-500">Bestell-ID: {o.id}</p>
                {deliveryAddress && (
                  <p className="mt-1 text-xs text-titanium-400">Lieferadresse: {deliveryAddress}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-titanium-200">
                  {money(o.total_amount, o.currency)}
                </span>
                <StatusChip status={o.status} />
                {o.status === 'new' && (
                  <Button size="sm" variant="secondary" disabled={busy || loading} onClick={() => void setStatus(o, 'confirmed')}>
                    {isRestaurant ? 'Intern bestätigen' : 'Bestätigen'}
                  </Button>
                )}
                {(o.status === 'new' || o.status === 'confirmed') && (
                  <Button size="sm" variant="ghost" disabled={busy || loading} onClick={() => void setStatus(o, 'fulfilled')}>Erfüllt</Button>
                )}
              </div>
            </div>

            {Array.isArray(o.items) && o.items.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-titanium-900 pt-3 font-mono text-[11px] text-titanium-400">
                {o.items.map((it, i) => {
                  const unitPrice = typeof it.unit_price === 'number'
                    ? it.unit_price
                    : typeof it.price === 'number'
                      ? it.price
                      : null;
                  const lineTotal = typeof it.line_total === 'number'
                    ? it.line_total
                    : unitPrice !== null
                      ? unitPrice * (it.qty ?? 1)
                      : null;
                  return (
                    <li key={it.item_id ?? i} className="flex flex-wrap justify-between gap-2">
                      <span>{(it.qty ?? 1)}× {it.name}</span>
                      {lineTotal !== null && (
                        <span className="text-titanium-300">
                          {money(lineTotal, o.currency)}
                          {unitPrice !== null && (it.qty ?? 1) > 1 ? ` · ${money(unitPrice, o.currency)} / Stück` : ''}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {isRestaurant && (
              <div className="mt-3 grid gap-2 border-t border-titanium-900 pt-3 text-[11px] sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-wider text-titanium-600">Kundenbestätigung</p>
                  <p className={customerConfirmed ? 'text-emerald-400' : 'text-amber-400'}>
                    {customerConfirmed ? 'bestätigt' : 'nicht nachgewiesen'}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-wider text-titanium-600">Preisquelle</p>
                  <p className={pricingAuthority ? 'text-emerald-400' : 'text-amber-400'}>
                    {pricingAuthority === 'bots.config.restaurant.menu' ? 'serverseitiges Bot-Menü' : pricingAuthority ?? 'nicht ausgewiesen'}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-wider text-titanium-600">Warenwert / Lieferung</p>
                  <p className="text-titanium-300">
                    {subtotal !== null ? money(subtotal, o.currency) : '—'}
                    {deliveryFee !== null ? ` + ${money(deliveryFee, o.currency)}` : ''}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-wider text-titanium-600">Lieferzeit-Richtwert</p>
                  <p className="text-titanium-300">{eta !== null ? `ca. ${Math.round(eta)} Min.` : '—'}</p>
                </div>
              </div>
            )}

            {o.notes && <p className="mt-2 text-xs text-titanium-500">{o.notes}</p>}
          </div>
        );
      })}
    </div>
  );
}

function StatusChip({ status }: { status: string }) {
  const ok = status === 'confirmed' || status === 'fulfilled';
  const bad = status === 'cancelled';
  const cls = ok ? 'text-emerald-400 border-emerald-500/40' : bad ? 'text-titanium-600 border-titanium-800' : 'text-amber-400 border-amber-500/40';
  return <span className={`border px-2 py-1 font-mono text-[9px] uppercase tracking-wider ${cls}`}>{status}</span>;
}

function ErrorBox({ msg }: { msg: string }) {
  return <div className="border border-risk-critical/40 bg-risk-critical/5 px-4 py-3 text-xs text-risk-critical">{msg}</div>;
}
function EmptyBox({ msg }: { msg: string }) {
  return <p className="font-mono text-xs text-titanium-500">{msg}</p>;
}
