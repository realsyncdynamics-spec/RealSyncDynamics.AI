#!/usr/bin/env node
/**
 * Release-Nachweis eines Produktionsstands (Produkthaftung ab 09.12.2026).
 *
 * Schreibt für den aktuellen Commit auf `main` einen maschinenlesbaren
 * Nachweis (`release-record.json`) und eine lesbare Fassung
 * (`release-record.md`): Commit, Zeitpunkt, PR, geänderte Bereiche und die
 * SHA-256-Prüfsummen beigelegter Dateien (SBOM, Audit-Bericht).
 *
 * Kein Netzwerk, keine Abhängigkeiten, keine Secrets. Was der Nachweis nicht
 * weiß, steht als `null` drin, nicht geraten. Insbesondere belegt er NICHT,
 * dass dieser Stand live ging: Das Frontend liefert heute die
 * Cloudflare-Git-Integration bei jedem Push auf `main` aus (siehe
 * docs/release/produkthaftung-release-prozess.md, Abschnitt 4).
 *
 * Aufruf:
 *   node scripts/release/release-record.mjs --out <dir> [--attach <datei> ...]
 */

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** Bereiche, nach denen geänderte Dateien gruppiert werden (erster Treffer gilt). */
export const AREAS = [
  ['supabase/migrations/', 'Datenbank-Migration'],
  ['supabase/functions/', 'Edge Functions'],
  ['apps/agent-runtime/', 'Agent-/Voice-Runtime'],
  ['packages/siteos-core/', 'SiteOS (SYNC Pages)'],
  ['shared/', 'Gemeinsame SSoT (Preise, Modelle)'],
  ['src/', 'Web-App / Website'],
  ['public/', 'Web-App / Website'],
  ['.github/', 'CI/CD'],
  ['docs/', 'Dokumentation'],
];

export function areaFor(path) {
  for (const [prefix, area] of AREAS) if (path.startsWith(prefix)) return area;
  return 'Sonstiges';
}

/** PR-Nummer aus einer Squash-Merge-Betreffzeile wie „feat: … (#2558)". */
export function prFromSubject(subject) {
  const m = /\(#(\d+)\)\s*$/.exec(subject ?? '');
  return m ? Number(m[1]) : null;
}

export function groupByArea(files) {
  const out = {};
  for (const f of files) (out[areaFor(f)] ??= []).push(f);
  return out;
}

export function buildRecord({ sha, committedAt, subject, files, env, attachments }) {
  const repo = env.GITHUB_REPOSITORY ?? null;
  const server = env.GITHUB_SERVER_URL ?? 'https://github.com';
  const pr = prFromSubject(subject);
  return {
    schema: 'realsync.release-record/v1',
    created_at: env.RECORD_CREATED_AT ?? new Date().toISOString(),
    commit: {
      sha,
      committed_at: committedAt,
      subject,
      url: repo ? `${server}/${repo}/commit/${sha}` : null,
      checks_url: repo ? `${server}/${repo}/commit/${sha}/checks` : null,
    },
    pull_request: pr === null ? null : { number: pr, url: repo ? `${server}/${repo}/pull/${pr}` : null },
    workflow_run: env.GITHUB_RUN_ID && repo ? `${server}/${repo}/actions/runs/${env.GITHUB_RUN_ID}` : null,
    changed_areas: groupByArea(files),
    attachments,
    // Bewusst explizit: der Nachweis behauptet keinen Live-Stand.
    deployment_confirmed: false,
  };
}

export function toMarkdown(r) {
  const lines = [
    `# Produktionsstand ${r.commit.sha.slice(0, 7)}`,
    '',
    `- Commit: \`${r.commit.sha}\` (${r.commit.committed_at})`,
    `- Betreff: ${r.commit.subject}`,
    `- PR: ${r.pull_request ? `#${r.pull_request.number}` : 'nicht erkennbar'}`,
    `- Checks: ${r.commit.checks_url ?? 'n/a'}`,
    `- Nachweis erzeugt: ${r.created_at}`,
    '- Live-Auslieferung: nicht durch diesen Nachweis belegt',
    '',
    '## Geänderte Bereiche',
    '',
  ];
  for (const [area, files] of Object.entries(r.changed_areas)) {
    lines.push(`- ${area}: ${files.length} Datei(en)`);
  }
  if (r.attachments.length) {
    lines.push('', '## Anlagen (SHA-256)', '');
    for (const a of r.attachments) lines.push(`- \`${a.name}\`: \`${a.sha256}\``);
  }
  return lines.join('\n') + '\n';
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function parseArgs(argv) {
  const out = { out: 'release-record', attach: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') out.out = argv[++i];
    else if (argv[i] === '--attach') out.attach.push(argv[++i]);
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const sha = git('rev-parse', 'HEAD');
  const committedAt = git('show', '-s', '--format=%cI', sha);
  const subject = git('show', '-s', '--format=%s', sha);
  // Erster Commit hat keinen Elternteil; dann alle Dateien des Commits.
  let files;
  try {
    files = git('diff', '--name-only', `${sha}^`, sha).split('\n').filter(Boolean);
  } catch {
    files = git('show', '--name-only', '--format=', sha).split('\n').filter(Boolean);
  }
  const attachments = args.attach.map((p) => ({
    name: basename(p),
    sha256: createHash('sha256').update(readFileSync(p)).digest('hex'),
  }));
  const record = buildRecord({ sha, committedAt, subject, files, env: process.env, attachments });
  mkdirSync(args.out, { recursive: true });
  writeFileSync(join(args.out, 'release-record.json'), JSON.stringify(record, null, 2) + '\n');
  writeFileSync(join(args.out, 'release-record.md'), toMarkdown(record));
  console.log(`release-record: ${sha.slice(0, 7)} → ${args.out}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
