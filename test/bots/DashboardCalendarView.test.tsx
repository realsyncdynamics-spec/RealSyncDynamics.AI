import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OperationsSnapshot } from '../../src/features/bots/operationsModel';
import type { BotAppointment } from '../../src/features/bots/types';

const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('../../src/features/bots/operationsApi', () => ({ loadBotOperations: mocks.load }));
import { DashboardCalendarView } from '../../src/features/bots/DashboardCalendarView';

const initialTime = Date.parse('2026-12-11T12:00:00Z');
const appointment: BotAppointment = {
  id: 'appointment-a', tenant_id: 'tenant-a', bot_id: 'bot-a', conversation_id: null,
  customer_name: 'Testkontakt', contact: null, service: 'Testtermin',
  requested_at: '2026-12-11T12:00:30Z', status: 'requested', notes: null,
  created_at: '2026-12-11T11:00:00Z',
};
function snapshot(appointments: BotAppointment[] | null = [appointment]): OperationsSnapshot {
  return {
    tenantId: 'tenant-a', loadedAt: new Date(initialTime).toISOString(),
    bots: [], conversations: [], appointments, orders: [],
    errors: appointments === null ? ['appointments'] : [], truncated: [],
  };
}
const calendar = (tenantId = 'tenant-a') => <MemoryRouter><DashboardCalendarView key={tenantId} tenantId={tenantId} /></MemoryRouter>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(initialTime);
  mocks.load.mockReset();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Dashboard-Kalender: fehlgeschlagene Aktualisierung', () => {
  it('behält bei einem Teilfehler die letzte Agenda und deren Ladezeit, bis eine neue Abfrage gelingt', async () => {
    mocks.load.mockResolvedValueOnce(snapshot())
      .mockResolvedValueOnce(snapshot(null))
      .mockResolvedValueOnce(snapshot([]));
    render(calendar());
    await act(async () => {});
    const loadedAt = screen.getByText(/^Geladen:/).textContent;
    expect(screen.getByText(/Testtermin/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Aktualisieren' }));
    await act(async () => {});
    expect(screen.getByText(/Testtermin/)).toBeInTheDocument();
    expect(screen.getByText(/^Geladen:/).textContent).toBe(loadedAt);
    expect(screen.getByRole('alert')).toHaveTextContent('möglicherweise veraltet');

    fireEvent.click(screen.getByRole('button', { name: 'Aktualisieren' }));
    await act(async () => {});
    expect(screen.queryByText(/Testtermin/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('zeigt bei einem Fehler ohne vorherige Daten keinen leeren Kalender als Ergebnis', async () => {
    mocks.load.mockResolvedValue(snapshot(null));
    render(calendar());
    await act(async () => {});
    expect(screen.getByRole('alert')).toHaveTextContent('Keine verlässliche Anzeige verfügbar');
    expect(screen.queryByText(/^Geladen:/)).not.toBeInTheDocument();
    expect(screen.queryByText('Keine passenden Termine im geladenen Ausschnitt.')).not.toBeInTheDocument();
  });

  it('entfernt inzwischen vergangene Termine auch bei einem Netzwerkausfall', async () => {
    mocks.load.mockResolvedValueOnce(snapshot()).mockRejectedValueOnce(new Error('offline'));
    render(calendar());
    await act(async () => {});
    expect(screen.getByText(/Testtermin/)).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.queryByText(/Testtermin/)).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('möglicherweise veraltet');
  });

  it('zeigt nach einem Arbeitsbereichswechsel keine Agenda des vorherigen Mandanten', async () => {
    mocks.load.mockResolvedValueOnce(snapshot()).mockResolvedValueOnce({ ...snapshot(null), tenantId: 'tenant-b' });
    const ui = render(calendar());
    await act(async () => {});
    expect(screen.getByText(/Testtermin/)).toBeInTheDocument();
    ui.rerender(calendar('tenant-b'));
    await act(async () => {});
    expect(screen.queryByText(/Testtermin/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Geladen:/)).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Keine verlässliche Anzeige verfügbar');
  });
});
