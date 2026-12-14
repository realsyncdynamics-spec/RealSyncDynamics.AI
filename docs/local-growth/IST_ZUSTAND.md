# SYNC Local Growth Engine — verifizierter Ist-Zustand

Stand 14.12.2026, geprüft auf Branch `claude/sync-local-growth-engine` (Basis `74229fd`, shallow clone).
Nur lesend ermittelt per `rg`/`grep`; „vorhanden“ heißt: Code im Repo, nicht produktiv verifiziert.

| Baustein | Befund | Beleg | Nutzung für Local Growth |
|---|---|---|---|
| Website-Builder (SiteOS) | vorhanden; Puck-Editor | `src/App.tsx` Route `/builder/:slug` → `AppBuilderWorkspacePage`, `/builder/:slug/code`; `packages/siteos-core/` | Microsite Factory = SiteOS-Blueprint, kein zweiter Editor |
| Preisrechner-Baustein | vorhanden (preview) | `packages/siteos-core/src/blueprint/price-calculator.ts`, Registry `sync-pages-price-calculator` | Angebotsrechner/Preisindikator der Microsites |
| Anfragen-Eingang | Code vorhanden, **Migration nicht angewendet**, Function nicht deployt | `supabase/migrations/20261207150500_site_inbox.sql`, `supabase/functions/site-inbox/index.ts`, UI `/app/anfragen` | Lead Engine (Leads = `site_inquiries`), Löschfrist 180 Tage bereits modelliert |
| Freigaben SYNC Agent | Migration vorbereitet, **nicht angewendet** | `supabase/migrations/20261207150000_sync_action_approvals.sql` | Approval Gates (Veröffentlichen, Kontaktaufnahme) |
| CRM `/app/crm` | **nicht vorhanden** (keine Route in `src/App.tsx`) | — | Partner-CRM fehlt; nächstliegend: `src/features/outreach/OutreachView.tsx` (Route `/outreach`) |
| SEO-Dashboard | vorhanden | `/app/seo-marketing-dashboard`, `supabase/functions/seo-dashboard-data`, `calculate-seo-metrics` | Basis für Monitoring (GSC-Anbindung prüfen) |
| Markt-/Crawler-Funktionen | `market-scanner` (Branchen-Recherche, Vault-Token), `bulk-scan`, `website-*-agent` | `supabase/functions/market-scanner/index.ts` | Muster für serverseitige Provider-Jobs |
| Keyword-/SERP-Provider | **nicht vorhanden** (kein DataForSEO/GSC-Keyword-Code) | `rg dataforseo` ohne Treffer | neu: `src/lib/local-growth/providers/` (Schnittstelle, blockiert) |
| Programme im Arbeitsbereich | 15 Einträge, Local Growth nicht enthalten | `src/core/workspace/programs.ts` | bewusst nicht ergänzt (Produktliste = Owner-Entscheidung, E-LG-4) |
| Status-Registry | vorhanden | `src/product/implementation-status.ts` | Eintrag `local-growth-engine` = `preview`, nicht auf Plattform/Roadmap |
| Designsystem | Hard-Edge, Obsidian/Titanium/Security-Blue | `AGENTS.md`, `src/index.css` (`--color-obsidian`, `--color-titanium`, `--color-risk-*`) | gilt; Widerspruch zum Masterprompt (Bernstein, kein Blau) → E-LG-5 |
| Agenten-Skills | 10 `aios-*` Skills | `.claude/skills/` | 11 neue Local-Growth-Skills im selben Format |

Nicht geprüft (kein Zugriff in dieser Sitzung): Supabase-Live-Schema, Cloudflare, Stripe, Hostinger-VPS,
offene PRs anderer Agenten außer Branch-Namenssuche (`git ls-remote` ohne Treffer zu `local-growth`).
