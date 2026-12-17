# AI Business OS — WP0 Bestandsabgleich und WP1 Preview-Vertrag

Stand: 2026-12-12 · Auftrag: #2666 · Status: **Vorbereitung, keine produktive Integration**

## Bestätigter Ist-Bestand auf `main`
| Funktion | Bestehende Quelle | Wiederverwendung / offene Prüfung |
| --- | --- | --- |
| Kunden-Dashboard | `src/features/dashboard/DashboardView.tsx` | `TenantProvider`, `loadTenantStatus`, `dashboard_insights`, Command Center |
| KMU-Erfahrung | `src/features/smb/SmbDashboardView.tsx`, `src/config/smb-experience.ts` | bereits datengestützte Kacheln; maximal acht, branchenspezifische Erweiterungspunkte |
| Website/App Studio | `src/features/siteos/SiteOsDashboardView.tsx`, `src/features/unified-dashboard/UnifiedEinklangWorkspace.tsx` | vorhandene `/build?kind=website`-Integration; keine zweite Engine |
| Governance & Freigaben | `docs/SITEOS_ARCHITECTURE.md`, `docs/product/realsync-os-command-center.md` | Auth/RLS, Evidence/Provenance und Approval-Gates verbindlich |
| Produktverfügbarkeit | `src/product/implementation-status.ts` | keine Live-Claims aus dieser Vorlagen-Registry ableiten |
| Preise und Entitlements | `shared/pricing.ts` | strikt unverändert; jede Aktivierung separat serverseitig prüfen |

**Nicht verifiziert:** End-to-End-Abdeckung der Kundenprodukte, tatsächliche Datenquellen für Bestellungen/CRM/Termine, Speichertabelle für Dashboard-Manifeste und aktueller Produktionsstand aller Module. Vor WP3 inventarisieren.

## WP1 — jetzt als reine TypeScript-Konfiguration
`src/features/business-os/dashboardTemplates.ts` bietet die vier MVP-Branchen Handwerk, Gastronomie, Arztpraxis und Kanzlei mit **ausschließlich anzeigebezogenen** Kacheln und Vorschlagsnamen. Jede Kachel trägt `requires-integration`, damit kein fertiger Backend-Anschluss suggeriert wird. Arztpraxis und Kanzlei sind ausdrücklich sensible Domänen.

`createPreviewManifest` erstellt eine neue, vom Registry-Objekt getrennte synthetische Ansicht. `validatePreviewLayoutPatch` erlaubt nur Reihung und Teilmenge bekannter Widget-IDs. Unbekannte Felder (z. B. Rollen, Tenant, Code oder Ausführung) werden verworfen. Ein erfolgreicher Patch ist **keine Genehmigung** für Speichern, Publizieren oder externe Calls.

## WP2/WP3 Integrations-Gates
- Vor WP2 alle Zielrouten mit `src/App.tsx` und dem Dashboard-Shell abgleichen; keine neue öffentliche Route auf Verdacht.
- Preview mit synthetischen Testdaten; keine echten E-Mails, Kundenkontakte, Aufträge, Telefonate, Kalenderbuchungen oder Paid-Calls.
- WP3: persistente Speicherung nur nach Prüfung von Tabellen, RLS, Rollen und Versions-/Auditkontrakt. Keine neue Migration ohne Einzelfreigabe.
- AI-Patches niemals als SQL/JS oder Komponentencode ausführen. Widget-ID allein verleiht keine Berechtigung.
- Branche `arztpraxis` und `kanzlei`: keine Patienten-/Mandantendaten in der KI-Konfiguration verarbeiten.
- UI erst als eigenes, geprüftes Arbeitspaket anbinden, keine Umgehung von `/app/dashboard`, TenantProvider oder vorhandenen Produkt-Routen.

## Abnahme dieser Änderung
Nur neue Registry, Unit-Tests und dieses Dokument. **Nicht** enthalten: UI, Navigation, Datenbank, Edge Functions, KI-API, produktive Workflows, aktiviertes Branchen-Dashboard. `npm test` / CI noch auszuführen. Ohne grünen Head und Review nicht mergen oder deployen.
