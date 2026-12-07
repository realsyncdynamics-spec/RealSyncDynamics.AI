import { describe, expect, it } from 'vitest';
import {
  INITIAL_WORKSPACE_TABS,
  MAX_WORKSPACE_TABS,
  loadTabs,
  neighbourAfterClose,
  parseStoredTabs,
  saveTabs,
  serializeTabs,
  storageKeyFor,
  workspaceTabsReducer,
  type WorkspaceTabsState,
} from '../../../src/components/governance-os/workspaceTabs';

const PROGRAM_ROUTES = [
  '/app/voice',
  '/app/compliance',
  '/app/provenance',
  '/app/workflows',
  '/app/keys',
  '/operations',
  '/finance',
  '/kodee',
  '/app/siteos',
];

function visit(state: WorkspaceTabsState, pathname: string, now: number): WorkspaceTabsState {
  return workspaceTabsReducer(state, { type: 'visit', pathname, now });
}

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

describe('workspaceTabs — Reducer', () => {
  it('öffnet einen Tab je Programm und aktiviert einen offenen Tab erneut', () => {
    let s = visit(INITIAL_WORKSPACE_TABS, '/app/voice', 1);
    s = visit(s, '/app/compliance', 2);
    expect(s.tabs.map((t) => t.programId)).toEqual(['voice', 'compliance']);
    expect(s.activeId).toBe('program-compliance');
    s = visit(s, '/app/voice', 3);
    expect(s.tabs).toHaveLength(2);
    expect(s.activeId).toBe('program-voice');
  });

  it('übernimmt den Titel aus dem Programmregister', () => {
    const s = visit(INITIAL_WORKSPACE_TABS, '/app/voice', 1);
    expect(s.tabs[0]?.title).toBe('Voice & KI-Bots');
  });

  it('ändert bei Navigation im Programm nur dessen Route, ohne Suchparameter', () => {
    let s = visit(INITIAL_WORKSPACE_TABS, '/app/voice', 1);
    s = visit(s, '/app/compliance', 2);
    s = visit(s, '/app/voice/einstellungen?x=1#a', 3);
    expect(s.tabs.find((t) => t.programId === 'voice')?.route).toBe('/app/voice/einstellungen');
    expect(s.tabs.find((t) => t.programId === 'compliance')?.route).toBe('/app/compliance');
    expect(s.tabs.find((t) => t.programId === 'voice')?.openedAt).toBe(1);
  });

  it('lässt Tabs bei Routen außerhalb der Programme unverändert', () => {
    let s = visit(INITIAL_WORKSPACE_TABS, '/app/voice', 1);
    s = visit(s, '/app/settings', 2);
    expect(s.tabs).toHaveLength(1);
    expect(s.activeId).toBeNull();
  });

  it(`begrenzt auf ${MAX_WORKSPACE_TABS} Tabs und schließt den ältesten inaktiven`, () => {
    let s = INITIAL_WORKSPACE_TABS;
    PROGRAM_ROUTES.forEach((route, i) => {
      s = visit(s, route, i + 1);
    });
    expect(s.tabs).toHaveLength(MAX_WORKSPACE_TABS);
    expect(s.tabs.some((t) => t.programId === 'voice')).toBe(false);
    expect(s.evictedTitle).toBe('Voice & KI-Bots');
    expect(s.activeId).toBe('program-pages');
    s = workspaceTabsReducer(s, { type: 'dismiss_notice' });
    expect(s.evictedTitle).toBeNull();
  });

  it('schließt Tabs und ignoriert unbekannte IDs', () => {
    let s = visit(INITIAL_WORKSPACE_TABS, '/app/voice', 1);
    s = visit(s, '/app/compliance', 2);
    expect(workspaceTabsReducer(s, { type: 'close', id: 'nope' })).toBe(s);
    s = workspaceTabsReducer(s, { type: 'close', id: 'program-compliance' });
    expect(s.tabs.map((t) => t.programId)).toEqual(['voice']);
    expect(s.activeId).toBeNull();
  });

  it('wählt nach dem Schließen den rechten, sonst den linken Nachbarn', () => {
    let s = visit(INITIAL_WORKSPACE_TABS, '/app/voice', 1);
    s = visit(s, '/app/compliance', 2);
    s = visit(s, '/app/workflows', 3);
    expect(neighbourAfterClose(s.tabs, 'program-compliance')?.programId).toBe('workflow');
    expect(neighbourAfterClose(s.tabs, 'program-workflow')?.programId).toBe('compliance');
    expect(neighbourAfterClose([s.tabs[0]!], 'program-voice')).toBeNull();
  });

  it('ersetzt beim Laden die Liste vollständig (Mandantenwechsel)', () => {
    let s = visit(INITIAL_WORKSPACE_TABS, '/app/voice', 1);
    s = workspaceTabsReducer(s, { type: 'hydrate', storageKey: 'k-b', tabs: [] });
    expect(s.tabs).toEqual([]);
    expect(s.storageKey).toBe('k-b');
  });
});

describe('workspaceTabs — Speicherung', () => {
  it('braucht Nutzer und Mandant für einen Schlüssel', () => {
    expect(storageKeyFor('u', 't')).toBe('realsync.workspaceTabs.v1:u:t');
    expect(storageKeyFor('u', null)).toBeNull();
    expect(storageKeyFor(null, 't')).toBeNull();
  });

  it('speichert nur Programm, Pfad und Zeitpunkt und stellt sie wieder her', () => {
    let s = visit(INITIAL_WORKSPACE_TABS, '/app/voice/x', 1);
    s = visit(s, '/app/compliance', 2);
    const storage = memoryStorage();
    saveTabs(storage, 'k', s.tabs);
    expect(JSON.parse(storage.data.get('k')!)).toEqual([
      { programId: 'voice', route: '/app/voice/x', openedAt: 1 },
      { programId: 'compliance', route: '/app/compliance', openedAt: 2 },
    ]);
    expect(loadTabs(storage, 'k')).toEqual(s.tabs);
  });

  it('trennt Mandanten', () => {
    const storage = memoryStorage();
    const s = visit(INITIAL_WORKSPACE_TABS, '/app/voice', 1);
    saveTabs(storage, storageKeyFor('u', 'a'), s.tabs);
    expect(loadTabs(storage, storageKeyFor('u', 'b'))).toEqual([]);
    expect(loadTabs(storage, storageKeyFor('u', 'a'))).toHaveLength(1);
  });

  it('verwirft kaputten oder manipulierten Inhalt', () => {
    expect(parseStoredTabs('{kaputt')).toEqual([]);
    expect(parseStoredTabs('{"a":1}')).toEqual([]);
    expect(
      parseStoredTabs(
        JSON.stringify([
          { programId: 'voice', route: '//evil.example/app/voice', openedAt: 1 },
          { programId: 'voice', route: '/app/compliance', openedAt: 1 },
          { programId: 'unbekannt', route: '/app/voice', openedAt: 1 },
          { programId: 'voice', route: '/app/voice', openedAt: 'x' },
          { programId: 'voice', route: '/app/voice', openedAt: 1, title: '<img onerror>' },
          { programId: 'voice', route: '/app/voice', openedAt: 2 },
        ]),
      ),
    ).toEqual([{ id: 'program-voice', programId: 'voice', route: '/app/voice', title: 'Voice & KI-Bots', openedAt: 1 }]);
  });

  it('übersteht einen gesperrten Speicher', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadTabs(throwing, 'k')).toEqual([]);
    expect(() => saveTabs(throwing, 'k', [])).not.toThrow();
    expect(serializeTabs([])).toBe('[]');
  });
});
