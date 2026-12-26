# SYNC Local Growth Engine — Recht und Suchmaschinenrichtlinien (Prüfrahmen)

Kein Rechtsrat. Primärquellen gelesen am 14.12.2026; Umsetzung erst nach Owner-Prüfung (E-LG-2).

## Kontaktaufnahme zu Partnerbetrieben — § 7 UWG

Quelle: https://www.gesetze-im-internet.de/uwg_2004/__7.html

- Telefonwerbung gegenüber sonstigen Marktteilnehmern (Betrieben) braucht mindestens eine
  **mutmaßliche Einwilligung** (Abs. 2 Nr. 1); gegenüber Verbrauchern eine vorherige ausdrückliche.
- Werbung per **E-Mail**, Fax oder Anrufmaschine braucht eine **vorherige ausdrückliche Einwilligung**
  (Abs. 2 Nr. 2) — auch gegenüber Betrieben. Ausnahme Abs. 3 gilt nur für eigene Bestandskunden.
- Folge für das System: Partnerfinder recherchiert und bereitet vor; jede ausgehende Kontaktaufnahme
  läuft über ein Approval Gate mit dokumentierter Rechtsgrundlage (`lg_contact_permissions`).
  Öffentliche Kontaktdaten sind keine Einwilligung. Keine automatisierten Anrufe/Massen-Mails.
  Dass ein Betrieb Anzeigen schaltet, begründet allein keine mutmaßliche Einwilligung (Masterprompt).

## Google-Spam-Richtlinien

Quelle: https://developers.google.com/search/docs/essentials/spam-policies

- **Doorway abuse:** u. a. mehrere Domains/Seiten für einzelne Regionen/Städte, die Nutzer auf eine Seite leiten.
- **Scaled content abuse:** viele Seiten primär zur Ranking-Manipulation, u. a. per generativer KI ohne
  Mehrwert oder mehrere Sites, um das Ausmaß zu verbergen.
- Folge: keine Ortsseiten durch Namenstausch (`quality.ts` erkennt das als „hoch“), kein verschleiertes
  Netzwerk, Skalierung nur stufenweise (§27). Ähnlichkeitswerte sind Indikatoren, keine Konformität.

## Google Business Profile

Quelle: https://support.google.com/business/answer/13763036

- „Lead generation agents or companies“ sind **nicht berechtigt**. Reine Vermittlungs-Microsites
  erhalten kein Unternehmensprofil; keine fingierten Adressen oder Niederlassungen.

## DSGVO bei Lead-Weitergabe

Vor Weitergabe an Partner festlegen und auf der Microsite offenlegen: Verantwortlicher, Zweck,
Rechtsgrundlage, Empfänger(-kategorien), Umfang, Speicherfrist (Standard 180 Tage wie `site-inbox`),
Betroffenenrechte. Einwilligungen versioniert, ohne Vorauswahl. Beim Verkauf einer Microsite gehen
historische Lead-Daten nicht automatisch mit. Vermittlungscharakter muss auf der Seite erkennbar sein.

## Weitere Prüfpunkte (offen, E-LG-2)

DDG-Impressum je Microsite, TDDDG (Cookies/Consent), Barrierefreiheit (BFSG-Anwendbarkeit),
erlaubnispflichtige Tätigkeiten der Partner (Handwerksordnung Anlage A; Flags in `catalog.ts`
sind Prüfhinweise), EU AI Act (Kennzeichnung KI-Chat/Voice).
