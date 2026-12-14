import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { BotInboxView } from '../../../src/features/bots/BotInboxView';
import { listCallbacks } from '../../../src/features/bots/api';

const state = vi.hoisted(() => ({ tenant: 'first', from: vi.fn() }));
vi.mock('../../../src/lib/supabase', () => ({ getSupabase: () => ({ from: state.from }) }));
vi.mock('../../../src/core/access/TenantProvider', () => ({ useTenant: () => ({ activeTenantId: state.tenant }) }));
vi.mock('../../../src/features/kodee/connections/AuthGate', () => ({
  AuthGate: ({ children }: { children: () => React.ReactNode }) => children(),
}));

function query() {
  const request = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn(),
  };
  state.from.mockReturnValue(request);
  return request;
}

it('fragt nur erfasste Voice-Rückrufe des aktiven Mandanten paginiert ab', async () => {
  const q = query();
  await expect(listCallbacks('', 0)).rejects.toThrow();
  expect(q.select).not.toHaveBeenCalled();
  q.range.mockResolvedValue({ data: [], error: null });
  await listCallbacks('abc', 1);
  expect(state.from).toHaveBeenCalledWith('bot_conversations');
  expect(q.eq.mock.calls).toEqual([['tenant_id', 'abc'], ['channel', 'voice'], ['callback_status', 'erfasst']]);
  expect(q.range).toHaveBeenCalledWith(25, 50);
  expect(q.select).toHaveBeenCalledWith('id,contact_label,callback_requested_at,callback_reason');
  q.range.mockResolvedValue({ error: { message: 'internal details' } });
  await expect(listCallbacks('abc', 0)).rejects.toThrow('Rückrufwünsche konnten nicht geladen werden.');
});

it('trennt Seiten und Mandanten und lädt Gesprächsinhalte nicht automatisch', async () => {
  const q = query();
  q.range.mockResolvedValueOnce({ data: Array.from({ length: 26 }, (_, i) => ({
    id: String(i), contact_label: 'Kontakt ' + i, callback_requested_at: '2026-12-01T10:00:00Z',
  })) }).mockResolvedValueOnce({ data: [{ id: '25', contact_label: 'Kontakt 25' }] })
    .mockResolvedValue({ data: [] });
  const view = () => <MemoryRouter initialEntries={['/app/bots/inbox?tab=callbacks']}><BotInboxView /></MemoryRouter>;
  const { rerender } = render(view());
  await screen.findByText(/Kontakt 24/);
  expect(screen.queryByText(/Kontakt 25/)).toBeNull();
  expect(q.select).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Weiter'));
  await screen.findByText(/Kontakt 25/);
  state.tenant = 'second';
  rerender(view());
  expect(screen.queryByText(/Kontakt 25/)).toBeNull();
  await screen.findByText(/Keine Rückrufwünsche/);
  expect(q.eq).toHaveBeenCalledWith('tenant_id', 'second');
  expect(q.range).toHaveBeenLastCalledWith(0, 25);
});
