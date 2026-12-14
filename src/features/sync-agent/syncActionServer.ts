// Serverseitige Bindung der SYNC-Freigabe (Folgeschritt zu AP-WS2).
//
// Gegenstück zur Migration 20261207150000_sync_action_approvals:
//   approve_sync_action  → Freigabe anlegen (Mandant/Rolle aus der Sitzung,
//                          Hash über Aktion, Ziel und Inhalt bildet der Server)
//   execute_sync_action  → genau einmal ausführen; jede Abweichung = nichts
//                          gespeichert, Freigabe verbraucht
//   revoke_sync_action   → offene Freigabe widerrufen
//
// Standardmäßig AN (Migration seit 08.12.2026 in Prod, Freigabe Dominik
// 14.12.2026). Nur VITE_SYNC_ACTION_SERVER_BINDING=off (oder false/0) schaltet
// zurück auf direktes Speichern – als Notschalter, falls die RPCs ausfallen.
// Ist die Bindung an, gibt es keinen Rückweg über das direkte Speichern
// (fail-closed).
import type { SyncActionRequest } from './syncAction';

export function serverBindingEnabled(): boolean {
  const raw = (import.meta.env?.VITE_SYNC_ACTION_SERVER_BINDING ?? '').toString().trim().toLowerCase();
  return !(raw === 'off' || raw === 'false' || raw === '0');
}

/** Minimale Schnittstelle des Supabase-Clients, damit Tests ihn ersetzen können. */
export interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Dieselbe Formel wie public.sync_action_payload_hash() in der Migration. */
export function payloadHash(action: string, targetId: string, greeting: string): Promise<string> {
  return sha256Hex(`sync-action/v1\n${action}\n${targetId}\n${greeting}`);
}

export interface ServerApproval {
  approvalId: string;
  payloadHash: string;
  expiresAt: string;
}

/** Deutsche Meldungen für die Fehlercodes aus der Datenbank. */
const MESSAGES: Record<string, string> = {
  sync_agent_paused: 'SYNC ist für diesen Workspace pausiert. Es wurde nichts gespeichert.',
  sync_forbidden: 'Für diese Aktion fehlen dir die Rechte in diesem Workspace.',
  sync_target_not_found: 'Der Bot wurde nicht gefunden.',
  sync_action_not_allowed: 'Diese Aktion ist nicht erlaubt.',
  sync_action_payload_invalid: 'Die Begrüßung ist leer, zu lang oder enthält Steuerzeichen.',
  sync_rate_limited: 'Zu viele Freigaben in kurzer Zeit. Bitte später erneut versuchen.',
  sync_approval_not_found: 'Die Freigabe wurde nicht gefunden. Bitte erneut freigeben.',
  sync_approval_not_open: 'Die Freigabe ist nicht mehr offen. Bitte erneut freigeben.',
  EXPIRED: 'Die Freigabe ist abgelaufen. Es wurde nichts gespeichert.',
  FORBIDDEN: 'Für diese Aktion fehlen dir inzwischen die Rechte. Es wurde nichts gespeichert.',
  PAUSED: 'SYNC wurde inzwischen pausiert. Es wurde nichts gespeichert.',
  PAYLOAD_MISMATCH: 'Der Inhalt passt nicht zur Freigabe. Es wurde nichts gespeichert.',
  TARGET_NOT_FOUND: 'Der Bot existiert nicht mehr. Es wurde nichts gespeichert.',
  TARGET_CHANGED: 'Die Begrüßung wurde inzwischen anderweitig geändert. Es wurde nichts gespeichert.',
};
const FALLBACK = 'Das Speichern wurde nicht bestätigt. Prüfe den Bot und gib die Aktion bei Bedarf neu frei.';

export class SyncServerError extends Error {
  constructor(readonly code: string) {
    super(MESSAGES[code] ?? FALLBACK);
    this.name = 'SyncServerError';
  }
}

function codeFrom(message: string): string {
  const m = /\b(sync_[a-z_]+)\b/.exec(message);
  return m?.[1] ?? 'UNKNOWN';
}

function firstRow(data: unknown): Record<string, unknown> | null {
  const row = Array.isArray(data) ? data[0] : data;
  return row && typeof row === 'object' ? (row as Record<string, unknown>) : null;
}

/**
 * Legt die Freigabe auf dem Server an und prüft, dass der Server genau den
 * Inhalt gebunden hat, den die Karte zeigt (eigener Hash = Server-Hash).
 */
export async function approveOnServer(
  client: RpcClient,
  tenantId: string,
  request: SyncActionRequest,
): Promise<ServerApproval> {
  const { data, error } = await client.rpc('approve_sync_action', {
    p_tenant_id: tenantId,
    p_frame_id: request.frameId,
    p_action: request.action,
    p_target_id: request.target.id,
    p_payload: { greeting: request.payload.greeting },
    p_data_classes: [...request.dataClasses],
  });
  if (error) throw new SyncServerError(codeFrom(error.message));
  const row = firstRow(data);
  const approvalId = typeof row?.approval_id === 'string' ? row.approval_id : null;
  const serverHash = typeof row?.payload_hash === 'string' ? row.payload_hash : null;
  if (!approvalId || !serverHash) throw new SyncServerError('UNKNOWN');
  const expected = await payloadHash(request.action, request.target.id, request.payload.greeting);
  if (expected !== serverHash) {
    // Server hat etwas anderes gebunden als angezeigt: sofort widerrufen.
    await revokeOnServer(client, approvalId);
    throw new SyncServerError('PAYLOAD_MISMATCH');
  }
  return { approvalId, payloadHash: serverHash, expiresAt: typeof row?.expires_at === 'string' ? row.expires_at : '' };
}

/** Führt genau einmal aus. Wirft bei jedem Ergebnis außer EXECUTED. */
export async function executeOnServer(client: RpcClient, approvalId: string, greeting: string): Promise<void> {
  const { data, error } = await client.rpc('execute_sync_action', {
    p_approval_id: approvalId,
    p_payload: { greeting },
  });
  if (error) throw new SyncServerError(codeFrom(error.message));
  const status = firstRow(data)?.status;
  if (status !== 'EXECUTED') throw new SyncServerError(typeof status === 'string' ? status : 'UNKNOWN');
}

/** Widerruft eine offene Freigabe. Fehler werden geschluckt: sie läuft ohnehin nach 10 Minuten ab. */
export async function revokeOnServer(client: RpcClient, approvalId: string): Promise<void> {
  try {
    await client.rpc('revoke_sync_action', { p_approval_id: approvalId });
  } catch {
    /* Ablauf nach 10 Minuten greift trotzdem. */
  }
}
