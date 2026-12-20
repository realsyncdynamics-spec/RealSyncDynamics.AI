# RealSync Avatar Studio Worker (`avatar.realsyncdynamicsai.de`)

Versionierte Produktionsquelle für die eigenständige Studio-Arbeitsoberfläche (`avatar.realsyncdynamicsai.de`) und den Cloudflare Edge Worker (`realsync-avatar-studio`).

## Architektur & Sicherheitsmodell (Phase P0)

- **Kein flüchtiger In-Memory-Mandantenzustand**: Alle Projekt-, Avatar-, Medien- und Einwilligungsdaten werden ausschließlich über Supabase PostgREST und den privaten Storage-Bucket `avatar-studio-media` (`public = false`) persistiert (`supabase/migrations/20261220031500_digital_employee_avatar_persistence.sql`).
- **Echte JWT-Authentifizierung & serverseitiges Tenant-Binding**:
  - `verifySupabaseSession` validiert jedes `Authorization: Bearer <jwt>` gegen Supabase GoTrue (`/auth/v1/user`) und liest die verifizierten Mandantenmitgliedschaften aus `public.memberships` unter dem Benutzer-JWT (RLS).
  - Unauthentifizierte Zugriffe auf Mandanten-Endpunkte (`/api/projects`, `/api/avatars`, `/api/media`, `/api/governance/*`, `/api/grok/voice/register-clone-consent`) scheitern fail-closed mit `401 AUTH_REQUIRED`.
  - Mandantenübergreifende Zugriffe über `X-Tenant-Id`, `?tenant=` oder gefälschte `tenant_id` im JSON-Body werden mit `403 CROSS_TENANT_FORBIDDEN` abgewiesen.
  - Rollenprüfung: `viewer_auditor` darf lesen (`GET`), erhält bei Schreibzugriffen `403 INSUFFICIENT_ROLE` und bei Lösch-/Purge-Operationen `403 ADMIN_ROLE_REQUIRED`.
- **Fail-Closed bei ausstehender DB-Migration**: Meldet PostgREST `PGRST205` (Migration noch nicht produktiv ausgerollt), antwortet der Worker ehrlich mit `503 MIGRATION_PENDING` statt Daten im Arbeitsspeicher zu simulieren.
- **Studio-Anmeldedialog & SSO**: `public/index.html`, `public/js/state.js`, `public/js/app.js` und `public/js/spaceHub.js` enthalten den Anmeldedialog (`#modal-auth`, `#btn-auth-account`) sowie SSO-Token-Übernahme vom Hauptdashboard; offene Demo-Mandanten-Auswahlen wurden entfernt.
- **Kostenpflichtige TTS-Schranke**: Freie Synthese über `OPENAI_API_KEY` (`/api/tts/speak`) erfordert eine verifizierte Sitzung (`401 AUTH_REQUIRED_PAID_TTS`); öffentliche Live-Avatar-Presets und das Widget `/live-avatar.js` (inkl. Art.-50-EU-AI-Act-Kennzeichnung) bleiben für eingebettete Kundenwebseiten abrufbar.

## Lokale Prüfung & Deployment-Trennung

- Sicherheits- und Persistenztests (Vitest im Haupt-Repository):
  ```bash
  npx vitest run test/security/avatar-studio-worker-auth.test.ts
  ```
- Dry-Run-Bündelung prüfen (ohne Live-Deployment):
  ```bash
  cd workers/realsync-avatar-studio
  npx wrangler deploy --dry-run
  ```
- **Merge ≠ Deploy**: Für `workers/realsync-avatar-studio/**` existiert bewusst kein automatischer GitHub-Deploy-Workflow. Ein produktives `npx wrangler deploy` erfolgt ausschließlich separat nach ausgerollter P0-Datenbankmigration und ausdrücklicher Freigabe.
