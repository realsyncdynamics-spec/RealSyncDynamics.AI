# SYNC Pages — Host-Migration (Option 2), Vorbereitung

Stand: 2026-12-08. Basis: `main` `69548d9ec8cea13eebfde2a4e4e54eefe1aed95d`.
Dieser Stand ist Vorbereitung. Er schaltet keine Domain um, löscht Netlify
nicht und verändert weder das Backend noch das Erscheinungsbild der Startseite.

## Entscheidung

| Komponente | Festlegung | In diesem Stand |
| --- | --- | --- |
| Hosting | Cloudflare Pages, Projekt `realsyncdynamics-ai` | belegt, siehe Deploy-Workflow |
| Repository | `realsyncdynamics-spec/RealSyncDynamics.AI` | ja |
| Builder-Einstieg | `/landingpage-builder` | vorhanden, unverändert |
| Arbeitsumgebung | `/build?kind=landing` | vorhanden, `kind=landing` ist eine Site-Fläche |
| Backend, Abrechnung, Governance | bestehendes Supabase, Stripe, Governance OS | nicht angefasst |
| Showroom-Quelle | nicht im zugänglichen Git | nicht portiert |
| DNS `landingpages.realsyncdynamicsai.de` | bleibt bis zur Abnahme bei Netlify | nicht geändert |

## Was dieser Zweig tut

`public/_redirects` enthält zwei exakte Host-Regeln. Sie leiten nur

`https://landingpages.realsyncdynamicsai.de/` und denselben Host ohne
Schrägstrich auf `/landingpage-builder` **desselben** Hosts um.

Die Regeln sind wirkungslos, solange die Subdomain nicht als Custom Domain
am Pages-Projekt hängt. `realsyncdynamicsai.de` und `www` sind nicht Teil
der Regeln. Es gibt kein `*`, damit `/build`, Rechtstexte und Assets auf
dem künftigen Host nicht mitgezogen werden.

Die Startseite (`LandingV3`, `landingV3Data.ts`) ist nicht geändert. Der
Katalog-CTA bleibt „Produktseite ansehen“ → `/landingpage-builder`.

## Kundenpfad, wie der Code ihn heute trägt

1. Startseite, Kachel SYNC Pages. Status **Preview** aus Registry
   `web-builder`. Link: `/landingpage-builder?source=landing-v3`.
2. Produktseite `ProductLanding`. Primärbutton „Landingpage erstellen“ →
   `/build?kind=landing&source=landingpage-builder`
   (`src/components/landing/products/productContent.ts`).
3. `/build` liest `kind`. `landing` und `website` bleiben im SiteOS-Studio.
   App-Arten (`web_app`, `dashboard`, `saas_app`) gehen in den Code-Builder
   (`src/features/build-studio/contract.ts`, `entry.ts`).
4. Ohne Sitzung leitet `BuildStudioPage` nach
   `/welcome?next=<Rückkehrpfad>` um. Der anonyme Bau in
   `src/features/siteos/buildSession.ts` wird von dieser Seite aus nicht
   erreicht.
5. Mit Sitzung, aber ohne freigeschaltetes `siteos.builder` (sobald die
   Entitlement-Quelle bereit ist): Aufwertungsfläche, kein Studio.
6. Beschreibung, mindestens 10 Zeichen: `startBuild`. Zuerst der anonyme
   SiteOS-Endpunkt. Antwort `not_deployed`: lokaler Rückfall im Browser.
   Der lokale Stand ist sichtbar und laut Code **nicht übernehmbar**.
7. Folgeanweisungen: `applyInstruction`, nur im Modus `server` über den
   Endpunkt, sonst lokal über `refineBlueprint`.
8. Veröffentlichen hängt an `siteos.publish`. Die Registry nennt den
   Publish-Controller gebaut und eigene Domain, DNS und Rollback als
   fehlend. Status bleibt Preview.

## Funktionsstand

| Fähigkeit | Stand | Beleg |
| --- | --- | --- |
| Produktseite und Einstieg ins Studio | vorhanden | Routen `/landingpage-builder`, `/build` |
| `kind=landing` bleibt SiteOS, nicht der App-Builder | vorhanden | `surfaceKindFor('landing') === 'site'` |
| Anmeldung vor dem Studio | vorhanden | Redirect auf `/welcome` |
| Entwurf aus einem Satz | Preview | `startBuild`; Server oder lokaler Rückfall |
| Folgeanweisung im Studio | Preview | `applyInstruction` |
| Entwurf am Konto nach Login | nur im Modus `server` | Claim verschiebt die serverseitige Sitzung; lokal nicht |
| Geteilte Vorschau-URL | nur wenn der Server eine liefert | lokaler Rückfall: keine |
| Veröffentlichung | Preview, tarifabhängig | `canPublishSite` |
| Eigene Domain, DNS, Rollback | nicht live | Registry `web-builder`; Drafts #2609, #2608, #2545 |
| Anfragen-Inbox, Löschfristen | nicht live | Drafts #2599, #2607, Migration nicht anwenden |
| 3D-Bühne im Builder | nicht live | Draft #2615 |
| Neun-Welten-Showroom in der Plattform | fehlt | Quell-Repo nicht auffindbar |
| KI-Medien, Plugins, Kalender, CRM, Shop | nicht als verfügbar belegt | keine Ende-zu-Ende-Anzeige in diesem Pfad |

`BUILD_STUDIO_LIMITS` in `contract.ts` sagt `persistence: 'none'` und
`deploy: 'not_authorised'`. Das ist der Vertragstest Builder-01, nicht die
Sitzungslogik in `buildSession.ts`. Die beiden Aussagen nicht vermischen
und den Vertrag in diesem Zweig nicht umdeuten.

## Showroom

Gemessen am 2026-12-08: `landingpages.realsyncdynamicsai.de` antwortet mit
`server: Netlify`, Site `realsync-3d-showcase.netlify.app`. Inhalt ist der
statische Showroom „3D-Landingpage-Vorlagen“ (neun Welten, Anfrage `#kontakt`).
`realsyncdynamics-spec/landingpage-3d-builder` existiert nicht. Unter dem
Konto gibt es kein anderes Repo mit diesem Showroom.

Der Showroom wird deshalb nicht in die Plattform kopiert. Netlify bleibt
bis zur dokumentierten Abnahme erreichbar. Nach der DNS-Umstellung zeigt
die Subdomain die bestehende Produktseite, nicht die neun Welten. Wer die
Welten behalten will, muss das Quell-Repository nachreichen. Ein Abtippen
der ausgelieferten, minifizierten Seite ist keine geeignete Quelle.

## Deploy-Pipeline

Produktionsweg des Frontends ist Cloudflare Pages, Projekt
`realsyncdynamics-ai`.

- `deploy-cloudflare-pages.yml` baut bei passenden Pfaden auch für Pull
  Requests. Ein Produktions-Upload aus Actions läuft nur von `main`, nur
  wenn die Repo-Variable `CLOUDFLARE_ACTIONS_DEPLOY=true` ist, und nur nach
  Freigabe in der Environment `production`. Bis dahin liefert die
  Git-Integration aus. Ein zweiter Actions-Prod-Deploy ist bewusst gesperrt.
- `deploy-frontend-production.yml` (VPS) ist stillgelegt (`if: false`).
- `cloudflare-domain-cutover.yml` bindet **nur** Apex und `www`. Es löscht
  dort GitHub-Pages-Records. Diesen Workflow nicht für die Subdomain
  starten.

Ein Merge, der `public/_redirects` ändert, kann über die Git-Integration
in Produktion gelangen. Die neue Regel ändert das Verhalten der Apex nicht.
Trotzdem: nicht mergen, bis diese Vorbereitung abgenommen ist.

## DNS-Umstellung (nicht ausführen)

Voraussetzungen: dieser Zweig ist abgenommen, der Pages-Build enthält die
Host-Regel, der Netlify-Showroom bleibt als Rückfall online.

Zuerst den bestehenden Record sichern: Typ, Ziel, TTL, Proxy-Status.
Am 2026-12-08 zeigte der Name auf `realsync-3d-showcase.netlify.app`
(`18.208.88.157`, `98.84.224.111`) und antwortete mit `server: Netlify`.
Ob die Zone in demselben Cloudflare-Konto liegt wie das Pages-Projekt, ist
damit nicht bewiesen. Apex und `www` hängen bereits am Projekt
`realsyncdynamics-ai`. Diese Subdomain nicht.

1. Custom Domain `landingpages.realsyncdynamicsai.de` an
   `realsyncdynamics-ai` binden. Dashboard oder
   `POST /accounts/:account/pages/projects/realsyncdynamics-ai/domains`
   mit `{"name":"landingpages.realsyncdynamicsai.de"}`.
   Liegt die Zone im Konto, legt Pages den Record selbst an. Nicht
   zusätzlich von Hand umschreiben. `cloudflare-domain-cutover.yml` nicht
   starten: es bindet nur Apex und `www` und löscht dort fremde Records.
2. Liegt die Zone nicht in dem Konto, nur diesen Namen auf das von Pages
   genannte Ziel stellen. MX, TXT und andere Namen nicht anfassen.
3. Prüfen, bevor Netlify als abgelöst gilt:
   - `curl -sI https://landingpages.realsyncdynamicsai.de/` zeigt nicht
     mehr `server: Netlify`.
   - Antwort ist `301` auf
     `https://landingpages.realsyncdynamicsai.de/landingpage-builder`.
   - Diese URL zeigt die Produktseite, inklusive „Landingpage erstellen“.
   - `https://realsyncdynamicsai.de/` bleibt die Startseite.
4. Die Netlify-Site erst löschen, wenn Schritt 3 stimmt und die Abnahme
   das ausdrücklich sagt.

## Rollback

1. Custom Domain am Pages-Projekt entfernen
   (`DELETE .../domains/landingpages.realsyncdynamicsai.de` oder Dashboard).
2. Den gesicherten DNS-Record exakt zurückschreiben, inklusive Proxy-Status.
   Ein proxied CNAME auf Netlify liefert oft kein gültiges Zertifikat;
   der gespeicherte Zustand ist maßgebend, nicht ein neu erfundener.
3. `curl -sI` muss wieder `server: Netlify` und den Showroom zeigen.
4. Die Host-Regel im Repo kann liegen bleiben. Ohne gebundene Domain tut
   sie nichts. Apex nicht anfassen und den Apex-Cutover nicht als Rollback
   starten.

## Offene Drafts, nicht duplizieren

#2599 Inbox, #2605 Veröffentlichungsspalten, #2607 Löschkonzept,
#2609 eigene Domain, #2615 3D-Bühne, #2608 und #2545 Rollback,
#2552 Version wiederherstellen, #2550 Puck-CSS. Keiner davon ist live.
Landing-Hotfiles der Startseite (#2573, #2458 und weitere) wurden nicht
editiert.

## Abnahmelücke

Es gibt keinen automatischen Test, der die neue Host-Regel prüft.
Typecheck sieht `_redirects` nicht. Der Actions-Workflow baut Pull
Requests, lädt sie aber nicht hoch. Eine Vorschau entsteht nur, wenn die
Cloudflare-Git-Integration für den Branch ein
`<branch>.realsyncdynamics-ai.pages.dev` ausliefert. Dort ist die Host-Regel
noch nicht beobachtbar, weil der Preview-Host nicht
`landingpages.realsyncdynamicsai.de` ist. Die Regel wird erst nach der
gesondert freigegebenen Domain-Bindung wirksam.
