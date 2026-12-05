import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let mockTenantId: string | null = null;
vi.mock('@/src/core/access/TenantProvider', () => ({
  useOptionalTenant: () => ({ activeTenantId: mockTenantId }),
}));
vi.mock('@/src/lib/supabase', () => ({
  isSupabaseConfigured: () => false,
  getSupabase: () => { throw new Error('not used'); },
}));
const refineMock = vi.fn();
vi.mock('@/src/features/prompt-maker/aiRefine', () => ({
  refinePrompt: (...args: unknown[]) => refineMock(...args),
}));

import { PromptMakerView } from '@/src/features/prompt-maker/PromptMakerView';

function renderView() {
  return render(<MemoryRouter><PromptMakerView /></MemoryRouter>);
}

const next = () => fireEvent.click(screen.getByRole('button', { name: /^(Weiter|Zur Zusammenfassung)/ }));
const radio = (name: RegExp) => fireEvent.click(screen.getByRole('radio', { name }));

function walkVideoPath() {
  radio(/^Video/);
  next();
  radio(/^Reels \/ TikTok \/ Shorts/);
  next();
  radio(/^Produkt verkaufen/);
  fireEvent.change(screen.getByLabelText('Thema, Angebot oder Kernaussage'), { target: { value: 'Wärmepumpe mit Montage' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /Noch offen/ }));
  next();
  radio(/^Natürlich gefilmt/);
  next();
  radio(/^30 Sekunden/);
  radio(/^Dynamisch/);
  next();
  fireEvent.click(screen.getByRole('checkbox', { name: /^Sprecherstimme/ }));
  next();
  radio(/^Offenes filmisches Ende/);
  next();
}

describe('PromptMakerView', () => {
  beforeEach(() => {
    mockTenantId = null;
    refineMock.mockReset();
  });

  it('führt durch genau sieben Fragen mit Fortschritt, Validierung, Fokus und Zurück-Navigation', () => {
    renderView();
    expect(screen.getByText('Frage 1 von 7')).toBeInTheDocument();
    next();
    expect(screen.getByText('Bitte wähle aus, was du erstellen möchtest.')).toBeInTheDocument();

    radio(/^Video/);
    next();
    expect(screen.getByText('Frage 2 von 7')).toBeInTheDocument();
    expect(document.activeElement).toHaveTextContent('Wo wird dein Video gezeigt?');

    radio(/^Reels \/ TikTok \/ Shorts/);
    expect(screen.getByRole('radio', { name: /^Hochformat 9:16/ })).toBeChecked();
    next();
    expect(screen.getByText('Frage 3 von 7')).toBeInTheDocument();

    // Pflichtfelder fehlen → bleibt auf Frage 3, Fehler am Feld
    next();
    expect(screen.getByText('Frage 3 von 7')).toBeInTheDocument();
    expect(screen.getByText('Bitte wähle eine Option.')).toBeInTheDocument();
    const offer = screen.getByLabelText('Thema, Angebot oder Kernaussage');
    expect(offer).toHaveAttribute('aria-invalid', 'true');

    // Zurück erhält Eingaben
    fireEvent.click(screen.getByRole('button', { name: /Zurück/ }));
    expect(screen.getByText('Frage 2 von 7')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Reels/ })).toBeChecked();
  });

  it('erstellt den Prompt, kopiert, lädt TXT herunter und schützt manuelle Änderungen', async () => {
    renderView();
    walkVideoPath();
    expect(screen.getByRole('heading', { name: 'Zusammenfassung vor der Erstellung' })).toBeInTheDocument();
    expect(screen.getAllByText(/offen/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Prompt erstellen/ }));
    const area = screen.getByLabelText('Prompt (bearbeitbar)') as HTMLTextAreaElement;
    expect(area.value).toContain('SZENENFOLGE (Summe 30 s)');
    expect(area.value).toContain('[OFFEN: Marken- oder Produktname]');
    expect(screen.getAllByText(/Regelbasiert – ohne externe KI erstellt/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /^Szene \d+ kopieren/ }).length).toBeGreaterThan(1);

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Prompt kopieren/ })); });
    expect(writeText).toHaveBeenCalledWith(area.value);
    expect(screen.getAllByText('Prompt kopiert.').length).toBeGreaterThan(0);

    const createObjectURL = vi.fn().mockReturnValue('blob:x');
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    fireEvent.click(screen.getByRole('button', { name: /Als TXT herunterladen/ }));
    expect(createObjectURL.mock.calls[0][0]).toBeInstanceOf(Blob);

    fireEvent.change(area, { target: { value: `${area.value}\nMeine Ergänzung` } });
    fireEvent.click(screen.getByRole('button', { name: /^Neu erzeugen/ }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/manuell bearbeitet/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect((screen.getByLabelText('Prompt (bearbeitbar)') as HTMLTextAreaElement).value).toContain('Meine Ergänzung');

    // Ohne Workspace: freie Anweisung ehrlich nicht angeboten
    expect(screen.getByText(/nur mit aktivem Workspace verfügbar/)).toBeInTheDocument();

    // Neues Projekt nur nach Bestätigung
    fireEvent.click(screen.getByRole('button', { name: /Neues Projekt/ }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Alles verwerfen' }));
    expect(screen.getByText('Frage 1 von 7')).toBeInTheDocument();
  });

  it('KI-Überarbeitung: Ladezustand, Abbruch und Fehler lassen den Entwurf unverändert', async () => {
    mockTenantId = 'tenant-1';
    renderView();
    walkVideoPath();
    fireEvent.click(screen.getByRole('button', { name: /Prompt erstellen/ }));
    const original = (screen.getByLabelText('Prompt (bearbeitbar)') as HTMLTextAreaElement).value;

    refineMock.mockImplementationOnce(() => new Promise(() => {}));
    fireEvent.change(screen.getByLabelText('Änderungsanweisung für die KI'), { target: { value: 'Kürzer' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Mit KI überarbeiten/ })); });
    expect(screen.getByText(/KI arbeitet/)).toBeInTheDocument();
    expect(refineMock.mock.calls[0][0]).toMatchObject({ tenantId: 'tenant-1', instruction: 'Kürzer', format: 'video' });
    fireEvent.click(screen.getByRole('button', { name: /Abbrechen/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Abgebrochen. Dein Entwurf ist unverändert.');

    refineMock.mockResolvedValueOnce({ ok: false, reason: 'unavailable', message: 'Die KI-Verfeinerung ist derzeit nicht verfügbar.' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Mit KI überarbeiten/ })); });
    expect(screen.getByRole('alert')).toHaveTextContent('derzeit nicht verfügbar');
    expect((screen.getByLabelText('Prompt (bearbeitbar)') as HTMLTextAreaElement).value).toBe(original);
    expect(screen.queryByText(/mit KI überarbeitet/)).toBeNull();

    refineMock.mockResolvedValueOnce({ ok: true, text: 'NEUER PROMPT', model: 'eu-modell' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Mit KI überarbeiten/ })); });
    expect((screen.getByLabelText('Prompt (bearbeitbar)') as HTMLTextAreaElement).value).toBe(original);
    fireEvent.click(screen.getByRole('button', { name: 'Vorschlag übernehmen' }));
    expect((screen.getByLabelText('Prompt (bearbeitbar)') as HTMLTextAreaElement).value).toBe('NEUER PROMPT');
    expect(screen.getAllByText(/mit KI überarbeitet \(eu-modell\)/).length).toBeGreaterThan(0);
  });
});
