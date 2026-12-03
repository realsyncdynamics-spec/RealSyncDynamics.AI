/**
 * M1 CP-04 — Akteur im Agenten-Prüfpfad nur aus dem verifizierten JWT.
 *
 * `enterprise-ai-os-agents-run` schreibt `actor` in `enterprise_agent_runs`
 * und in die Audit-Events der Agenten. Vorher kam der Wert aus `body.actor`
 * (Default 'system') — ein Mitglied konnte Läufe damit einem beliebigen
 * Akteur zuschreiben. AGENTS.md: Rechte/Identität nie aus dem Request-Body.
 *
 * Deno-Quelle ausserhalb des tsc-Projekts → Vertrag über den Quelltext
 * (gleiches Muster wie agent-runs-metering.test.ts). Kommentare werden vor
 * der Prüfung entfernt, damit Erläuterungen den Negativnachweis nicht stören.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../..');
const raw = readFileSync(
  resolve(ROOT, 'supabase/functions/enterprise-ai-os-agents-run/index.ts'),
  'utf8',
);
// Block- und Zeilenkommentare entfernen (keine URLs mit // im Code dieser Datei).
const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('enterprise-ai-os-agents-run: actor aus JWT (CP-04)', () => {
  it('liest actor nicht aus dem Request-Body', () => {
    expect(code).not.toMatch(/body\.actor/);
    expect(code).not.toMatch(/\bactor\s*:\s*body\b/);
    expect(code).not.toMatch(/\[\s*['"]actor['"]\s*\]/);
  });

  it('kennt im Wire-Format keinen actor mehr', () => {
    const iface = code.match(/interface AgentRunRequest \{([\s\S]*?)\}/);
    expect(iface, 'AgentRunRequest muss existieren').toBeTruthy();
    expect(iface![1]).not.toMatch(/\bactor\b/);
  });

  it("hat keinen Default 'system' als Akteur", () => {
    expect(code).not.toMatch(/actor\s*=\s*['"]system['"]/);
  });

  it('setzt actor aus der verifizierten Nutzer-ID nach requireAuthAndTenant', () => {
    const authIdx = code.indexOf('requireAuthAndTenant(');
    const actorIdx = code.search(/const actor\s*=\s*auth\.user\.id\b/);
    expect(authIdx).toBeGreaterThan(-1);
    expect(actorIdx).toBeGreaterThan(authIdx);
    // Der verifizierte Wert wird an executeAgent übergeben.
    expect(code).toMatch(/executeAgent\(\s*\{[^}]*\},\s*tenantId,\s*actor,\s*auth\.admin/);
  });
});
