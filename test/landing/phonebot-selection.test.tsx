// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PhonebotStartPage } from '../../src/pages/product-entry-points/PhonebotStartPage';
import { VOICE_STANDALONE_OFFERS, VOICE_STANDALONE_TOPUP, formatPriceEur } from '../../shared/pricing';

vi.mock('../../src/components/SEOHead', () => ({ SEOHead: () => null }));
vi.mock('../../src/components/landing/CapabilityAvailabilityNotice', () => ({ CapabilityAvailabilityNotice: () => null }));
// Even when the display flag is true, the catalog must keep unreleased offers closed.
vi.mock('../../src/config/voice-checkout', async () => {
  const { isStandaloneVoiceOfferReleased } = await import('../../shared/pricing');
  return { canOfferVoiceCheckout: isStandaloneVoiceOfferReleased };
});

afterEach(cleanup);

describe('Voice-Paketvorschau', () => {
  it('startet mit dem Einstiegspaket und ohne Avatar', () => {
    render(<MemoryRouter><PhonebotStartPage /></MemoryRouter>);
    expect(screen.getAllByRole('radio')).toHaveLength(6);
    expect((screen.getAllByRole('radio')[0] as HTMLInputElement).checked).toBe(true);
    expect(screen.getAllByRole('checkbox').every((input) => !(input as HTMLInputElement).checked)).toBe(true);
    const summary = screen.getByTestId('voice-selection-summary');
    expect(summary.textContent).toContain(formatPriceEur(VOICE_STANDALONE_OFFERS[0].monthlyEur));
    expect(summary.textContent).toContain('Avatar nicht ausgewählt');
  });

  it('ändert die Auswahl ohne Kauf und kennzeichnet den offenen Avatarpreis', () => {
    render(<MemoryRouter><PhonebotStartPage /></MemoryRouter>);
    fireEvent.click(screen.getAllByRole('radio')[2]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Avatar für die Vorschau auswählen' }));
    const summary = screen.getByTestId('voice-selection-summary');
    expect(summary.textContent).toContain(VOICE_STANDALONE_OFFERS[2].name);
    expect(summary.textContent).toContain(formatPriceEur(VOICE_STANDALONE_OFFERS[2].monthlyEur));
    expect(summary.textContent).toContain('Zusatzpreis ist noch offen');
    expect(screen.queryByText('Paket abonnieren')).toBeNull();
    expect(screen.queryAllByRole('link').some((link) => link.getAttribute('href')?.startsWith('/voice/checkout/'))).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Avatar für die Vorschau auswählen' }));
    expect(summary.textContent).toContain('Avatar nicht ausgewählt');
  });

  it('stellt Zusatzminuten einmalig und getrennt vom Monatspaket dar', () => {
    render(<MemoryRouter><PhonebotStartPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('checkbox', { name: `${VOICE_STANDALONE_TOPUP.minutes} Zusatzminuten für die Vorschau auswählen` }));
    const summary = screen.getByTestId('voice-selection-summary');
    expect(summary.textContent).toContain(`${formatPriceEur(VOICE_STANDALONE_TOPUP.priceEur)} einmalig`);
    expect((screen.getAllByRole('radio')[0] as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText('Paket abonnieren')).toBeNull();
  });
});
