import { describe, expect, it } from 'vitest';
import {
  SYNC_MODES,
  clearsInput,
  resolveSyncIntent,
  syncModeAvailable,
} from '../../../src/components/governance-os/syncModes';
import { readSyncBuildDraft, syncBuildDraftState } from '../../../src/features/build-studio/entry';

describe('syncModes', () => {
  it('kennt genau Chat, Research, Agent, Build', () => {
    expect(SYNC_MODES.map((m) => m.id)).toEqual(['chat', 'research', 'agent', 'build']);
  });

  it('Research bleibt gesperrt, solange die Registry coming-soon sagt', () => {
    expect(syncModeAvailable('research')).toBe(false);
    expect(resolveSyncIntent('research', 'Wettbewerber in Köln', 4000)).toEqual({ type: 'blocked', reason: 'unavailable' });
  });

  it('Chat: leer und zu lang werden blockiert', () => {
    expect(resolveSyncIntent('chat', '   ', 4000)).toEqual({ type: 'blocked', reason: 'empty' });
    expect(resolveSyncIntent('chat', 'x'.repeat(11), 10)).toEqual({ type: 'blocked', reason: 'too-long' });
    expect(resolveSyncIntent('chat', ' Hallo ', 4000)).toEqual({ type: 'assistant', detail: { prompt: 'Hallo' } });
  });

  it('Agent gibt keinen Text weiter', () => {
    const intent = resolveSyncIntent('agent', 'Lösche alle Bots', 4000);
    expect(intent).toEqual({ type: 'open-actions' });
    expect(clearsInput(intent)).toBe(false);
  });

  it('Build navigiert nach /build mit Zustand statt URL-Parameter', () => {
    const intent = resolveSyncIntent('build', 'Website für Bäckerei', 4000);
    expect(intent).toEqual({
      type: 'navigate',
      to: '/build',
      state: { syncBuildDraft: { source: 'sync-composer', text: 'Website für Bäckerei' } },
    });
    expect(clearsInput(intent)).toBe(true);
  });

  it('readSyncBuildDraft lehnt fremde oder kaputte Zustände ab', () => {
    expect(readSyncBuildDraft(null)).toBeNull();
    expect(readSyncBuildDraft({ syncBuildDraft: { source: 'evil', text: 'x' } })).toBeNull();
    expect(readSyncBuildDraft({ syncBuildDraft: { source: 'sync-composer', text: 42 } })).toBeNull();
    expect(readSyncBuildDraft(syncBuildDraftState('  Shop  '))).toBe('Shop');
    expect(syncBuildDraftState('   ')).toBeNull();
  });
});
