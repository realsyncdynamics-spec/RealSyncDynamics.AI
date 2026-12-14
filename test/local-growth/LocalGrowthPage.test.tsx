import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocalGrowthPage } from '../../src/features/local-growth/LocalGrowthPage';

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/app/local-growth']}>
      <LocalGrowthPage />
    </MemoryRouter>,
  );
}

describe('LocalGrowthPage', () => {
  it('zeigt Datenquellen als blockiert und den Abruf deaktiviert mit Begründung', () => {
    renderPage();
    expect(screen.getAllByTestId('lg-source').length).toBeGreaterThanOrEqual(4);
    const btn = screen.getByRole('button', { name: 'Keyword-Daten abrufen' });
    expect(btn).toBeDisabled();
    expect(btn.getAttribute('aria-describedby')).toBe('lg-abruf-grund');
  });

  it('Katalog zeigt „unbekannt“ statt 0 und eine Punktespanne', () => {
    renderPage();
    const table = screen.getByTestId('lg-catalog');
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(49); // Kopf + 48 Leistungen
    expect(within(rows[1]).getAllByText('unbekannt')).toHaveLength(2);
    expect(within(rows[1]).getByText('0–95')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Daten unzureichend')).toBeInTheDocument();
    expect(screen.getByText(/2\.016 primäre Keyword-Kombinationen/)).toBeInTheDocument();
  });

  it('Rechner reagiert auf Eingaben (Mietmodell 299 € − Kosten)', () => {
    renderPage();
    fireEvent.change(screen.getByRole('combobox', { name: /Geschäftsmodell/ }), { target: { value: 'rent' } });
    fireEvent.change(screen.getByTestId('lg-input-monthlyRent'), { target: { value: '299' } });
    fireEvent.change(screen.getByTestId('lg-input-hostingPerMonth'), { target: { value: '35' } });
    const table = screen.getByTestId('lg-scenarios');
    const row = within(table).getByText('Deckungsbeitrag / Monat').closest('tr')!;
    expect(within(row).getAllByText(/264/)).toHaveLength(3);
  });

  it('meldet ungültige Prozentwerte statt zu rechnen', () => {
    renderPage();
    fireEvent.change(screen.getByTestId('lg-input-conversionRate'), { target: { value: '150' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/zwischen 0 % und 100 %/);
  });
});
