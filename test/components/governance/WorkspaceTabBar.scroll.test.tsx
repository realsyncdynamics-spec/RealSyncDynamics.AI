import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WorkspaceTabBar } from '../../../src/components/governance-os/WorkspaceTabBar';
import { INITIAL_SYNC_TABS } from '../../../src/features/sync-browser/tabs/syncTabs';
import type { WorkspaceTabsState } from '../../../src/components/governance-os/workspaceTabs';

function state(activeId: string): WorkspaceTabsState {
  return {
    tabs: [
      { id: 'governance_os', programId: 'governance_os', route: '/app/dashboard', title: 'Governance OS', openedAt: 1 },
      { id: 'voice', programId: 'voice', route: '/app/voice', title: 'Voice', openedAt: 2 },
    ],
    activeId,
    storageKey: null,
    evictedTitle: null,
  };
}

function bar(activeId: string) {
  return (
    <MemoryRouter initialEntries={['/app/voice']}>
      <WorkspaceTabBar
        workspace={state(activeId)}
        remote={INITIAL_SYNC_TABS}
        onActivateProgram={() => {}}
        onCloseProgram={() => {}}
        onActivateCurrentView={() => {}}
        onActivateRemote={() => {}}
        onCloseRemote={() => {}}
      />
    </MemoryRouter>
  );
}

describe('WorkspaceTabBar — ausgewählter Tab bleibt sichtbar (375 px)', () => {
  const original = Element.prototype.scrollIntoView;
  afterEach(() => {
    Element.prototype.scrollIntoView = original;
  });

  it('scrollt den ausgewählten Tab beim Wechsel in den sichtbaren Bereich', () => {
    const calls: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      calls.push(this);
    });
    const { rerender } = render(bar('voice'));
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.at(-1)?.textContent).toContain('Voice');

    rerender(bar('governance_os'));
    expect(calls.at(-1)?.textContent).toContain('Governance OS');
  });
});
