import { describe, expect, it } from 'vitest';
import { areaFor, buildRecord, prFromSubject, toMarkdown } from '../../scripts/release/release-record.mjs';

describe('release-record', () => {
  it('liest die PR-Nummer nur am Ende der Squash-Betreffzeile', () => {
    expect(prFromSubject('feat(siteos): KI-Bild (#2558)')).toBe(2558);
    expect(prFromSubject('fix: siehe #12 im Text')).toBeNull();
    expect(prFromSubject('')).toBeNull();
  });

  it('ordnet Pfade dem ersten passenden Bereich zu', () => {
    expect(areaFor('supabase/migrations/2026_x.sql')).toBe('Datenbank-Migration');
    expect(areaFor('supabase/functions/ai-gateway/index.ts')).toBe('Edge Functions');
    expect(areaFor('src/pages/Security.tsx')).toBe('Web-App / Website');
    expect(areaFor('README.md')).toBe('Sonstiges');
  });

  it('behauptet keinen Live-Stand und rät nichts ohne Repo-Kontext', () => {
    const r = buildRecord({
      sha: 'a'.repeat(40),
      committedAt: '2026-12-07T08:00:00Z',
      subject: 'chore: ohne PR',
      files: ['src/a.ts'],
      env: { RECORD_CREATED_AT: '2026-12-07T09:00:00Z' },
      attachments: [],
    });
    expect(r.deployment_confirmed).toBe(false);
    expect(r.pull_request).toBeNull();
    expect(r.commit.url).toBeNull();
    expect(r.workflow_run).toBeNull();
    expect(toMarkdown(r)).toContain('nicht durch diesen Nachweis belegt');
  });

  it('baut Links aus dem GitHub-Kontext', () => {
    const r = buildRecord({
      sha: 'b'.repeat(40),
      committedAt: '2026-12-07T08:00:00Z',
      subject: 'feat: x (#7)',
      files: [],
      env: { GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '42', RECORD_CREATED_AT: 't' },
      attachments: [{ name: 'sbom.cdx.json', sha256: 'c'.repeat(64) }],
    });
    expect(r.pull_request).toEqual({ number: 7, url: 'https://github.com/o/r/pull/7' });
    expect(r.workflow_run).toBe('https://github.com/o/r/actions/runs/42');
    expect(toMarkdown(r)).toContain('`sbom.cdx.json`');
  });
});
