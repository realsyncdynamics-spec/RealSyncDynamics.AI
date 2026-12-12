import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DashboardView } from '../../../src/features/dashboard/DashboardView';

vi.mock('../../../src/lib/supabase', () => ({
  getSupabase: () => ({}),
  isSupabaseConfigured: () => true,
}));
vi.mock('../../../src/core/access/TenantProvider', () => ({
  useTenant: () => ({ activeTenantId: null }),
}));
vi.mock('../../../src/lib/status/statusAdapter', () => ({
  EMPTY_TENANT_STATUS: {},
  formatMetric: () => '–',
  loadTenantStatus: vi.fn(),
}));
vi.mock('../../../src/features/dashboard/components/WorkflowView', () => ({ WorkflowView: () => null }));
vi.mock('../../../src/features/dashboard/BusinessOverview', () => ({ BusinessOverview: () => null }));
vi.mock('../../../src/features/dashboard/CommandSessionPanel', () => ({ CommandSessionPanel: () => null }));
vi.mock('../../../src/features/dashboard/hooks/useCommandCenter', () => ({
  useCommandCenter: () => ({ session: null, busy: false, error: null, open: vi.fn(), approve: vi.fn(), reject: vi.fn(), reset: vi.fn() }),
}));
vi.mock('../../../src/features/command-center/TaskBoard', () => ({
  TaskBoard: () => <section data-testid="task-board">Aufgaben</section>,
}));

describe('DashboardView Aufgaben', () => {
  it('zeigt das vorhandene TaskBoard, ohne eine zweite Aufgabenliste', async () => {
    render(<MemoryRouter><DashboardView /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Aufgaben' })).toBeTruthy());
    expect(screen.queryByTestId('task-board')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Aufgaben' }));
    expect(screen.getByTestId('task-board')).toBeTruthy();
  });
});
