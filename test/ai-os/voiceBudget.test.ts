// Akquisitionskosten Sprach-Onboarding im AI-OS (AP-VOICE-BUDGET-01):
// Konfiguration fail-closed, feste Feldliste, Gateway-Regeln für Lesen und Kill-Switch.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AGENTS,
  authorizeAction,
  getToolAction,
  parseVoiceBudgetReport,
  voiceBudgetConfig,
  voiceBudgetError,
} from '../../packages/ai-os-core/src/index';

const ROOT = join(__dirname, '..', '..');
const env = (vars: Record<string, string>) => (n: string) => vars[n];

const REPORT = {
  ok: true,
  category: 'acquisition',
  configured: true,
  voice_enabled: true,
  kill_switch: { active: false, at: Date.UTC(2026, 11, 14, 8, 0, 0) },
  day: { date: '2026-12-14', sessions: 4, anonymous: 0, verified: 4, aborted: 1, refused: 2, released: 1, voice_minutes: 9.5, billed_minutes: 11, estimated_cost_eur: 0.81, reserved_cost_eur: 0.22, unreconciled_cost_eur: 0, cost_per_session_eur: 0.2, provider_billed_eur: null, budget_eur: 5, remaining_eur: 3.97, warn_level: 0 },
  month: { date: '2026-12', sessions: 40, anonymous: 0, verified: 40, aborted: 3, refused: 5, released: 2, voice_minutes: 120, billed_minutes: 131, estimated_cost_eur: 9.65, reserved_cost_eur: 0.22, unreconciled_cost_eur: 0.15, cost_per_session_eur: 0.24, provider_billed_eur: null, budget_eur: 100, remaining_eur: 90.13, warn_level: 0 },
  open_reservations_eur: 0.22,
  unreconciled: [{ id: 'a', day: '2026-12-10', month: '2026-12', tier: 'verified', seconds: 180, at: 1 }],
  cost_basis: { usd_per_minute: 0.08, usd_per_eur: 1.0855, note: 'Schätzung' },
  free_seconds: 0,
  verified_seconds: 600,
  not_tracked: ['Conversion zum Kauf', 'Kosten je gewonnenem Kunden'],
};

describe('voiceBudgetConfig', () => {
  it('ohne URL oder Token: nicht verbunden', () => {
    expect(voiceBudgetConfig(env({})).ok).toBe(false);
    expect(voiceBudgetConfig(env({ VVA_ONBOARDING_URL: 'https://w.example' })).ok).toBe(false);
    expect(voiceBudgetConfig(env({ VVA_VOICE_ADMIN_TOKEN: 't' })).ok).toBe(false);
  });

  it('nur https ohne Pfad, Abfrage oder Zugangsdaten', () => {
    for (const bad of ['http://w.example', 'https://w.example/voice', 'https://u:p@w.example', 'https://w.example?x=1', 'kein-url']) {
      expect(voiceBudgetConfig(env({ VVA_ONBOARDING_URL: bad, VVA_VOICE_ADMIN_TOKEN: 't' })).ok).toBe(false);
    }
    const ok = voiceBudgetConfig(env({ VVA_ONBOARDING_URL: 'https://vva.example.workers.dev/', VVA_VOICE_ADMIN_TOKEN: ' t ' }));
    expect(ok).toEqual({ ok: true, config: { baseUrl: 'https://vva.example.workers.dev', token: 't' } });
  });
});

describe('parseVoiceBudgetReport', () => {
  it('übernimmt nur die feste Feldliste', () => {
    const v = parseVoiceBudgetReport({ ...REPORT, secret_field: 'x', day: { ...REPORT.day, ip: '203.0.113.7' } });
    expect(v).not.toBeNull();
    const json = JSON.stringify(v);
    expect(json).not.toContain('secret_field');
    expect(json).not.toContain('203.0.113.7');
    expect(v!.day.estimatedCostEur).toBe(0.81);
    expect(v!.day.providerBilledEur).toBe(null);
    expect(v!.month.remainingEur).toBe(90.13);
    expect(v!.unreconciledCount).toBe(1);
    expect(v!.killSwitch).toEqual({ active: false, at: '2026-12-14T08:00:00.000Z' });
  });

  it('unerwartete Form → null', () => {
    expect(parseVoiceBudgetReport(null)).toBe(null);
    expect(parseVoiceBudgetReport({ ...REPORT, ok: false })).toBe(null);
    expect(parseVoiceBudgetReport({ ...REPORT, category: 'customer' })).toBe(null);
  });

  it('ungültige Zahlen werden nicht durchgereicht', () => {
    const v = parseVoiceBudgetReport({ ...REPORT, day: { ...REPORT.day, estimated_cost_eur: 'viel', sessions: Number.NaN } });
    expect(v!.day.estimatedCostEur).toBe(null);
    expect(v!.day.sessions).toBe(0);
  });

  it('Fehlermeldungen ohne Inhalte der Antwort', () => {
    expect(voiceBudgetError(401)).toContain('Admin-Token');
    expect(voiceBudgetError(503)).toContain('nicht erreichbar');
  });
});

describe('Gateway-Regeln', () => {
  it('Lesen: nur Operatoren, ohne Bestätigung', () => {
    expect(authorizeAction({ isOperator: false, aal: 'aal1' }, { actionId: 'cloudflare.voice_budget.read', confirmed: false }).allow).toBe(false);
    expect(authorizeAction({ isOperator: true, aal: 'aal1' }, { actionId: 'cloudflare.voice_budget.read', confirmed: false }).allow).toBe(true);
  });

  it('Kill-Switch: Schreibaktion mit AAL2 und ausdrücklicher Bestätigung, protokollpflichtig', () => {
    const action = getToolAction('cloudflare.voice_budget.kill');
    expect(action?.class).toBe('write');
    expect(action?.approval).toBe('confirm');
    const noMfa = authorizeAction({ isOperator: true, aal: 'aal1' }, { actionId: 'cloudflare.voice_budget.kill', confirmed: true });
    expect(noMfa.allow ? '' : noMfa.reason).toBe('mfa_required');
    const noConfirm = authorizeAction({ isOperator: true, aal: 'aal2' }, { actionId: 'cloudflare.voice_budget.kill', confirmed: false });
    expect(noConfirm.allow ? '' : noConfirm.reason).toBe('confirmation_required');
    const ok = authorizeAction({ isOperator: true, aal: 'aal2' }, { actionId: 'cloudflare.voice_budget.kill', confirmed: true });
    expect(ok.allow && ok.mustAudit).toBe(true);
  });

  it('kein Agent darf den Kill-Switch auslösen', () => {
    for (const a of AGENTS) expect(a.allowedActions.includes('cloudflare.voice_budget.kill')).toBe(false);
  });

  it('Function hält den Token serverseitig und meldet nicht verbundenen Kill als Fehlschlag', () => {
    const src = readFileSync(join(ROOT, 'supabase/functions/ai-os-control/ops.ts'), 'utf8');
    expect(src).toContain("voice_budget: { actionId: 'cloudflare.voice_budget.read'");
    expect(src).toContain("voice_budget_kill: { actionId: 'cloudflare.voice_budget.kill'");
    expect(src).toContain("'voice_not_configured'");
    expect(src).toContain("redirect: 'error'");
    const ui = readFileSync(join(ROOT, 'src/features/ai-os/sections/VoiceAcquisitionPanel.tsx'), 'utf8');
    expect(ui).not.toContain('VVA_VOICE_ADMIN_TOKEN');
    expect(ui).toContain('confirmed: true');
  });
});
