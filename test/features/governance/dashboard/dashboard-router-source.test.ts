import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const router = readFileSync('src/features/governance/dashboard/DashboardRouter.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const command = readFileSync('src/features/governance/dashboard/CommandCenterDashboard.tsx', 'utf8');

describe('DashboardRouter — gemeinsames App Studio mit Compliance-Details', () => {
  it('mountet CommandCenterDashboard auf der bestehenden View, nicht den Chat', () => {
    expect(router).toContain('CommandCenterDashboard');
    expect(command).toContain('ComplianceStatusView');
    expect(command).not.toMatch(/from ['\"][^'\"]*AgentOsPanel['\"]/);
    expect(command).not.toContain('<AgentOsPanel');
    expect(router).not.toContain('GovernanceAiWorkspace');
    expect(router).not.toMatch(/return\s+<GovernanceAiWorkspace/);
  });

  it('rendert dasselbe geschützte App Studio unter beiden Adressen', () => {
    const route = (path: string) => app.split('\n').find((line) => line.includes('path="' + path + '"'));
    const dashboard = route('/app/dashboard');
    const studio = route('/app/studio');
    expect(dashboard).toContain('<AppGate><GovernanceBrowserShell><DashboardRouter');
    expect(studio?.replace('/app/studio', '/app/dashboard')).toBe(dashboard);
    expect(command.match(/<UnifiedEinklangWorkspace\b/g)).toHaveLength(1);
    expect(command.indexOf('<UnifiedEinklangWorkspace')).toBeLessThan(command.indexOf('data-testid="dashboard-setup-details"'));
    expect(command).toContain('data-testid="dashboard-details"');
  });

  it('legt den Chat unter /app/assistant, nicht als Dashboard-Default', () => {
    const line = app.split('\n').find((text) => text.includes('path="/app/assistant"'));
    expect(line, '/app/assistant fehlt').toBeDefined();
    expect(line).toContain('<AppGate>');
    expect(line).toContain('GovernanceAiRoute');
  });

  it('uses the existing bot entitlement before mounting the calendar query view', () => {
    const start = command.indexOf("if (searchParams.get('view') === 'calendar')");
    expect(start).toBeGreaterThan(-1);
    const branch = command.slice(start, command.indexOf('  return (', start));
    expect(branch).toContain("requirementForPath('/app/bots')");
    expect(branch).toContain('!tenantLoading && entitlements && requirement && decideAccess(requirement, hasFeature).allowed');
    expect(branch).toContain('if (allowed && activeTenantId) return <DashboardCalendarView');
    expect(branch).toContain('dashboard-calendar-unavailable');
  });
});
