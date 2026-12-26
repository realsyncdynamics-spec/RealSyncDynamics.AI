import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  approveOnServer,
  executeOnServer,
  payloadHash,
  revokeOnServer,
  serverBindingEnabled,
  type RpcClient,
} from '../../../src/features/sync-agent/syncActionServer';
import type { SyncActionRequest } from '../../../src/features/sync-agent/syncAction';

const BOT = 'b0000000-0000-0000-0000-000000000001';
const GREETING = 'Hallo und willkommen bei Müller & Söhne! Wie kann ich Ihnen helfen?';
// Erzeugt mit public.sync_action_payload_hash(...) aus der Migration (Postgres 16).
const SQL_HASH = '98e877842ac31e220a716a4844790ad726dcecffa4153f0dd7cf301972b6a224';

const request: SyncActionRequest = {
  tenantId: 'tenant-1',
  frameId: 'frame-1',
  action: 'bot.update_greeting',
  target: { kind: 'bot', id: BOT, label: 'Empfang' },
  payload: { greeting: GREETING },
  previous: 'Alt',
  dataClasses: ['Firmenname'],
};

function client(responses: Record<string, { data: unknown; error: { message: string } | null }>) {
  const rpc = vi.fn(async (fn: string) => responses[fn] ?? { data: null, error: null });
  return { rpc } as unknown as RpcClient & { rpc: typeof rpc };
}

describe('syncActionServer', () => {
  it('bildet denselben Hash wie die Datenbank (UTF-8, Umlaute)', async () => {
    expect(await payloadHash('bot.update_greeting', BOT, GREETING)).toBe(SQL_HASH);
  });

  it('legt die Freigabe an und schickt nur Aktion, Ziel, Inhalt und Datenklassen', async () => {
    const c = client({
      approve_sync_action: { data: [{ approval_id: 'appr-1', payload_hash: SQL_HASH, expires_at: '2026-12-07T03:00:00Z' }], error: null },
    });
    const a = await approveOnServer(c, 'tenant-a', request);
    expect(a.approvalId).toBe('appr-1');
    expect(c.rpc).toHaveBeenCalledWith('approve_sync_action', {
      p_tenant_id: 'tenant-a',
      p_frame_id: 'frame-1',
      p_action: 'bot.update_greeting',
      p_target_id: BOT,
      p_payload: { greeting: GREETING },
      p_data_classes: ['Firmenname'],
    });
  });

  it('widerruft sofort, wenn der Server einen anderen Inhalt gebunden hat', async () => {
    const c = client({
      approve_sync_action: { data: [{ approval_id: 'appr-2', payload_hash: 'f'.repeat(64) }], error: null },
    });
    await expect(approveOnServer(c, 'tenant-a', request)).rejects.toThrow('Der Inhalt passt nicht zur Freigabe');
    expect(c.rpc).toHaveBeenCalledWith('revoke_sync_action', { p_approval_id: 'appr-2' });
  });

  it('übersetzt Ablehnungen der Datenbank in verständliche Meldungen', async () => {
    const paused = client({ approve_sync_action: { data: null, error: { message: 'sync_agent_paused' } } });
    await expect(approveOnServer(paused, 'tenant-a', request)).rejects.toThrow('pausiert');
    const forbidden = client({ approve_sync_action: { data: null, error: { message: 'ERROR: sync_forbidden' } } });
    await expect(approveOnServer(forbidden, 'tenant-a', request)).rejects.toThrow('Rechte');
  });

  it('gilt nur bei EXECUTED als gespeichert', async () => {
    const ok = client({ execute_sync_action: { data: [{ status: 'EXECUTED', result_hash: 'a'.repeat(64) }], error: null } });
    await expect(executeOnServer(ok, 'appr-1', GREETING)).resolves.toBeUndefined();
    const changed = client({ execute_sync_action: { data: [{ status: 'TARGET_CHANGED', result_hash: null }], error: null } });
    await expect(executeOnServer(changed, 'appr-1', GREETING)).rejects.toThrow('anderweitig geändert');
    const mismatch = client({ execute_sync_action: { data: [{ status: 'PAYLOAD_MISMATCH' }], error: null } });
    await expect(executeOnServer(mismatch, 'appr-1', GREETING)).rejects.toThrow('passt nicht zur Freigabe');
    const empty = client({ execute_sync_action: { data: [], error: null } });
    await expect(executeOnServer(empty, 'appr-1', GREETING)).rejects.toThrow('nicht bestätigt');
    const replay = client({ execute_sync_action: { data: null, error: { message: 'sync_approval_not_open' } } });
    await expect(executeOnServer(replay, 'appr-1', GREETING)).rejects.toThrow('nicht mehr offen');
  });

  it('Widerruf wirft nie', async () => {
    const broken = { rpc: vi.fn(async () => { throw new Error('offline'); }) } as unknown as RpcClient;
    await expect(revokeOnServer(broken, 'appr-1')).resolves.toBeUndefined();
  });
});

describe('serverBindingEnabled', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('ist ohne Variable an (Standard seit 14.12.2026)', () => {
    vi.stubEnv('VITE_SYNC_ACTION_SERVER_BINDING', '');
    expect(serverBindingEnabled()).toBe(true);
  });

  it.each(['on', 'true', '1', 'irgendwas'])('bleibt bei %s an', (value) => {
    vi.stubEnv('VITE_SYNC_ACTION_SERVER_BINDING', value);
    expect(serverBindingEnabled()).toBe(true);
  });

  it.each(['off', 'OFF', ' false ', '0'])('ist nur mit Notschalter %s aus', (value) => {
    vi.stubEnv('VITE_SYNC_ACTION_SERVER_BINDING', value);
    expect(serverBindingEnabled()).toBe(false);
  });
});
