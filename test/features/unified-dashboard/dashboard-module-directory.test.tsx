import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { buildModuleDirectory, DAILY_WORKSPACE_LINKS, searchModuleDirectory } from '../../../src/features/unified-dashboard/dashboardModuleDirectory';
import { DashboardModuleSearch } from '../../../src/features/unified-dashboard/DashboardModuleSearch';
import { DASHBOARD_PRODUCT_IDS } from '../../../src/product/dashboardProductEntry';

describe('Dashboard module directory', () => {
  const entries = buildModuleDirectory();
  it('uses the existing nine-product entry contract', () => {
    expect(entries.filter(entry => entry.id.startsWith('product-')).map(entry => entry.id.slice(8)).sort()).toEqual([...DASHBOARD_PRODUCT_IDS].sort());
  });
  it('offers existing daily operations without a search', () => {
    expect(searchModuleDirectory(entries, '  ')).toEqual(DAILY_WORKSPACE_LINKS);
    expect(DAILY_WORKSPACE_LINKS.some(entry => entry.kind === 'route' && entry.to === '/app/dashboard?view=calendar')).toBe(true);
    expect(DAILY_WORKSPACE_LINKS.some(entry => entry.kind === 'route' && entry.to === '/app/costs')).toBe(true);
  });
  it('finds video, token and opening-hours tools and deduplicates results', () => {
    expect(searchModuleDirectory(entries, 'VIDEO').some(entry => entry.kind === 'tool' && entry.capability === 'video')).toBe(true);
    expect(searchModuleDirectory(entries, 'token').some(entry => entry.kind === 'route' && entry.to === '/app/costs')).toBe(true);
    expect(searchModuleDirectory(entries, 'offnungszeiten').some(entry => entry.id === 'daily-calendar')).toBe(true);
    const results = searchModuleDirectory(entries, 'bots');
    const targets = results.map(entry => entry.kind === 'route' ? entry.to : 'tool:' + entry.capability);
    expect(new Set(targets).size).toBe(targets.length);
    expect(searchModuleDirectory(entries, 'zzzz-unknown-123')).toEqual([]);
  });
  it('links daily operations only to registered guarded routes', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    for (const entry of DAILY_WORKSPACE_LINKS) {
      if (entry.kind !== 'route') continue;
      const path = entry.to.split('?')[0];
      const route = app.split('\n').find(line => line.includes('path="' + path + '"'));
      expect(route, entry.id).toContain('<AppGate>');
      expect(route, entry.id).toContain('<GovernanceBrowserShell>');
    }
  });
  it('selects a tool without calling a provider or navigating', () => {
    const select = vi.fn();
    const navigate = vi.fn();
    render(<MemoryRouter><DashboardModuleSearch onSelectTool={select} onNavigate={navigate} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: /Kalender/ })).toHaveAttribute('href', '/app/dashboard?view=calendar');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'video' } });
    fireEvent.click(screen.getByRole('button', { name: /Werkzeug auswählen/ }));
    expect(select).toHaveBeenCalledWith('video');
    expect(navigate).not.toHaveBeenCalled();
  });
  it('prevents the finder from replacing an active stage', () => {
    const select = vi.fn();
    render(<MemoryRouter><DashboardModuleSearch toolSelectionBlocked onSelectTool={select} onNavigate={vi.fn()} /></MemoryRouter>);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'video' } });
    const button = screen.getByRole('button', { name: /Werkzeug auswählen/ });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(select).not.toHaveBeenCalled();
  });
});
