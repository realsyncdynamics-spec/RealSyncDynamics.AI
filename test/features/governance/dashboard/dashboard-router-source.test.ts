import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const router = readFileSync('src/features/governance/dashboard/DashboardRouter.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const command = readFileSync('src/features/governance/dashboard/CommandCenterDashboard.tsx', 'utf8');

describe('DashboardRouter — Compliance-Status ist Default', () => {
  it('mountet CommandCenterDashboard auf der bestehenden View, nicht den Chat', () => {
    expect(router).toContain('CommandCenterDashboard');
    expect(command).toContain('ComplianceStatusView');
    expect(command).not.toMatch(/from ['\"][^'\"]*AgentOsPanel['\"]/);
    expect(command).not.toContain('<AgentOsPanel');
    expect(router).not.toContain('GovernanceAiWorkspace');
    expect(router).not.toMatch(/return\s+<GovernanceAiWorkspace/);
  });

  it('hält die neue Startfläche und die bisherige Governance-Übersicht hinter AppGate', () => {
    const home = app.split('\n').find((text) => text.includes('path="/app/dashboard"'));
    const governance = app.split('\n').find((text) => text.includes('path="/governance/dashboard"'));
    expect(home).toContain('<AppGate><WorkspaceHome /></AppGate>');
    expect(governance).toContain('<AppGate><GovernanceBrowserShell><DashboardRouter /></GovernanceBrowserShell></AppGate>');
  });

  it('legt den Chat unter /app/assistant, nicht als Dashboard-Default', () => {
    const line = app.split('\n').find((text) => text.includes('path="/app/assistant"'));
    expect(line, '/app/assistant fehlt').toBeDefined();
    expect(line).toContain('<AppGate>');
    expect(line).toContain('GovernanceAiRoute');
  });
});
