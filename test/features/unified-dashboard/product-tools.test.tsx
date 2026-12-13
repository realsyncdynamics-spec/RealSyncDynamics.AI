import { readFileSync } from 'node:fs';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { PRODUCTS } from '../../../src/components/landing/v3/landingV3Data';
import { ProductTools, toolActions } from '../../../src/features/unified-dashboard/ProductTools';
import { UNIFIED_CAPABILITIES } from '../../../src/features/unified-dashboard/unifiedCatalog';

const routes = readFileSync('src/App.tsx', 'utf8');

it('führt auch den alten Studio-Link durch den geschützten Dashboard-Einstieg', () => {
  expect(routes).toContain('path="/dashboard-studio" element={<Navigate to="/app/dashboard" replace />}');
  expect(routes).toContain('path="/app/dashboard" element={<AppGate>');
});

it('ordnet jedem öffentlichen Werkzeug ein Ziel, eine Vorschau oder eine konkrete Lücke zu', () => {
  expect(Object.keys(toolActions)).toEqual(PRODUCTS.map(p => p.key));
  for (const product of PRODUCTS) {
    const actions = toolActions[product.key]!;
    expect(Object.keys(actions)).toEqual(product.tools);
    for (const entry of Object.values(actions)) {
      if ('pending' in entry) expect(entry.pending.trim()).not.toBe('');
      if ('preview' in entry) expect(UNIFIED_CAPABILITIES.some(c => c.id === entry.preview)).toBe(true);
      if ('to' in entry) {
        const path = entry.to.split('?')[0]!;
        expect(routes).toContain('path="' + path + '"');
        if (path.startsWith('/app/')) expect(routes).toContain('path="' + path + '" element={<AppGate>');
      }
    }
  }
});

it('öffnet Projekte und Vorschauen gezielt und lässt Telefonie gesperrt', () => {
  const close = vi.fn();
  const preview = vi.fn();
  const view = (sites: { name: string; slug: string }[]) => (
    <MemoryRouter><ProductTools sites={sites} onClose={close} onPreview={preview} /></MemoryRouter>
  );
  const { rerender } = render(view([{ name: 'Testbetrieb', slug: 'test firma' }]));
  for (const p of PRODUCTS) expect(screen.getByText(p.name)).toBeInTheDocument();
  expect(screen.getAllByText('Testbetrieb').map(el => el.getAttribute('href'))).toEqual([
    '/builder/test%20firma', '/builder/test%20firma/code',
  ]);
  expect(screen.getByText('Telefonassistent').closest('a,button')).toBeNull();
  fireEvent.click(screen.getByText(/KI-Videogenerator/));
  expect(preview).toHaveBeenCalledWith('video');
  const bot = screen.getByText('Chat-Assistent');
  expect(bot).toHaveAttribute('href', '/app/bots');
  fireEvent.click(bot);
  expect(close).toHaveBeenCalledOnce();
  rerender(view([]));
  expect(screen.queryByText('Testbetrieb')).toBeNull();
});
