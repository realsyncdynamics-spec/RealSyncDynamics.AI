# SYNC Local Growth Engine — Datenquellen, Zugang, Kosten

Recherche 14.12.2026 per WebFetch. Preise ändern sich; vor Budget-Freigabe erneut prüfen.
„nicht verifiziert“ = keine Primärquelle gelesen.

| Quelle | Zweck | Zugang | Kosten / Limits | Beleg |
|---|---|---|---|---|
| DataForSEO Keywords Data (Google Ads Search Volume) | Suchvolumen, CPC, Wettbewerb | Login/Passwort (Basic Auth), serverseitig | 0,06 USD je Task (Standard-Queue, bis 1.000 Keywords), 0,09 USD Live; Pay-as-you-go; Mindesteinzahlung auf der Seite nicht genannt | https://dataforseo.com/pricing/keywords-data/google-ads |
| DataForSEO SERP API / Labs (Keyword Difficulty) | SERP, Local Pack, KD | wie oben | nicht verifiziert | — |
| Google Search Console API | Impressionen, Klicks, Indexierung eigener Seiten | OAuth, verifizierte Property | Search Analytics 1.200 QPM je Site/Nutzer; URL Inspection 2.000/Tag je Site; Preis auf der Limit-Seite nicht genannt | https://developers.google.com/webmaster-tools/limits |
| Bing Webmaster Tools API | Indexierung, Suchanfragen Bing | API-Key, verifizierte Site | nicht verifiziert | — |
| Google Ads API (Keyword Planner) | Suchvolumen-Spannen | Developer Token + Ads-Konto | nicht verifiziert; Zugang an Konto-Freigabe gebunden | — |
| OpenStreetMap / Overpass (öffentliche Instanz) | Strukturdaten, Anbieterdichte | ohne Key | Nutzungsregeln: kommerzielle Nutzung der Hauptinstanz „in fast allen Fällen“ gegen die Policy; eigener Server oder kommerzieller Anbieter nötig. Daten: ODbL (Namensnennung) | https://wiki.openstreetmap.org/wiki/Overpass_API |
| Wikidata | Orts-Stammdaten | ohne Key | CC0; Limits nicht verifiziert | — |

## Stand im Code

`providers/dataforseo.ts` ist **implementiert, nicht produktiv angebunden** (S-2): Requests nur über einen
injizierten Transport, getestet ausschließlich mit Mock-Transport. Keine Zugangsdaten, keine Edge Function.

Preistabelle `DATAFORSEO_DEFAULT_PRICES` (Reservierung vor dem Aufruf, **Annahme, nicht verifiziert**):
Keywords Data Live 0,09 USD je Request (Zeile oben). SERP-Preis ist hier nicht belegt → Default `null`;
SERP-Abfragen bleiben blockiert, bis ein verifizierter Preis konfiguriert ist. Abgerechnet wird mit dem
`cost` der Antwort; fehlt er, bleibt die Reservierung konservativ abgebucht (`reservation_fallback`).
Drossel-Default 5 s Abstand (12 Requests/Minute für Live-Endpunkte, vor Produktivnahme prüfen).

## Kostenregel im Code

`DataForSeoAdapter` fragt nichts ab ohne Budget (`maxUsdPerRun`, `maxUsdPerMonth` > 0 → sonst
`blocked_missing_budget`); Budget in USD, keine stille Währungsumrechnung. Rechenbeispiel (nur zur
Einordnung, kein Budgetvorschlag): 2.016 Kombinationen in Paketen zu 1.000 Keywords = 3 Tasks
≈ 0,18 USD (Standard) für Suchvolumen; SERP-Abfragen je Keyword/Gerät kommen hinzu (Preis nicht verifiziert).
