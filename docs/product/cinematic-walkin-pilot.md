# SYNC Pages — Cinematic Walk-In in Draft #2643 (26.12.2026)

**Stand: lokal implementiert und geprüft, nicht gepusht oder veröffentlicht.**

## Basis und Wiederverwendung
- Existierender Draft #2643 `feat/landingpages-vorlagengalerie`: Remote-Head `0bcfa32f23768c32aac1c3dd911226cf65c580f0`.
- Aktueller main `ca5796c1fac559f066bad337ffb9f9b95bb9a48e`: 42 Commits seit dem gemeinsamen Vorfahren; lokal konfliktfrei gemergt (Merge-Commit `059c540`). Remote unverändert, weder Rebase noch Force-Push.
- Cinematic Web Builder `2c567f852da0136dffe5e32791c86deceab70c9c`: Originalquelle der Rennwerk-Visualisierungen und des tatsächlichen Studio-JSON-Exports.
- Keine neue Route, kein zweiter Builder, kein zweites Dashboard, keine Datenbank, kein Workflow, keine Provider-Calls. Der vorhandene `/landingpages → /build?kind=landing&vorlage=rennwerk → /builder/:slug` Pfad bleibt das Ziel.
- #2615 (3D-Bühne), #2536 (Effekt-Presets), #2625 (Hosting/Prompt-Vorschau) bleiben unverändert. Kein neuer Feature-PR wegen WIP-Stopp.

## Implementierung

1. Rennwerk Walk-In als zehnte Vorlage in der vorhandenen Galerie. Dynamische Anzahl, Carousel-Index und Barbershop-Filter. Bestehende neun Vorlagen unverändert.
2. Gemeinsames `applyGalleryPreset`: native SiteOS-Pipeline und eng begrenzter lokaler Studio-JSON-Import verwenden denselben Katalog. Keine ungeprüfte Übernahme von Client-HTML, URLs, Palette, Medien oder Herkunftsnachweisen.
3. Der vorhandene Hero-Block rendert für das erlaubte Rennwerk-Vorlagenmotiv drei Bilder mit szenenweiser Navigation, KI-Hinweis und Alt-Text. CSS-Scrollbewegung nur bei Browserunterstützung und ohne Reduced-Motion-Wunsch, statischer fallback ohne JavaScript. Keine zweite Rendering-Engine.
4. Native Puck-Canvas erhält dieselbe statische Layoutschicht. Der aktuelle redaktionelle Edit-Pfad bewahrt `galleryArtwork` und ignoriert unberechtigte neue Werte. Bereits vorhandene generierte Hero-Medien haben Vorrang. Auth, RLS, Freigaben, Formulare und Inbox-Optionen bleiben unverändert.
5. Lokaler Import erzeugt einen neuen Konzept-Blueprint, fünf HTML-Seiten, alle noindex, kein Kontaktformular oder echte Buchung. Die tatsächliche Galerie-/Builder-Route (nach Login) wird nicht als abgenommen gemeldet. Keine tenant-spezifische Medienfreigabe oder Veröffentlichung.

## Medien und Herkunft

Ursprung: private Projekt-Quelle `sync-ai-cinematic-web-builder` im oben angegebenen Commit, `demo/MEDIA.md`. Drei eigens KI-generierte, fiktive Motive. Keine echten Salonaufnahmen, fremden Logos, Musik oder MotionSites-Beispiele. Aus dem Originalbestand optimierte 1200×675-WebP für das bestehende eingebettete Galerie-Muster; die Galerie erhält zusätzlich ein kleines Cover. Jede Szene sichtbar gekennzeichnet. Die Bilder sind **Konzeptmedien aus dem Projektbestand**, keine neuen AI-Gateway-Evidence-Events eines Kundenmandanten. Keine erfundene Provider-Provenienz.

| Motiv | Original SHA-256 | eingebettetes WebP SHA-256 |
| --- | --- | --- |
| Außen | 1ff4381c6811dadfbef928ac8c27422f322cccd98447a9c884d4e9df68af9572 | 909a318f96a6ffff73637cda874654ce1b4b7ddd6ccd5221fdc0145582bc96c1 |
| Innen | dd950f431a6a99e0319d426fd68338e62c7a3052be67ddb73341496c0d03f06b | 2f96b7e9d1eebde209509d0e9313e518ff9b2f9c4231336f664fc1ff7c2d31ce |
| Handwerk | 3ba705cabbaf84b7335237abbbc5eb28b203d368e2439d1991955d184b918dc | df5144a2e3c1bf961df37b6db61d51e5749d57c02b0c7369a1b29f32fa5c71d7 |

Cover `public/gallery/rennwerk.webp`: `87f41a6dd2e2783c8a3745d45e3f6b7259555c6540162bd96c4682d6aef9853e`. Eingebettete Bilder insgesamt 209430 Bytes vor Base64-Codierung. Für reale Kunden eigene freigegebene Medien oder bestehende Governance-/AI-Gateway-Ausgabe einsetzen. Die bestehende Hero-Generierung unterstützt aktuell ein geprüftes Einzelbild; drei individuelle Provider-Szenen benötigen einen darauf aufbauenden, separat geprüften Medienvertrag. Kein neuer Generator installiert.

## Lokal nachprüfen

Node 24, keine zusätzlichen Pakete:

```sh
node --experimental-transform-types --test scripts/qa/siteos-cinematic-walkin.test.mjs
node --experimental-transform-types scripts/qa/siteos-cinematic-preview.mjs /pfad/rennwerk-studio-export.json /pfad/neuer-leerer-preview-ordner
```

Der zweite Befehl erzeugt lokale HTML-Dateien plus Blueprint. Zum Aufrufen aus dem Ausgabeordner `python -m http.server 8080 --bind 127.0.0.1` verwenden. Nicht veröffentlichen.

## Tatsächlich ausgeführte Nachweise

- 9/9 Node-Tests PASS. Standardpfad, Ablehnung nicht erlaubter Exporte, alle zehn Vorlagen, Sternfall nicht vertrauenswürdiger Medien, native Editor-Persistenzlogik, keine Formulare in der lokalen Konzeptvorschau, korrekte Bildpriorität.
- Separater Vorher/Nachher-Vergleich gegen den lokalen Merge-Stand: 10/10 Fälle (Standard plus neun bisherige Galerien) mit identischen Blueprint- und HTML-Hashes.
- Echter Studio-Export vom vorherigen Browserlauf verarbeitet: 5 Seiten, Blueprint-Hash `eebd8b3bebb773baf4a2115c8cb82328b0104a0b8a5ee804bbefaf47f05dd6b6`; native Analyse meldet `content.unresolved-placeholder` (Leistungsbeschreibungen).
- Cloud-Chrome: drei Bilder 1200px geladen, Szenenanker vor/zurück, Scroll-Animation aktiv, Desktop ohne Überlauf. 390px-Browser-Iframe (375px innerer Inhalt): alle drei Bilder nach Szenenwahl geladen, kein horizontaler Überlauf. Konzeptkontakt ohne Form und noindex.
- Originales Galerie-Modul im lokalen isolierten Browserharness: 10 Karten, Barbershop-Filter exakt Rennwerk, Detaildialog, Ziel `/build?kind=landing&vorlage=rennwerk`. Kein Aufruf eines echten Kunden-/Login-Vorgangs.
- `git diff --check` PASS. Full Vitest/Typecheck/SPA-Build/CI, authentifizierter `/build`-Workflow, Puck-UI-Save/Reload, Touch-Hardware und realer Reduced-Motion-Browsermodus **nicht ausgeführt**: Projektabhängigkeiten fehlen, Installationsverbot respektiert. Neue E2E-Fälle im vorhandenen Test ergänzt, nicht ausgeführt.
- Keine Deployments, API-Kosten, Produktivschritte oder GitHub-Änderungen.

## Freigabepfad
1. Patch gegen den bestehenden Draft #2643 nach normalem Merge von aktuellem main prüfen und nur diesen Branch pushen, wenn explizit freigegeben.
2. Vollständige CI + unabhängige Review; dann Vorschau über vorhandenen Anmeldepfad auswählen, editieren, speichern, erneut laden. Medien-/Rechteprüfung im bestehenden Prüfpfad.
3. Kundenbezogene Szenengenerierung und deren Nachweise erst nach ergänzter Medienvertrag-Prüfung; Veröffentlichung/Merge/Deploy getrennt freigeben. Kein zusätzlicher Feature-PR.
