# SYNC Produktpreise und KI-Kontingente — Entscheidungsvorlage
Stand 11.12.2026. Nur Planungsrechnung, keine freigegebenen Verkaufspreise, keine Checkout- oder Stripe-Änderung.

## Owner-Auftrag
Kostenloses Konto, einzeln nutzbare Produkte, branchenneutrales Dashboard und optionale Bündel. Größtes Paket soll 400–500 EUR tatsächliche monatliche KI-Providerkosten abdecken; Planung mit 500 EUR. Nicht als gemessenen persönlichen Verbrauch ausgeben: frühere Usage-Angaben (01.11.2026) belegen ein Extra-Usage-Limit von 280 EUR, zum damaligen Zeitpunkt 0 EUR genutzt; 1 Mio. Tokens/Tag ist ein konfiguriertes Limit, kein gemessener Monatsverbrauch. Keine API-Rechnungen oder belastbaren Monatsprofile verfügbar.

## Marktstichprobe (Abruf 11.12.2026)
| Anbieter | Beobachtung | Schlussfolgerung |
|---|---|---|
| HighLevel | Starter 97 USD, Unlimited 297 USD, Agency Pro 497 USD/Monat; weitere KI-/Telefon-/Kommunikationskosten möglich; CRM, Kalender, Social, Workflow | Vergleich für zentrale Betriebsoberfläche |
| Lovable | Gemeinsames Workspace-Kontingent für Builder, Hosting, App-KI, Connectors; Top-ups mit eigener Gültigkeit | Modellgewichtete Credits und Teamlimits |
| Replit | Monatscredits, Zusatzpacks, Nutzung nach Aufwand | Builder-Ausführung messbar begrenzen |
| Runway Dev | 0,01 USD/Credit; Gen-4.5 0,12 USD/Sekunde (Listenpreis) | Medien separat messen, keine ungewichteten Texttoken |
| ElevenLabs | Business 990 USD/Monat, 6 Mio. Credits; TTS und Agents getrennt prüfen | Voice-Minuten nicht mit TTS-Textzeichen verwechseln |

Primärquellen:
- https://www.gohighlevel.com/pricing
- https://help.gohighlevel.com/support/solutions/articles/155000006652-ai-product-pricing
- https://lovable.dev/pricing
- https://replit.com/pricing
- https://docs.dev.runwayml.com/guides/pricing/
- https://dev.runwayml.com/learn/ai-video-api-pricing
- https://elevenlabs.io/pricing
- https://platform.claude.com/docs/en/about-claude/pricing
- https://platform.claude.com/docs/en/about-claude/pricing?v=20261011
- https://platform.claude.com/docs/en/models/overview
- https://developers.openai.com/api/docs/pricing
Keine Gleichwertigkeit der Anbietercredits unterstellen; USD nicht ohne datierten Wechselkurs als EUR darstellen. Keine Anbieterwahl, Kostenfreigabe oder Nutzungszusage aus der Stichprobe ableiten.

## Preisentwurf
PR #2614 (offener Draft): kostenloses Konto, Einzelprodukte als Planungsangebote, nicht verkäuflich. Vorhandene Altpläne nicht ändern. Neue Bündel als zusätzliche Option, nicht Pflicht; enthaltene Module erst nach vollständiger Funktionsabnahme festlegen.
| Kalkulationsstufe | Monatspreis netto EUR | Inklusiv-Providerbudget EUR |
|---|---:|---:|
| Starter | 79 | 20 |
| Growth | 249 | 80 |
| Agency | 699 | 250 |
| Enterprise | 1498 | 500 |
Nicht als Änderung der Plan-Keys oder bestehender Kundenverträge verstehen. Namens-/SKU-/Plan-Zuordnung vor Verkaufsfreigabe abgleichen, da #2614 Einzelprodukte statt Legacy-Pläne für Neukunden vorsieht.
Enterprise bei voller Nutzung: 1498 - 500 KI - 100 Infrastruktur/Support - 100 Reserve - 37,45 Zahlungsgebühren (angenommene 2,5%) = 760,55 EUR Deckungsbeitrag (50,77%). Nicht Gewinn. Kostenannahmen ungemessen, Medien/Voice nicht doppelt zählen; Fixkosten, Support-Spitzen, Währungs-/Steuerrisiken, Rückerstattungen und Missbrauch separat validieren. Ziel 50% Deckungsbeitrag unter diesen Annahmen: mindestens (500+100+100)/(1-0,025-0,50) = 1473,69 EUR (auf Cent aufgerundet). Wenn fixe Kosten statt 200 EUR bei 300 EUR liegen: mindestens 1684,22 EUR. Jahresrabatte erst nach Vollverbrauchsstress.
Zusatzkontingente, nur Vorschlag (Budget EUR → Verkaufspreis EUR netto): 10→19; 25→39; 50→79; 100→149; 250→349; 500→699. Keine automatische Aufladung. Bei 500→699 bleiben vor sonstigen Kosten 181,525 EUR nach 2,5% Gebühren (~26%). Separater Mindestmargen-/Kostenaufschlagsbeschluss nötig. Kontingent ist Nutzungsberechtigung, kein auszahlbares Geld; Gültigkeit, Rückerstattung, Steuern, Kündigung, Rollover und Zahlungsbedingungen vor Checkout rechtlich/fachlich abnehmen.

## Rotation: Qualität und Datenklasse vor Preis
Bestehendes Konzept docs/architecture/free-token-agent-os.md, AI Gateway, model-prices.ts, providerCost.ts, cost-cap.ts, runAiTool und Runtime-Credits aus shared/pricing.ts weiterentwickeln. Kein zweiter Router/Preisbestand. Die aktuelle Einkaufspreis-SSoT enthält nur Anthropic-Raten mit Quellenstand Juni 2026; neue Modelle und weitere Provider müssen vor produktivem Einsatz mit exakten IDs, Cache-/Kontext-/Medienraten und Gültigkeit aktualisiert werden. Deno-Zwilling mittels bestehendem Generator prüfen.
Beispiel aktueller Anthropic-Listenraten in USD je 1 Mio. Tokens, keine Anbieterfreigabe: Haiku 5.5 ab 0,10 Input / 0,50 Output (Input bis 100k); Sonnet 5.5 2 / 10; Opus 5.5 4 / 20. Für 10.000 Input und 2.000 Output ohne Cache: 0,002 / 0,04 / 0,08 USD je Lauf. Synthetischer Mix 70% / 25% / 5% ergibt 0,0154 USD pro Lauf bzw. 15,40 USD je 1000 Läufe, statt 80 USD ausschließlich Opus. 80,75% rechnerische Differenz, keine real gemessene Einsparung oder Qualitätsgleichheit. Erneute Versuche, längerer Kontext, Tool-/Medienkosten und Fallbacks können sie verringern. Zielmetrik: Kosten pro korrekt abgeschlossenem Auftrag, nicht Tokenpreis allein.
- Deterministische Kalenderprüfung, CRM-Abfrage, Template-Textänderung, Berechnungen und Statuswechsel ohne LLM soweit möglich.
- Router wählt nur freigegebene, verfügbare, datenklassen-/residency-konforme Anbieter mit nachgewiesener Capability und Mindestqualität. Unbekannte Raten, veraltete Quoten oder fehlende Budgetreservierung blockieren kostenpflichtige Aufrufe. Keine Weitergabe vertraulicher Daten an freie Trainingsangebote, keine Konto-/Key-Rotation zum Umgehen von Limits. Lokale Inferenz ist nicht kostenlos; Hosting/GPU/Strom messen.
- Economy für Klassifikation/Extraktion/Standardtexte; Quality für Builder-/Tool-Aufgaben; Frontier für belegten Bedarf (komplexe Änderungen, anspruchsvolle Fehleranalyse). Maximal begrenzte Eskalation, kein Fallback bei unklarer Provider-Abrechnung ohne Reconciliation. Prompt-Caching (Mandanten-/Kontextgrenzen), kleine Übergaben, Dedupe und Wiederverwendung zulässiger Artefakte. Keine feste Einsparquote ohne Eval.
- Agenten: Plan einmal erstellen, unabhängige Schritte parallel ausführen, gemeinsame Dateien seriell, gemeinsamer Auftragskostendeckel über alle Agenten und Retries. Entwurfsbudget in Session-Übergabe; Tool-Calls nur mit Berechtigung und Budget. Preis-/Modellwechsel verändert keine Datenresidenz- oder Sicherheitsanforderungen.

## Wallet- und Billing-Vertrag (zu implementieren, nicht bestehender Live-Stand)
1. Gemessene Provider-Usage (Input, Output, Cache Write/Read, Bild, Video-Sekunden, Telefonie-Minuten, sonstige Laufzeit) pro Request/Modell/Produkt; vorhandenes tenant_cost_ledger als interne Kosten-Telemetrie, keine Rechnung; Duplikate und Simulationen nicht in echten Burn aufnehmen. Produktive Anbieterrechnungen abgleichen, FX und gültige Rating-Version serverseitig erfassen. Kunden-Credits aus bestehendem Runtime-Credits-Vertrag kalibrieren, keine Änderung an shared/pricing.ts ohne Entscheidung.
2. Tenant-/Plan-/Periodenbindung, getrennte inklusive und gekaufte Credit-Grants, verbrauchte und reservierte Kapazität. Keine unkontrollierte Direktänderung durch Client. Vor Provider-Call atomare Reservierung unter gemeinsamer Kosten-/Wallet-Transaktion oder beweisbar fail-closed Protokoll; tatsächliche Usage idempotent abrechnen. Nicht gesendet: freigeben; unklar: reserviert lassen und abgleichen; kein stiller negativer Saldo; bei Überschreitung Anbieterfehler/Nachlauf intern behandeln, keine ungefragte Kundenabbuchung. Bestehende cost_check_and_reserve/cost_writer_settle Semantik und offene Fehlerpfade überprüfen statt parallel Budget zu erfinden.
3. Dashboard: Restkontingent, reserviert, Verbrauch je Tool, nächster Reset, Preis-/Credit-Schätzung vor Auftrag, Warnung 75/90%, Hard Cap, Zusatzkauf nur ausdrücklich. CRM/Kalender/gespeicherte Projekte bei KI-Limit weiterhin zugänglich gemäß Entitlement. Rechenbeispiel 500 EUR/30 Tage = 16,67 EUR/Tag im Schnitt, keine starre Tagesquote.
4. Stripe: vorhandenen Checkout, Entitlement-Auflösung und Webhook-Verifikation erweitern. Einmal-Top-up nur nach bestätigter Zahlung, anhand unveränderlicher freigegebener SKU/Price-ID serverseitig zuordnen. Dedupe per Zahlung und Ereignis, atomare Grant-Buchung, Reconciliation bei verspäteten/ungeordneten Events. Rückerstattung/Dispute, abgelaufene Grants, mehrere Käufe und Planwechsel testen. Checkout-Redirect ist kein Zahlungsnachweis. Testmodus zuerst; keine Live-Produkte, Abos oder Preise ohne Freigabe.
5. Validierung: mindestens zwei isolierte Testmandanten, 40 parallele Budgetreservierungen, keine negativen Bestände, keine doppelte Credit-Gutschrift, Retry-/Timeout-/Provider-Abrechnungsfälle, monatlicher Reset, Periodenwechsel mit offenen Jobs, abweichende Währungen, Modellpreis-Versionierung, Rollback und Kundenreise. Messung von 30-Tage-Volumen (P50/P90/P95, volle Kontingentnutzung, Mix und Qualitätsquote) vor finalen SKUs. Kein pauschales Versprechen, dass beliebige Workloads einen Monat auskommen.

## Status
Marktstichprobe und wirtschaftlicher Entwurf gespeichert; keine Wallet-, Router- oder Stripe-Runtime implementiert. Kein Build oder End-to-End-Test in diesem Arbeitsschritt ausgeführt. REA-Subagent nicht gestartet; Work-Übergabe zuvor abgelehnt. WIP-Stopp weiterhin beachten. Freigabepflicht für Preise, Migrationen, Security, Merge/Deploy und kostenpflichtige Dienste.
