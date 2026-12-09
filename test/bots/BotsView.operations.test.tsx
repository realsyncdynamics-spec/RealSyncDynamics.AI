import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bot, BotAppointment } from '../../src/features/bots/types';
import type { OperationsSnapshot } from '../../src/features/bots/operationsModel';

const mocks = vi.hoisted(() => ({ tenantId: 'tenant-a', load: vi.fn() }));
vi.mock('../../src/features/kodee/connections/AuthGate', () => ({ AuthGate: ({ children }: { children: () => React.ReactNode }) => children() }));
vi.mock('../../src/core/access/TenantProvider', () => ({ useTenant: () => ({ activeTenantId: mocks.tenantId, hasFeature: () => true }) }));
vi.mock('../../src/features/bots/operationsApi', () => ({ loadBotOperations: mocks.load }));
vi.mock('../../src/features/bots/api', () => ({ createBot: vi.fn() }));
import { BotsView } from '../../src/features/bots/BotsView';

const bot: Bot = { id: 'b', tenant_id: 'tenant-a', name: 'Empfang', channel: 'chat', enabled: true, description: 'Kundenempfang', persona: null, greeting: null, capabilities: { appointments: true }, config: {}, created_at: '', updated_at: '' };
function snapshot(tenantId = 'tenant-a', name = 'Empfang'): OperationsSnapshot {
  return { tenantId, loadedAt: new Date().toISOString(), bots: [{ ...bot, tenant_id: tenantId, name }], conversations: [], appointments: [], orders: [], errors: [], truncated: [] };
}
const renderBots = () => render(<MemoryRouter><BotsView /></MemoryRouter>);

beforeEach(() => {
  mocks.tenantId = 'tenant-a'; mocks.load.mockReset();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});

describe('Meine Bots — Bedienung und Datenzustände', () => {
  it('unterscheidet Konfiguration, fehlende Laufzeitdaten und offene Gespräche', async () => {
    mocks.load.mockResolvedValue(snapshot()); renderBots();
    const row = await screen.findByRole('button', { name: 'Empfang – Details öffnen' });
    expect(row).toHaveTextContent('Eingeschaltet');
    expect(row).toHaveTextContent('0 Gespräche offen');
    fireEvent.click(row);
    expect(screen.getByText('Kein Live-Signal verfügbar')).toBeInTheDocument();
    expect(screen.getByText(/Teamzuweisung nicht erfasst/)).toBeInTheDocument();
  });
  it('meldet fehlende Gesprächsdaten und zeigt dafür keine Null', async () => {
    mocks.load.mockResolvedValue({ ...snapshot(), conversations: null, errors: ['conversations'] }); renderBots();
    expect(await screen.findByRole('alert')).toHaveTextContent('Nicht verfügbar: Gespräche');
    expect(screen.getByRole('button', { name: 'Empfang – Details öffnen' })).toHaveTextContent('— Gespräche offen');
  });
  it('zeigt einen Facebook-Entwurf erst nach bestätigter Kalenderprüfung', async () => {
    const appointment: BotAppointment = { id: 'a', tenant_id: 'tenant-a', bot_id: 'b', conversation_id: null, customer_name: 'Privater Name', contact: 'privat@example.com', service: 'Vertrauliche Leistung', requested_at: new Date(Date.now() + 86_400_000).toISOString(), status: 'cancelled', notes: 'Privatnotiz', created_at: '' };
    mocks.load.mockResolvedValue({ ...snapshot(), appointments: [appointment] }); renderBots();
    fireEvent.click(await screen.findByRole('button', { name: 'Facebook-Aktion vorbereiten' }));
    expect(screen.queryByLabelText('Facebook-Entwurf')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Ich habe geprüft/ }));
    const draft = screen.getByLabelText('Facebook-Entwurf');
    expect(draft).not.toHaveValue(expect.stringContaining('Privater Name'));
    expect(draft).not.toHaveValue(expect.stringContaining('privat@example.com'));
    expect(draft).not.toHaveValue(expect.stringContaining('Vertrauliche Leistung'));
    fireEvent.click(screen.getByRole('checkbox', { name: /Ich habe geprüft/ }));
    expect(screen.queryByLabelText('Facebook-Entwurf')).not.toBeInTheDocument();
  });
  it('verwirft verspätete Daten nach einem Arbeitsbereichswechsel', async () => {
    let resolveOld!: (value: OperationsSnapshot) => void;
    mocks.load.mockImplementation((tenantId: string) => tenantId === 'tenant-a' ? new Promise<OperationsSnapshot>((resolve) => { resolveOld = resolve; }) : Promise.resolve(snapshot('tenant-b', 'Neuer Bot')));
    const ui = renderBots();
    mocks.tenantId = 'tenant-b'; ui.rerender(<MemoryRouter><BotsView /></MemoryRouter>);
    await screen.findByRole('button', { name: 'Neuer Bot – Details öffnen' });
    await act(async () => { resolveOld(snapshot('tenant-a', 'Alter Bot')); });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Alter Bot – Details öffnen' })).not.toBeInTheDocument());
  });
});
