# Phase 1 — Bestandsaufnahme & Abhängigkeitsanalyse

**Stand:** 2026-12-21  
**Auftrag:** Master Implementation Order — Design & Infrastructure (syncai.grok.me → realsyncdynamicsai.de)  
**Branch:** `cursor/phase1-inventory-3f5c`  
**Status dieses Dokuments:** Verifiziert (Repo-/DNS-/Live-Scan) · **kein** Produktionsdeploy

> Status-Tags in diesem Dokument: **Verifiziert** · **Implementiert** · **Getestet** · **Offen** · **Blockiert** · **Freigabe erforderlich**

---

## 0. Kurzfazit

Die produktive Codebasis ist bereits das Monorepo
[`realsyncdynamics-spec/RealSyncDynamics.AI`](https://github.com/realsyncdynamics-spec/RealSyncDynamics.AI)
(Vite/React-SPA, Cloudflare Pages, Supabase EU). Parallel dazu existiert die
Design-/Marketing-Referenz [syncai.grok.me](https://syncai.grok.me/) (Sync.AI /
Webseite 499 €). **Kein Quellcodeexport von Grok Space ist im Repo auffindbar** —
die Übernahme muss als Neuimplementierung gegen die Live-Referenz erfolgen, in
die bestehende SPA integriert, ohne iFrame/Redirect.

Produktion auf der Hauptdomain bleibt **Freigabe erforderlich** (Owner).

---

## 1. Infrastruktur-Inventar (Verifiziert)

| Schicht | Befund | Status |
|---|---|---|
| **GitHub** | `realsyncdynamics-spec/RealSyncDynamics.AI`, public, Template, TypeScript, ~73k LOC-Größe, `main` @ `ca5796c` (Stand Abruf) | Verifiziert |
| **Offene PRs** | **174** offen (überwiegend Drafts: Security, Billing, DSR, Approvals, Factory) | Verifiziert |
| **Frontend-Live** | https://realsyncdynamicsai.de → Cloudflare Pages `realsyncdynamics-ai.pages.dev` (CNAME, proxied) | Verifiziert |
| **Startseite live** | `LandingV3` (`/`): „Ihre Website. Ihr KI-Empfang.“ · SYNC-Produktkatalog · Audit-Einstieg · Voice telefonisch „In Vorbereitung“ | Verifiziert |
| **Design-Referenz** | https://syncai.grok.me/ — Sync.AI, 499 € Webseite, rotierende Branchenkarten, WhatsApp 0176 40132161, Portfolio-Links | Verifiziert |
| **Supabase Prod** | Projekt `RealSyncDynamicsLive` (`ebljyceifhnlzhjfyxup`), Region `eu-central-1`, Status `ACTIVE_HEALTHY`, Postgres 17 | Verifiziert |
| **Supabase Staging** | `RealSyncDynamics-Staging`, `RealSync-Second-Brain-Staging`, `JOIN-Schulcampus-Development` — alle `INACTIVE` | Verifiziert |
| **Edge Functions** | 204 Verzeichnisse; Prod-Liste 191; Inventar `docs/EDGE_FUNCTIONS_INVENTORY.md` (155 AKTIV, 36 DEPLOYT-OHNE-CALLER, 13 REPO-ONLY) | Verifiziert |
| **Cloudflare DNS** | Apex + www → Pages; MX/SPF/DKIM Hostinger-Mail; diverse Subdomains (siehe §1.1) | Verifiziert |
| **Voice-Subdomain** | `voice.realsyncdynamicsai.de` → GitHub Pages (`realsyncdynamics-spec.github.io`) | Verifiziert |
| **Avatar** | `avatar.realsyncdynamicsai.de` → Cloudflare `100::` (proxied placeholder) | Verifiziert |
| **Hostinger-Spuren** | `search.*` / `mcp.*` A → `187.77.89.1`; Mail MX Hostinger; `search` kommentiert als SearXNG auf VPS `srv1622293` (Frankfurt) | Verifiziert (DNS) · VPS-API-Liste **Offen** (Hostinger MCP Timeout in diesem Lauf) |
| **Stripe** | Checkout/Webhook/Portal/Meter Edge Functions vorhanden; Voice-Checkout hinter Feature-Flags aus | Implementiert · Checkout Voice **Blockiert** (Flags) |
| **KI-Provider** | Cloud: Anthropic / Google / OpenAI über `ai-invoke` / `ai-gateway`; EU-lokal: Ollama-Pfad dokumentiert; Higgsfield/Avatar-Studio-Spuren im Frontend | Teilweise Verifiziert · Laufzeit eu_local **Offen** |

### 1.1 DNS-Subdomains (Verifiziert, Cloudflare-Zone)

| Name | Typ | Ziel | Hinweis |
|---|---|---|---|
| `realsyncdynamicsai.de` / `www` | CNAME | `realsyncdynamics-ai.pages.dev` | Prod-Frontend |
| `voice` | CNAME | GitHub Pages | Vertical Voice Agent Onboarding |
| `terminal` | CNAME | Cloudflare Tunnel | Claude-Code-/Terminal-Pfad |
| `landingpages` | CNAME | Netlify Showcase | 3D-Landingpages |
| `vorlagen-landingpage` | CNAME | GitHub Pages | Vorlagen |
| `avatar` | AAAA | `100::` | Placeholder |
| `search` / `mcp` | A | `187.77.89.1` | Hostinger VPS |
| Mail (`MX`, SPF, DKIM, autoconfig) | — | Hostinger Mail | **Nicht ändern ohne Freigabe** |

**Regel:** Keine produktiven DNS-/Mail-Änderungen ohne Owner-Freigabe.

---

## 2. Produktstruktur Ist vs. Auftrag

### 2.1 Vier Produktlinien (Auftrag) — Mapping auf Code

| Linie | Live-/Repo-Pfad | Status laut `implementation-status.ts` |
|---|---|---|
| 1. KI-Bots / Vertical Voice Agents | `/telefonassistent`, `/ki-bots`, `/phonebot/start`, `/voice/checkout/:offerId`, `voice.*./onboarding.html`, `/app/voice` | Onboarding **preview** · Telefonie **coming-soon** |
| 2. App Builder | `/app-builder`, `/build`, SiteOS | **preview** |
| 3. Governance OS | `/governance-os`, `/app`, `/app/dashboard` | **live** |
| 4. Claude Code Optimizer | `/claude-code-optimizer`, `/optimizer/*` | Scanner **preview**/teilweise · keine bestätigte Prod-Code-Korrektur |

### 2.2 Zusatzangebote — Zuordnung (Vorschlag, Freigabe erforderlich)

| Angebot | Zuordnung | Repo-Evidenz | Status |
|---|---|---|---|
| Digitale 3D-Zwillinge | Coming Soon „Digital Twins – Next Level 2027“ | `DigitalTwin2027Page.tsx` | Coming Soon / Marketing |
| Webseiten-Builder / Landingpage-Builder | SYNC Pages / SiteOS | `/landingpage-builder`, `/build`, `checkout-website-rebuild` | Preview |
| Bild-/Videogenerator / KI-Werbevideos | Creative Studio (P4) | Marketing + Higgsfield-Spuren | Offen / Coming Soon |
| Avatar Studio | Digitale Zwillinge / Creative | `avatar.realsyncdynamicsai.de`, `live-avatar` | Preview / Placeholder-DNS |
| CRM- und Dashboard-Builder | Dashboard / App Builder | Unified Dashboard Features | Teilweise Preview |

**AGENTS.md-Priorität (verbindlich im Repo):** P0 Governance-Kontrollschicht · P1 Landingpage-Builder · P2 Voice · P3 App Builder · P4 Creative Studio.

### 2.3 Sync.AI Webseitenangebot (Referenz syncai.grok.me)

| Position | Referenz | Repo-SSoT | Status |
|---|---|---|---|
| Individuelle Webseite einmalig **499 €** | syncai.grok.me | Nicht als Sync.AI-Produktpreis in `VOICE_STANDALONE`/`shared/pricing` kanonisiert; **499 €** existiert als Audit-Pro-Einmalkauf (Stripe Payment Link) | **Freigabe erforderlich** (Preis-/Produkt-Mapping) |
| Betreuung **49 €**/Monat | syncai.grok.me | Website-Maintenance-Agenten existieren; Monatspreis Sync.AI-Betreuung nicht als freigegebene SSoT bestätigt | **Freigabe erforderlich** |
| Werbevideos nach Vereinbarung | syncai.grok.me | Marketing-Copy | Offen |
| Branchenvorlagen + WhatsApp-Kontakt | syncai.grok.me | WhatsApp-Nummer in Referenz; Branchen-Routen im SPA | Teilweise Implementiert |
| Rotierende Webseitenpräsentation | syncai.grok.me „Acht Auftritte. Ein Kreis.“ | Live-SPA hat anderes Hero/Produkt-Rad (LandingV3) | Neuimplementierung **Offen** |

### 2.4 Voice-Tarife — Konflikt (Blockiert / Freigabe erforderlich)

| Quelle | Modell |
|---|---|
| **Masterauftrag** | Einstieg **49 € / 100 Min.**; Pakete 250 / 500 / 1.000 / 2.500 / 5.000 Min.; Zusatzpaket 250 Min.; Preise weiterer Pakete **nicht erfinden** |
| **Repo SSoT** (`shared/pricing.ts` → `VOICE_STANDALONE_OFFERS`, Founder 2026-12-13) | Starter **89 € / 300 Min.** · Professional **199 € / 1.000** · Kanzlei/Praxis **349 € / 1.200** · Fixpreis **ohne** Zusatzminuten |
| **Checkout** | `VOICE_CHECKOUT_ENABLED` + `VITE_VOICE_CHECKOUT_ENABLED` standardmäßig **aus** |
| **Telefonie** | Registry: coming-soon; Agent-Runtime-Deploy historisch fehlgeschlagen |

→ Preise/Claims nur nach Owner-Entscheid ändern (AGENTS.md). Bis dahin: bestehende SSoT nicht überschreiben.

---

## 3. Designsystem — Konflikt

| Regel | Inhalt |
|---|---|
| **Masterauftrag** | Weißer High-Gloss-Hintergrund, Security-Blau, 3D/Cinematic, SYNC-3D-Assistent |
| **AGENTS.md / CLAUDE.md** | Hard-Edge Obsidian/Titanium, **kein Blau** (Farbregel 26.11.2026); Startseite = LandingV3; recent commit `#2600` entfernt Blau/Cyan zugunsten App-Tokens |

**Entscheidung nötig (Freigabe erforderlich):** Designrichtung für den öffentlichen Auftritt (Sync.AI-Weiß/Blau vs. Repo-Farbregel). Empfehlung: Sync.AI-Look als **eigene Marketing-Skin/Route** (z. B. `/sync` oder Domain-Host-Switch) hinter Feature-Flag, ohne die Governance-App-Shell zu brechen — erst nach Owner-OK.

Grok Space: **kein iFrame, keine Weiterleitung** als Endzustand. Quellcode von Grok Space: **nicht im Repo** → visuelle/funktionale Neuimplementierung.

---

## 4. Dashboard-Navigation (Auftrag §8)

Ziel: einheitliches Kunden-Dashboard mit linker Navigation (Übersicht … Einstellungen).

**Ist:** Governance Browser Shell + Command Center (`/app/*`), Sync-Browser-Tabs, Unified Dashboard-Bausteine. Viele Nav-Punkte aus dem Auftrag existieren als Feature-Ordner oder Coming-Soon, aber **nicht** als eine kanonische, vollständige Sidebar laut Auftragsliste.

Regel bleibt: sichtbare Funktionen **live** oder klar **nicht verfügbar** — keine Schein-Erfolge (`implementation-status.ts`).

---

## 5. Provider-Architektur

| Provider | Repo | Nutzbarkeit |
|---|---|---|
| Anthropic / Claude | `ai-invoke`, Optimizer | Implementiert (Cloud-Pfad) |
| Google / Gemini | Gateway | Implementiert (Cloud-Pfad) |
| OpenAI | Gateway | Implementiert (Cloud-Pfad) |
| Ollama (eu_local) | dokumentiert, Residenz-Toggle | Laufzeit **Offen**/unbelegt |
| xAI / Grok | Grok Space = Design-Env | **Nicht** als Prod-API verifiziert |
| Cursor | Dev-Umgebung | Keine Prod-API |
| Higgsfield | Frontend-Spuren / Creative | **Offen** |

---

## 6. Sicherheit & Governance (verbindliche Repo-Regeln)

Bereits kodifiziert in `AGENTS.md` / Edge-Inventar / RLS:

- Mandantentrennung + RLS · keine Secrets im Frontend · Fail-closed Kill-Switch  
- Preise nur aus `shared/pricing.ts` · Claims nur aus `implementation-status.ts`  
- Keine destruktiven Migrationen / Prod-DNS / Merges mit Prod-Wirkung ohne Freigabe  
- Edge: 36 DEPLOYT-OHNE-CALLER = Prüfliste, **keine** Löschfreigabe  

Rechtliche Prüfpunkte bleiben dokumentiert (kein pauschaler „DSGVO-konform“-Claim).

---

## 7. Bekannte Blocker (Priorität)

| ID | Blocker | Phase | Status |
|---|---|---|---|
| B1 | Voice-Telefonie nicht produktiv; Runtime-Deploy-Pfad historisch rot | 2 | Blockiert |
| B2 | Voice-Checkout-Flags aus; Minuten-Migration ggf. ausstehend | 2 | Blockiert |
| B3 | Preis-Konflikt Masterauftrag 49€/100 vs. SSoT 89/300… | 2 | Freigabe erforderlich |
| B4 | Designregel „kein Blau“ vs. Sync.AI Security-Blau | 3 | Freigabe erforderlich |
| B5 | 174 offene Draft-PRs — Security/DSR/Billing-Stacks prüfen vor großen Landing-Merges | 1–5 | Offen |
| B6 | Grok-Space-Quellcode nicht exportiert | 3 | Verifiziert (Lücke) |
| B7 | Prod-Deploy Hauptdomain | 8 | Freigabe erforderlich |
| B8 | DNS/Mail unverändert lassen | 10 | Freigabe erforderlich für jede Änderung |

---

## 8. Implementierungsplan (nach Masterauftrag, angepasst an Ist)

| Phase | Inhalt | Voraussetzung | Status |
|---|---|---|---|
| **1** | Bestandsaufnahme (dieses Dokument) | — | **Verifiziert** / abgeschlossen als Draft |
| **2** | Voice-Agent: vorhandene Komponenten (`provision-voice-agent`, `bot-voice-*`, Onboarding, Checkout-Pfad) härten; Security-Drafts sichten | Owner-Entscheid Preise B3 | Offen / Blockiert bis Freigabe |
| **3** | Sync.AI-Design neu in SPA (kein iFrame); Produktnavigation; Branchenkarussell; 499€-Angebot nach Freigabe | B4 Design-Freigabe | Offen |
| **4** | Zentrales Dashboard-Nav + Builder-Flächen ehrlich verdrahten | Phase 3 Skin | Offen |
| **5** | Provider-Schicht, Mandanten, Abrechnung (bestehende Stripe/usage) | — | Teilweise Implementiert |
| **6** | Integration-/Security-Tests, Kundenreise | — | Offen |
| **7** | Cloudflare **Preview** (Pages Preview / Branch Deploy) | Build grün | Offen |
| **8** | Produktionsdeploy | **Ausdrückliche Owner-Freigabe** | Freigabe erforderlich |

---

## 9. Empfohlene nächste Entwicklungsarbeiten (ohne Prod-/DNS-Risiko)

1. **Owner-Freigaben einholen** für B3 (Voice-Preise) und B4 (Designrichtung).  
2. Branch-Arbeit: Sync.AI-Landing als isolierte Route/Skin hinter Flag, Assets aus Referenz nachbauen.  
3. Voice: Onboarding + Web-Kanal gegen bestehende Edge Functions testen; Telefonie erst nach Runtime-Deploy.  
4. Draft-PRs mit Security/RLS/DSR (`#2238`, `#2445`, …) vor Feature-Merges priorisieren.  
5. Preview-Deploy auf Cloudflare Pages **Branch**, nicht Apex.

---

## 10. Nachweisquellen (dieser Lauf)

- Live-Fetch: `https://syncai.grok.me/`, `https://realsyncdynamicsai.de/`  
- GitHub API: Repo-Metadaten, Open-PR-Count 174, Tree/README/AGENTS/ROADMAP  
- Cloudflare DNS MCP: Zone `realsyncdynamicsai.de`  
- Supabase MCP: `list_projects`  
- Repo-Dateien: `shared/pricing.ts`, `src/product/implementation-status.ts`, `docs/EDGE_FUNCTIONS_INVENTORY.md`, `wrangler.toml`, `docs/architecture/voice-agent-v0.1.md`  
- Notion-Kontext: B2B Voice Agent Master-Hub (Produktkonzept A→B→C)

**Nicht behauptet:** Laufzeit-Health aller Edge Functions, Ollama-Prod-Pfad, Hostinger-Container-Inventar im Detail, erfolgreicher Voice-End-to-End-Anruf.

---

## 11. Freigabe-Fragen an den Owner

1. Voice-Preise: Masterauftrag **49 €/100 Min.** oder Repo-SSoT **89/300 · 199/1000 · 349/1200**?  
2. Öffentliches Design: Sync.AI Weiß/Blau-Skin erlauben (Ausnahme zur „kein Blau“-Regel) — ja/nein, Scope (nur Marketing vs. gesamtes Produkt)?  
3. Sync.AI 499 € + 49 € Betreuung: als kanonische Produkte in `shared/pricing.ts` aufnehmen?  
4. Sofortige Phase-2/3-Entwicklungsarbeit auf Preview-Branch freigeben (ohne Apex-Deploy)?  
5. Welche der 174 Draft-PRs sind bewusst zurückgestellt vs. merge-kandidat?
