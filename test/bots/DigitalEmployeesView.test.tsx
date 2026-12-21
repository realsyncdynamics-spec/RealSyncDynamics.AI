import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bot } from '../../src/features/bots/types';
import type {
  DigitalEmployeeProfileRecord,
  DigitalEmployeesWorkspaceSnapshot,
} from '../../src/features/bots/digitalEmployeesApi';

const mocks = vi.hoisted(() => ({
  tenantId: 'tenant-a',
  load: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  killSwitch: vi.fn(),
}));

vi.mock('../../src/features/kodee/connections/AuthGate', () => ({
  AuthGate: ({ children }: { children: () => React.ReactNode }) => children(),
}));
vi.mock('../../src/core/access/TenantProvider', () => ({
  useTenant: () => ({ activeTenantId: mocks.tenantId, hasFeature: () => true }),
}));
vi.mock('../../src/features/bots/digitalEmployeesApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/bots/digitalEmployeesApi')>();
  return {
    ...actual,
    loadDigitalEmployeesWorkspace: mocks.load,
    createDigitalEmployee: mocks.create,
    saveDigitalEmployee: mocks.save,
    setDigitalEmployeeKillSwitch: mocks.killSwitch,
  };
});

import { DigitalEmployeesView } from '../../src/features/bots/DigitalEmployeesView';

const sampleBot: Bot = {
  id: 'bot-01',
  tenant_id: 'tenant-a',
  name: 'Meisterbetrieb Empfang',
  description: 'Kundenempfang & Terminannahme',
  channel: 'chat',
  persona: 'Öffnungszeiten Mo–Fr 08–17 Uhr, Notdienst nach Rücksprache.',
  greeting: 'Hinweis gemäß Art. 50 EU AI Act: Sie kommunizieren mit einem digitalen KI-Mitarbeiter.',
  capabilities: { appointments: true, orders: false },
  config: {},
  enabled: true,
  created_at: '2026-12-20T08:00:00Z',
  updated_at: '2026-12-20T08:00:00Z',
};

const sampleProfile: DigitalEmployeeProfileRecord = {
  id: 'prof-01',
  tenant_id: 'tenant-a',
  bot_id: 'bot-01',
  role_title: 'Kundenempfang & Terminannahme',
  operating_mode: 'local',
  voice_provider: 'composite_local',
  voice_id: 'dominik-studio-hd',
  avatar_id: null,
  channels: {
    phone: false,
    live_avatar: true,
    webchat: true,
    whatsapp: false,
    email: false,
    internal: true,
  },
  disclosure_text:
    'Hinweis gemäß Art. 50 EU AI Act: Sie kommunizieren mit einem digitalen KI-Mitarbeiter.',
  knowledge_summary: 'Öffnungszeiten Mo–Fr 08–17 Uhr.',
  kill_switch: false,
};

function makeSnapshot(
  overrides: Partial<DigitalEmployeesWorkspaceSnapshot> = {},
): DigitalEmployeesWorkspaceSnapshot {
  return {
    tenantId: 'tenant-a',
    loadedAt: '2026-12-20T14:00:00Z',
    bots: [sampleBot],
    profilesByBotId: { 'bot-01': sampleProfile },
    voiceConfigsByBotId: {},
    whatsappChannels: [],
    conversations: [],
    appointments: [],
    consents: [
      {
        id: 'c-1',
        purpose: 'avatar_likeness',
        subject_label: 'Dominik Steiner',
        granted_at: '2026-12-20T08:00:00Z',
        withdrawn_at: null,
      },
    ],
    p0PersistenceState: 'active',
    partialErrors: [],
    ...overrides,
  };
}

const renderView = () =>
  render(
    <MemoryRouter>
      <DigitalEmployeesView />
    </MemoryRouter>,
  );

beforeEach(() => {
  mocks.tenantId = 'tenant-a';
  mocks.load.mockReset();
  mocks.create.mockReset();
  mocks.save.mockReset();
  mocks.killSwitch.mockReset();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('/app/mitarbeiter — Einheitliche Mitarbeiterverwaltung (Phase P3)', () => {
  it('zeigt Mitarbeiter, Betriebsmodus, Kanäle, Einwilligungen und ehrlichen Status nicht konfigurierter Integrationen', async () => {
    mocks.load.mockResolvedValue(makeSnapshot());
    renderView();

    expect(await screen.findByText('Meisterbetrieb Empfang')).toBeInTheDocument();
    expect(
      screen.getByText(/RealSync Local · Faster-Whisper \+ Qwen3 \+ Piper/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Telefonie-Bindung: Nicht konfiguriert/)).toBeInTheDocument();
    expect(screen.getByText(/Art\.-50-Hinweis: Hinterlegt/)).toBeInTheDocument();

    // Wechsel in Kanäle & Integrationen -> ehrliche Kennzeichnung nicht konfigurierter Adapter
    fireEvent.click(screen.getByRole('button', { name: 'Kanäle & Integrationen' }));
    expect(screen.getByText('E-Mail-Autopilot')).toBeInTheDocument();
    expect(screen.getByText('Gesperrt (Fail-Closed)')).toBeInTheDocument();
    expect(screen.getAllByText(/Nicht konfiguriert/).length).toBeGreaterThanOrEqual(3);
  });

  it('weist transparent auf ausstehende P0-Migration hin und erfindet keinen Einwilligungszähler', async () => {
    mocks.load.mockResolvedValue(
      makeSnapshot({
        p0PersistenceState: 'migration_pending',
        consents: null,
      }),
    );
    renderView();

    expect(await screen.findByText(/Migration P0 ausstehend/)).toBeInTheDocument();
    expect(screen.getByText('Verfügbar nach Freigabe von Migration P0')).toBeInTheDocument();
  });

  it('löst den sofortigen Not-Aus (Kill-Switch) aus und lädt den Arbeitsbereich neu', async () => {
    mocks.load
      .mockResolvedValueOnce(makeSnapshot())
      .mockResolvedValueOnce(
        makeSnapshot({
          bots: [{ ...sampleBot, enabled: false }],
          profilesByBotId: { 'bot-01': { ...sampleProfile, kill_switch: true } },
        }),
      );
    mocks.killSwitch.mockResolvedValue({ ...sampleBot, enabled: false });

    renderView();
    const killBtn = await screen.findByRole('button', {
      name: 'Meisterbetrieb Empfang sofort deaktivieren',
    });
    fireEvent.click(killBtn);

    await waitFor(() => {
      expect(mocks.killSwitch).toHaveBeenCalledWith('tenant-a', sampleBot, sampleProfile, true);
    });
    expect(await screen.findByText('Deaktiviert (Not-Aus)')).toBeInTheDocument();
  });

  it('erstellt neue Mitarbeiter über public.bots und verhindert Speichern ohne Art.-50-Pflicht-Hinweis', async () => {
    mocks.load.mockResolvedValue(makeSnapshot());
    mocks.create.mockResolvedValue({ ...sampleBot, id: 'bot-02', name: 'Praxis-Empfang' });
    mocks.save.mockResolvedValue(sampleBot);

    renderView();
    await screen.findByText('Meisterbetrieb Empfang');

    // 1. Neuen Mitarbeiter anlegen
    fireEvent.click(screen.getByRole('button', { name: /Neuer Mitarbeiter/ }));
    fireEvent.change(screen.getByLabelText('Name des Mitarbeiters'), {
      target: { value: 'Praxis-Empfang' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Mitarbeiter anlegen' }));

    await waitFor(() => {
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-a',
          name: 'Praxis-Empfang',
          operatingMode: 'local',
        }),
      );
    });

    // 2. Bestehenden Mitarbeiter konfigurieren -> leerer Art.-50-Hinweis wird abgewiesen
    fireEvent.click(screen.getByRole('button', { name: 'Meisterbetrieb Empfang bearbeiten' }));
    const disclosureField = screen.getByLabelText(/Pflicht-Hinweis gemäß Art\. 50 EU AI Act/);
    fireEvent.change(disclosureField, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Änderungen speichern' }));

    expect(
      await screen.findByText('Pflicht-Hinweis (Art. 50 EU AI Act) darf nicht leer sein.'),
    ).toBeInTheDocument();
    expect(mocks.save).not.toHaveBeenCalled();

    // Mit gültigem Hinweis wird gespeichert
    fireEvent.change(disclosureField, {
      target: { value: 'Hinweis gemäß Art. 50 EU AI Act: Digitaler KI-Mitarbeiter.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Änderungen speichern' }));
    await waitFor(() => {
      expect(mocks.save).toHaveBeenCalledTimes(1);
    });
  });

  it('hält die Farbregel „kein Blau“ und das Verbot erfundener Zufallswerte in der Komponente ein', () => {
    const viewSource = readFileSync('src/features/bots/DigitalEmployeesView.tsx', 'utf8');
    const apiSource = readFileSync('src/features/bots/digitalEmployeesApi.ts', 'utf8');
    for (const src of [viewSource, apiSource]) {
      expect(src).not.toMatch(/\b(bg|text|border|from|to)-(blue|cyan|sky|indigo)-/);
      expect(src).not.toMatch(/#(1e5aff|00b8d4|3b82f6|2563eb)/i);
      expect(src).not.toContain('Math.random');
    }
  });
});
