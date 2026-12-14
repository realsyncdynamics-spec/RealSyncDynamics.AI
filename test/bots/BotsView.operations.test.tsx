import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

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

  it('aktualisiert sichtbare Daten jede Minute ohne die Arbeitsfläche zu leeren', async () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    let resolveNext!: (value: OperationsSnapshot) => void;
    mocks.load.mockResolvedValueOnce(snapshot()).mockImplementationOnce(() => new Promise<OperationsSnapshot>((resolve) => { resolveNext = resolve; }));
    const ui = renderBots();
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Empfang – Details öffnen' })).toBeVisible();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(mocks.load).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Empfang – Details öffnen' })).toBeVisible();
    expect(screen.queryByText('Betriebsübersicht wird geladen …')).not.toBeInTheDocument();
    await act(async () => { resolveNext(snapshot('tenant-a', 'Aktueller Bot')); });
    expect(screen.getByRole('button', { name: 'Aktueller Bot – Details öffnen' })).toBeVisible();
    ui.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(mocks.load).toHaveBeenCalledTimes(2);
  });

  it('pausiert im Hintergrund und lädt bei Rückkehr ohne parallele Abfragen nach', async () => {
    vi.useFakeTimers();
    let visibility: DocumentVisibilityState = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    let resolveNext!: (value: OperationsSnapshot) => void;
    mocks.load.mockResolvedValueOnce(snapshot()).mockImplementationOnce(() => new Promise<OperationsSnapshot>((resolve) => { resolveNext = resolve; }));
    renderBots(); await act(async () => {});
    visibility = 'hidden';
    fireEvent(document, new Event('visibilitychange'));
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(mocks.load).toHaveBeenCalledTimes(1);
    visibility = 'visible';
    fireEvent(document, new Event('visibilitychange'));
    fireEvent(window, new Event('focus'));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(mocks.load).toHaveBeenCalledTimes(2);
    await act(async () => { resolveNext(snapshot()); });
  });

  it('entfernt einen offenen Facebook-Entwurf, wenn der Termin inzwischen bestätigt wurde', async () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const appointment: BotAppointment = { id: 'a', tenant_id: 'tenant-a', bot_id: 'b', conversation_id: null, customer_name: 'Privater Name', contact: null, service: null, requested_at: new Date(Date.now() + 86_400_000).toISOString(), status: 'cancelled', notes: null, created_at: '' };
    mocks.load.mockResolvedValueOnce({ ...snapshot(), appointments: [appointment] })
      .mockResolvedValueOnce({ ...snapshot(), appointments: [{ ...appointment, status: 'confirmed' }] });
    renderBots(); await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Facebook-Aktion vorbereiten' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Ich habe geprüft/ }));
    expect(screen.getByLabelText('Facebook-Entwurf')).toBeVisible();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.queryByLabelText('Facebook-Entwurf')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Ich habe geprüft/ })).not.toBeInTheDocument();
  });

  it('kennzeichnet eine fehlgeschlagene Aktualisierung und sperrt den alten Nachbesetzungsentwurf', async () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const appointment: BotAppointment = { id: 'a', tenant_id: 'tenant-a', bot_id: 'b', conversation_id: null, customer_name: 'Privater Name', contact: null, service: null, requested_at: new Date(Date.now() + 86_400_000).toISOString(), status: 'cancelled', notes: null, created_at: '' };
    mocks.load.mockResolvedValueOnce({ ...snapshot(), appointments: [appointment] }).mockRejectedValueOnce(new Error('offline'));
    renderBots(); await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Facebook-Aktion vorbereiten' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Ich habe geprüft/ }));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.getByRole('alert')).toHaveTextContent('letzte geladene Momentaufnahme');
    expect(screen.getByRole('button', { name: 'Empfang – Details öffnen' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Facebook-Entwurf')).not.toBeInTheDocument();
  });
});
