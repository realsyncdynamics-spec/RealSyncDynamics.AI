/**
 * WhatsApp Bot im App Studio (ADR 0012, Phase 3).
 *
 * Geprüft wird, was die Fläche verspricht:
 *   - Bots und WhatsApp-Nummern kommen aus dem Workspace der Sitzung
 *   - ohne Bot: ehrlicher Hinweis mit Weg zum Anlegen
 *   - Speichern schreibt nur Persona und Begrüßung des gewählten Bots
 *   - der Testchat geht mit Sitzungs-Mandant und Bot an die Bot-Laufzeit
 *   - Regelprüfung und Fehler werden sichtbar, nichts wird erfunden
 *   - der Hinweis auf Kontingent, Budget und Inbox steht da
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = {
  listBots: vi.fn(),
  listWhatsAppChannels: vi.fn(),
  updateBot: vi.fn(),
};
vi.mock('../../src/features/bots/api', () => ({
  listBots: (...a: unknown[]) => api.listBots(...a),
  listWhatsAppChannels: (...a: unknown[]) => api.listWhatsAppChannels(...a),
  updateBot: (...a: unknown[]) => api.updateBot(...a),
}));
vi.mock('../../src/lib/supabase', () => ({ getSupabase: () => ({ functions: { invoke: vi.fn() } }) }));

import { WhatsAppBotStudio, type BotChatReply } from '../../src/features/app-studio/apps/WhatsAppBotStudio';
import { WHATSAPP_BOT_APP } from '../../src/features/app-studio/registry';

const bot = {
  id: 'bot-1', tenant_id: 'tenant-session', name: 'Maler Müller', description: null, channel: 'chat',
  persona: 'Freundlich', greeting: 'Hallo, wie kann ich helfen?', capabilities: {}, config: {},
  enabled: true, created_at: '', updated_at: '',
};
const channel = {
  id: 'c-1', tenant_id: 'tenant-session', bot_id: 'bot-1', phone_number_id: 'pn-1',
  display_phone_number: '+49 30 1234', waba_id: null, greeting: null, config: {}, is_active: true,
  created_at: '', updated_at: '',
};

type SendArgs = { tenantId: string; botId: string; message: string; conversationRef: string };

function renderStudio(
  send = vi.fn(async (_args: SendArgs): Promise<BotChatReply> => ({ ok: true, reply: 'Gern, Dienstag 10 Uhr?' })),
) {
  render(
    <MemoryRouter>
      <WhatsAppBotStudio header={<div />} tenantId="tenant-session" send={send} />
    </MemoryRouter>,
  );
  return send;
}

beforeEach(() => {
  api.listBots.mockReset().mockResolvedValue([bot]);
  api.listWhatsAppChannels.mockReset().mockResolvedValue([channel]);
  api.updateBot.mockReset().mockImplementation(async (_t: string, _id: string, patch: object) => ({ ...bot, ...patch }));
});

describe('WhatsApp-Bot-Manifest', () => {
  it('verlangt Bots und den WhatsApp-Kanal und stuft Personendaten ein', () => {
    expect(WHATSAPP_BOT_APP.entitlements).toEqual(['bots.enabled', 'bots.whatsapp']);
    expect(WHATSAPP_BOT_APP.assistant.dataClass).toBe('personal');
    expect(WHATSAPP_BOT_APP.assistant.engine.kind).toBe('bot-runtime');
  });
});

describe('WhatsAppBotStudio', () => {
  it('lädt Bots und Nummern aus dem Sitzungs-Workspace', async () => {
    renderStudio();
    await waitFor(() => expect(screen.getByTestId('studio-whatsapp-channels')).toHaveTextContent('+49 30 1234'));
    expect(api.listBots).toHaveBeenCalledWith('tenant-session');
    expect(api.listWhatsAppChannels).toHaveBeenCalledWith('tenant-session');
    expect(await screen.findByText('Hallo, wie kann ich helfen?', { selector: 'li' })).toBeInTheDocument();
  });

  it('zeigt ohne Bot einen ehrlichen Hinweis mit Weg zum Anlegen', async () => {
    api.listBots.mockResolvedValue([]);
    api.listWhatsAppChannels.mockResolvedValue([]);
    renderStudio();
    expect(await screen.findByTestId('studio-whatsapp-no-bot')).toHaveTextContent('noch keinen Bot');
    expect(screen.getByRole('link', { name: 'Bot anlegen' })).toHaveAttribute('href', '/app/bots');
  });

  it('speichert nur Persona und Begrüßung des gewählten Bots', async () => {
    renderStudio();
    const persona = await screen.findByLabelText('Persona');
    fireEvent.change(persona, { target: { value: 'Sachlich und kurz' } });
    fireEvent.click(screen.getByRole('button', { name: /Änderungen speichern/ }));
    await waitFor(() => expect(api.updateBot).toHaveBeenCalledTimes(1));
    expect(api.updateBot).toHaveBeenCalledWith('tenant-session', 'bot-1', {
      persona: 'Sachlich und kurz',
      greeting: 'Hallo, wie kann ich helfen?',
    });
  });

  it('schickt den Testchat mit Sitzungs-Mandant und Bot an die Bot-Laufzeit', async () => {
    const send = renderStudio();
    const input = await screen.findByLabelText('Testnachricht');
    await waitFor(() => expect(input).not.toBeDisabled());
    fireEvent.change(input, { target: { value: 'Termin nächste Woche?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(await screen.findByText('Gern, Dienstag 10 Uhr?')).toBeInTheDocument();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-session', botId: 'bot-1', message: 'Termin nächste Woche?' }),
    );
    expect(String(send.mock.calls[0]?.[0]?.conversationRef)).toMatch(/^studio-test-/);
  });

  it('macht Regelprüfung und Fehler sichtbar', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, reply: 'Dazu kann ich nichts sagen.', policyBlocked: true })
      .mockResolvedValueOnce({ ok: false, error: 'Zu viele Anfragen' });
    renderStudio(send);
    const input = await screen.findByLabelText('Testnachricht');
    await waitFor(() => expect(input).not.toBeDisabled());
    fireEvent.change(input, { target: { value: 'erste' } });
    fireEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(await screen.findByText(/Regelprüfung abgefangen/)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'zweite' } });
    fireEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(await screen.findByText(/Keine Antwort: Zu viele Anfragen/)).toBeInTheDocument();
  });

  it('nennt Kontingent, Budget und Inbox und sendet nichts über WhatsApp', async () => {
    renderStudio();
    const note = await screen.findByTestId('studio-whatsapp-cost-note');
    expect(note).toHaveTextContent('Monatskontingent');
    expect(note).toHaveTextContent('KI-Budget');
    expect(note).toHaveTextContent('Über WhatsApp selbst wird nichts gesendet');
  });
});
