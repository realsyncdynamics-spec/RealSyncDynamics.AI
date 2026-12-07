import { describe, expect, it } from 'vitest';
import {
  INITIAL_SYNC_TABS,
  MAX_REMOTE_TABS,
  activeRemoteTab,
  parseRemoteUrl,
  syncTabsReducer,
  type SyncTabsState,
} from '../../../src/features/sync-browser/tabs/syncTabs';
import {
  buildAgentWorkspaceContext,
  type ProductContext,
} from '../../../src/features/sync-browser/context/agentContext';

function open(state: SyncTabsState, url: string): SyncTabsState {
  return syncTabsReducer(state, { type: 'open_remote', url });
}

describe('syncTabsReducer', () => {
  it('startet im Produkt-Tab ohne externe Tabs', () => {
    expect(INITIAL_SYNC_TABS.active).toEqual({ kind: 'product' });
    expect(INITIAL_SYNC_TABS.remoteTabs).toHaveLength(0);
  });

  it('öffnet einen externen Tab als eigene Sitzung ohne SYNC-Zugriff', () => {
    const s = open(INITIAL_SYNC_TABS, 'https://example.com/pfad');
    const tab = activeRemoteTab(s);
    expect(tab).not.toBeNull();
    expect(tab?.host).toBe('example.com');
    expect(tab?.sessionNumber).toBe(1);
    expect(tab?.browserState).toBe('not_connected');
    expect(tab?.agentAccess).toEqual({ kind: 'none' });
  });

  it('vergibt getrennte Sitzungen und nummeriert nie doppelt', () => {
    let s = open(INITIAL_SYNC_TABS, 'https://a.example');
    s = open(s, 'https://b.example');
    s = syncTabsReducer(s, { type: 'close_remote', id: 'remote-1' });
    s = open(s, 'https://c.example');
    expect(s.remoteTabs.map((t) => t.sessionNumber)).toEqual([2, 3]);
    expect(new Set(s.remoteTabs.map((t) => t.id)).size).toBe(2);
    // Jede Sitzung trägt ihren eigenen Zugriff; keiner ist erweitert.
    expect(s.remoteTabs.every((t) => t.agentAccess.kind === 'none')).toBe(true);
  });

  it('verwirft Nicht-http(s)-Adressen', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'example.com', '']) {
      expect(open(INITIAL_SYNC_TABS, url)).toBe(INITIAL_SYNC_TABS);
      expect(parseRemoteUrl(url)).toBeNull();
    }
  });

  it(`begrenzt auf ${MAX_REMOTE_TABS} externe Tabs`, () => {
    let s = INITIAL_SYNC_TABS;
    for (let i = 0; i < MAX_REMOTE_TABS + 2; i += 1) s = open(s, `https://s${i}.example`);
    expect(s.remoteTabs).toHaveLength(MAX_REMOTE_TABS);
  });

  it('wechselt zwischen Produkt- und externem Tab, ohne Tabs zu verlieren', () => {
    let s = open(INITIAL_SYNC_TABS, 'https://example.com');
    s = syncTabsReducer(s, { type: 'activate_product' });
    expect(s.active).toEqual({ kind: 'product' });
    expect(s.remoteTabs).toHaveLength(1);
    s = syncTabsReducer(s, { type: 'activate_remote', id: 'remote-1' });
    expect(activeRemoteTab(s)?.id).toBe('remote-1');
  });

  it('ignoriert unbekannte Tab-IDs', () => {
    const s = open(INITIAL_SYNC_TABS, 'https://example.com');
    expect(syncTabsReducer(s, { type: 'activate_remote', id: 'remote-99' })).toBe(s);
    expect(syncTabsReducer(s, { type: 'close_remote', id: 'remote-99' })).toBe(s);
  });

  it('kehrt beim Schließen des aktiven Tabs zum Produkt-Tab zurück', () => {
    let s = open(INITIAL_SYNC_TABS, 'https://a.example');
    s = open(s, 'https://b.example');
    s = syncTabsReducer(s, { type: 'close_remote', id: 'remote-2' });
    expect(s.active).toEqual({ kind: 'product' });
  });
});

describe('buildAgentWorkspaceContext', () => {
  const pagesContext: ProductContext = {
    product: 'pages',
    route: '/app/pages',
    objectType: 'landingpage',
    objectId: 'lp-1',
    objectVersion: '7',
    readableFields: ['headline', 'offer'],
    actions: [{ id: 'pages.set_offer', label: 'Aktion setzen' }],
  };
  const contexts = new Map<string, ProductContext>([['/app/pages', pagesContext]]);

  it('liefert für einen aktiven externen Tab weder Adresse noch Inhalt', () => {
    const s = open(INITIAL_SYNC_TABS, 'https://bank.example/konto?iban=DE00');
    const ctx = buildAgentWorkspaceContext(s, '/app/pages', contexts);
    expect(ctx).toEqual({ kind: 'remote', agentAccess: 'none' });
    expect(JSON.stringify(ctx)).not.toContain('bank.example');
  });

  it('liefert nur den Kontext der aktuellen Produktroute', () => {
    expect(buildAgentWorkspaceContext(INITIAL_SYNC_TABS, '/app/pages', contexts)).toEqual({
      kind: 'product',
      context: pagesContext,
    });
    expect(buildAgentWorkspaceContext(INITIAL_SYNC_TABS, '/app/voice', contexts)).toEqual({
      kind: 'product',
      context: null,
    });
  });

  it('übernimmt keinen Kontext, dessen Route nicht zur aktuellen passt', () => {
    const wrong = new Map<string, ProductContext>([['/app/voice', pagesContext]]);
    expect(buildAgentWorkspaceContext(INITIAL_SYNC_TABS, '/app/voice', wrong)).toEqual({
      kind: 'product',
      context: null,
    });
  });

  it('lässt externe Tabs auch bei aktivem Produkt-Tab außen vor', () => {
    let s = open(INITIAL_SYNC_TABS, 'https://mail.example');
    s = syncTabsReducer(s, { type: 'activate_product' });
    const ctx = buildAgentWorkspaceContext(s, '/app/pages', contexts);
    expect(JSON.stringify(ctx)).not.toContain('mail.example');
  });
});
