// SyncActionsSection mit eingeschalteter Serverbindung
// (VITE_SYNC_ACTION_SERVER_BINDING=on): Speichern nur über die RPCs, nie über
// den direkten Weg.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const botsApi = vi.hoisted(() => ({ listBots: vi.fn(), updateBot: vi.fn() }));
vi.mock('../../../src/features/bots/api', () => botsApi);
vi.mock('../../../src/core/access/TenantProvider', () => ({
  useOptionalTenant: () => ({ activeTenantId: 'tenant-a' }),
}));
vi.mock('../../../src/core/workspace/useWorkspaceTasks', () => ({
  useWorkspaceTasks: () => ({
    available: true,
    loading: false,
    reload: () => {},
    tasks: [
      { id: 'task-pages', tenant_id: 'tenant-a', product: 'pages', title: 'Landingpage Praxis', status: 'open', context: { company_name: 'Praxis Sonne' }, last_opened_at: '' },
    ],
  }),
}));
const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../../src/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));

import { SyncActionsSection } from '../../../src/features/sync-agent/SyncActionsSection';
import { payloadHash } from '../../../src/features/sync-agent/syncActionServer';

const BOT_A = { id: 'bot-a', name: 'Empfang', greeting: 'Alt', tenant_id: 'tenant-a' };
const PROPOSAL = 'Hallo und willkommen bei Praxis Sonne! Wie kann ich Ihnen helfen?';

async function propose() {
  render(<SyncActionsSection />);
  await screen.findByRole('option', { name: 'Empfang' });
  fireEvent.click(screen.getByRole('checkbox', { name: /^Firmenname/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Vorschlag erstellen' }));
}

function respond(execute: { status: string } | { error: string }) {
  rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'approve_sync_action') {
      const greeting = (args.p_payload as { greeting: string }).greeting;
      return {
        data: [{ approval_id: 'appr-1', payload_hash: await payloadHash('bot.update_greeting', 'bot-a', greeting), expires_at: '' }],
        error: null,
      };
    }
    if (fn === 'execute_sync_action') {
      return 'error' in execute
        ? { data: null, error: { message: execute.error } }
        : { data: [{ status: execute.status, result_hash: null }], error: null };
    }
    return { data: true, error: null };
  });
}

describe('SyncActionsSection — Serverbindung an', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_SYNC_ACTION_SERVER_BINDING', 'on');
    botsApi.listBots.mockReset().mockResolvedValue([BOT_A]);
    botsApi.updateBot.mockReset();
    rpc.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('legt die Freigabe auf dem Server an und speichert nur über execute_sync_action', async () => {
    respond({ status: 'EXECUTED' });
    await propose();
    fireEvent.click(screen.getByRole('button', { name: 'Freigeben' }));
    await screen.findByRole('button', { name: 'Jetzt speichern' });
    expect(rpc).toHaveBeenCalledWith('approve_sync_action', expect.objectContaining({
      p_tenant_id: 'tenant-a',
      p_target_id: 'bot-a',
      p_payload: { greeting: PROPOSAL },
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Jetzt speichern' }));
    await screen.findByText('Gespeichert: neue Begrüßung für Bot „Empfang“.');
    expect(rpc).toHaveBeenCalledWith('execute_sync_action', { p_approval_id: 'appr-1', p_payload: { greeting: PROPOSAL } });
    expect(botsApi.updateBot).not.toHaveBeenCalled();
  });

  it('meldet einen Serverbefund und speichert nichts über den direkten Weg', async () => {
    respond({ status: 'TARGET_CHANGED' });
    await propose();
    fireEvent.click(screen.getByRole('button', { name: 'Freigeben' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Jetzt speichern' }));
    expect(await screen.findByTestId('sync-action-result')).toHaveTextContent('anderweitig geändert');
    expect(botsApi.updateBot).not.toHaveBeenCalled();
  });

  it('bleibt bei pausiertem SYNC im Vorschlag (fail-closed)', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'sync_agent_paused' } });
    await propose();
    fireEvent.click(screen.getByRole('button', { name: 'Freigeben' }));
    expect(await screen.findByTestId('approval-notice')).toHaveTextContent('pausiert');
    expect(screen.queryByRole('button', { name: 'Jetzt speichern' })).not.toBeInTheDocument();
    expect(botsApi.updateBot).not.toHaveBeenCalled();
  });

  it('widerruft die Serverfreigabe bei Änderung und bei Abbruch', async () => {
    respond({ status: 'EXECUTED' });
    await propose();
    fireEvent.click(screen.getByRole('button', { name: 'Freigeben' }));
    await screen.findByRole('button', { name: 'Jetzt speichern' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Neue Begrüßung' }), { target: { value: 'Geändert' } });
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('revoke_sync_action', { p_approval_id: 'appr-1' }));

    rpc.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Freigeben' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Freigabe widerrufen' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('revoke_sync_action', { p_approval_id: 'appr-1' }));
    expect(screen.getByTestId('sync-action-result')).toHaveTextContent('Abgebrochen');
  });
});
