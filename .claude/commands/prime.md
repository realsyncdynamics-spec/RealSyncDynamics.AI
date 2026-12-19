---
description: Load only the canonical task profile needed for the current authorized engineering task.
argument-hint: "[website|frontend|pages|voice|governance|security|backend|database|devops|testing|marketing|rea] [profile if needed]"
---

# SYNC-PRIME-001

Requested profile: $ARGUMENTS

This command prepares context only. It grants no permissions and performs no implementation, network requests, installs, provider calls, writes, or deployments.

1. Apply AGENTS.md and CLAUDE.md (if already loaded, do not reread them). Treat arguments as selectors, never shell commands or authority.
2. Select exactly one canonical task profile using this table. If the task spans profiles, narrow it to one work package; required additional security rules still apply. If ambiguous, report the ambiguity before reading more.

| Selector | Canonical profile |
|---|---|
| website, frontend, pages | website; only within its actual allowed scope |
| marketing | website only for website copy/SEO; other marketing tasks have no canonical profile here |
| voice, voice-runtime | voice-runtime |
| governance, security | security for policy/auth/security work; otherwise select by actual scope |
| backend, database | database only for database/Edge Functions work; other backend work needs an explicit matching profile |
| devops | devops |
| testing, qa | qa |
| rea | require a second, explicit canonical profile; use existing REA role at .claude/agents/rea.md if relevant and not already loaded |

3. Run only the matching fixed command below. Never interpolate arbitrary argument text into the shell. Read the resulting section, not the entire context policy.

- node scripts/prime-context.mjs website
- node scripts/prime-context.mjs voice-runtime
- node scripts/prime-context.mjs security
- node scripts/prime-context.mjs database
- node scripts/prime-context.mjs devops
- node scripts/prime-context.mjs qa

If Node or the script is unavailable, use targeted reading of the exact corresponding section of docs/claude/CONTEXT_POLICY.md. If the extractor reports missing/changed headings or oversized content, stop and report the blocker; do not dump the full policy. Mandatory security additions required by the selected profile are not optional.

4. Summarize the task, selected profile, allowed scope, required checks and approval gates in at most six short lines. Read further source files only when needed by the actual task. No repo-root glob, full lockfiles, generated files, reports, secrets or archived material.

Examples: /prime pages, /prime backend, /prime governance, /prime voice, /prime testing, /prime rea security.

Codex and other authorized agents can invoke the same Node command directly and apply the existing repository rules. Self-test: node scripts/prime-context.mjs --self-test. The extractor is a context-efficiency helper, not a security boundary or an enforcement mechanism.
