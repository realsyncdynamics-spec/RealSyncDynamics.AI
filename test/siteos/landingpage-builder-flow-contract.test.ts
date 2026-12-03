// AP-L1 — Quelltext-Vertrag für den Landingpage-Builder-Ablauf
// (/build → Blueprint → Preview → publish-production).
//
// Grenze wie in den übrigen siteos-Contract-Tests: Die Handler sind Deno-Code
// (jsr-Imports) und lassen sich in Vitest nicht laden. Geprüft wird daher die
// Reihenfolge der Abbruchbedingungen im Quelltext. Ein Lauf gegen eine echte
// Umgebung ist davon getrennt und steht im Testplan (AP-L1) als offener Punkt.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const preview = read('supabase/functions/siteos/handlers/publish-preview.ts');
const production = read('supabase/functions/siteos/handlers/publish-production.ts');
const builder = read('supabase/functions/siteos/handlers/builder.ts');

describe('AP-L1 / Preview verlangt Bestätigung, Rolle und Artefakt-Treue in dieser Reihenfolge', () => {
  it('Preview ohne confirm_preview_deploy wird vor jeder Auth-Prüfung abgewiesen', () => {
    const confirm = preview.indexOf('body.confirm_preview_deploy !== true');
    const bearer = preview.indexOf("authHeader?.startsWith('Bearer ')");
    expect(confirm).toBeGreaterThanOrEqual(0);
    expect(bearer).toBeGreaterThan(confirm);
  });

  it('Preview prüft die Rolle owner/admin, bevor ein Artefakt gebaut oder deployt wird', () => {
    const roleCheck = preview.indexOf('PREVIEW_ROLES.has(member.role)');
    const artifactCheck = preview.indexOf('artifact.artifactSha256 !== evaluation.artifact_sha256');
    const deploy = preview.indexOf('deployPagesPreview(');
    expect(roleCheck).toBeGreaterThanOrEqual(0);
    expect(artifactCheck).toBeGreaterThan(roleCheck);
    expect(deploy).toBeGreaterThan(artifactCheck);
  });

  it('Preview erzeugt nur Branches mit dem Präfix preview- und nie Production', () => {
    const transport = read('supabase/functions/siteos/cloudflare-pages.ts');
    expect(preview).not.toContain("environment: 'production'");
    expect(transport).toContain('const branch = `preview-${args.artifactSha256.slice(0, 12)}`');
    expect(production).toContain("lastPreview.branch.startsWith('preview-')");
  });
});

describe('AP-L1 / Production-Abbruchbedingungen in fester Reihenfolge', () => {
  it('Bestätigungsflags werden vor der Cloudflare-Konfiguration geprüft', () => {
    const flags = production.indexOf('body.confirm_preview !== true || body.confirm_go !== true');
    const cfConfig = production.indexOf("'CLOUDFLARE_NOT_CONFIGURED'");
    expect(flags).toBeGreaterThanOrEqual(0);
    expect(cfConfig).toBeGreaterThan(flags);
  });

  it('Rollenprüfung (owner/admin) erfolgt vor Blueprint- und Projektprüfung', () => {
    const role = production.indexOf('PUBLISHER_ROLES.has(member.role)');
    const blueprintNotFound = production.indexOf("'NOT_FOUND', 'blueprint not found");
    const projectRequired = production.indexOf("'PROJECT_REQUIRED'");
    expect(role).toBeGreaterThanOrEqual(0);
    expect(blueprintNotFound).toBeGreaterThan(role);
    expect(projectRequired).toBeGreaterThan(blueprintNotFound);
  });

  it('Ohne gebundenes Projekt oder ohne Preview wird PREVIEW_REQUIRED geliefert, nie ein Deploy', () => {
    const previewRequired = production.indexOf("'PREVIEW_REQUIRED'");
    const deployCall = production.indexOf('deployPagesProduction(');
    expect(previewRequired).toBeGreaterThanOrEqual(0);
    expect(deployCall).toBeGreaterThan(previewRequired);
  });

  it('Mandantenabgrenzung: Blueprint und Projekt werden mit tenant_id gefiltert', () => {
    expect(production).toContain(".eq('tenant_id', tenantId)");
    expect(production).toContain("NOT_FOUND', 'blueprint not found for this tenant'");
    expect(production).toContain("'PROJECT_NOT_FOUND'");
  });
});

describe('AP-L1 / Builder schreibt nur nach Mitgliedschafts- und Rollenprüfung', () => {
  it('builder.ts prüft die Mitgliedschaft, bevor Blueprint-Versionen gespeichert werden', () => {
    const member = builder.indexOf("from('memberships').select('role')");
    const canEdit = builder.indexOf('canEditSite(member.role)');
    expect(member).toBeGreaterThanOrEqual(0);
    expect(canEdit).toBeGreaterThan(member);
  });
});
