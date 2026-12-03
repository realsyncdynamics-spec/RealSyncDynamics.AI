# REA-Radar — Bericht 02.12.2026

Methode: `docs/rea/RADAR_METHODE.md`. Einstufung je Angabe: **belegt** (Primärquelle) ·
**Drittquelle** · **Annahme**. Recherche am 02.12.2026, Zeitraum seit dem Lauf vom 25.11.2026.
Preise vor Verwendung erneut prüfen.

## Kernaussage

Die wichtigste Veränderung kommt aus Regulierung und Plattform, nicht von den Buildern:
**Art. 50 Abs. 1 EU AI Act (Kennzeichnung von Chatbots) gilt seit 02.08.2026 ohne Aufschub**,
und im Code fehlt in WhatsApp- und Voice-Antworten ein ausdrücklicher KI-Hinweis (siehe Ist-Stand).
Gleichzeitig wird der Wettbewerb breiter: **HalloPetra hat WhatsApp in jede Stufe aufgenommen**,
fonio verkauft einen eigenen WhatsApp-Chatbot, und **STRATO** bietet einen KI-Telefonassistenten,
der Leistungen aus der Website lernt. „Assistent aus der Website“ ist damit kein
Alleinstellungsmerkmal mehr. Unser Vorsprung muss **eine Auftragskarte für Telefon + WhatsApp mit
Prüfpfad** sein, und dafür fehlt weiter die Telefonie.

Zwei Angaben aus dem Vorbericht sind zu korrigieren (Abschnitt C): Das „Verbot allgemeiner
KI-Chatbots“ gilt in der EU derzeit nicht, und die 1.000 freien Service-Nachrichten sind jetzt
**belegt** (vorher Drittquelle).

## Ist-Stand (aus dem Code, nur gelesen, Stand `origin/main` 02.12.2026)

| Baustein | Status | Quelle |
|---|---|---|
| Website-Check `/audit` | live | `src/App.tsx`, `supabase/functions/gdpr-audit` u. a. |
| Chat/WhatsApp/Telegram-Bots | `preview` (unverändert) | `implementation-status.ts` → `channel-bots` |
| Voice-Onboarding | `preview` (unverändert) | `voice-agent-onboarding` |
| Telefonie | `coming-soon` (unverändert) | `voice-telephony` |
| Preise | Add-on WhatsApp 99 €/Monat (nur Starter, 500 Gespräche); Add-on Voice 150 €/Monat zzgl. 0,25 €/Min. (Growth, 500 Min.) | `shared/pricing.ts` |
| KI-Hinweis im Kanal | Website-Widget hat `AIDisclosureNotice.tsx`; in `whatsapp-webhook/index.ts`, `bot-voice-webhook/index.ts` und `_shared/bots.ts` (`buildBotPrompt`) per `grep` **kein** ausdrücklicher Hinweis „Sie schreiben mit einem KI-Assistenten“ und keine Themenbegrenzung gefunden | `grep`, nicht durch Test belegt |

Seit 25.11. auf `main` gemergt: u. a. öffentlicher Assistent SYNC (#2439), Prod-Schreibjobs nur
nach Freigabe (#2336), SEO/Routing (#2460, #2482). Keine Änderung an Kanälen oder Telefonie.

## Beobachtungen

### A. KI-App-Builder

| Werkzeug | Was neu ist (seit 25.11. bzw. zuletzt verfügbar) | Einstufung | Muster für uns |
|---|---|---|---|
| Lovable | Profil in WIRED (18.11.2026): Lovable will Nutzern helfen, ihr **Geschäft zu betreiben** (Strategie, Website, Kundenbindung, Marketing), Start voraussichtlich 2027. Laut Lovable: ca. 80 % der Nutzer wollen Geld verdienen, ca. 35 % tun es. Series C 400 Mio. USD bei 13,3 Mrd. USD Bewertung | Drittquelle (WIRED über Aggregatoren) · Bewertung laut Lovable-News | Builder rücken **an den Betrieb heran**. Unser Schutz ist Branchentiefe (Handwerk, Telefon, Übergabe), nicht Software-Erzeugung |
| Replit | 06.11.2026: Agent prüft Störungen und Doku selbst und legt für Pro-Nutzer ein Support-Ticket mit Diagnosedaten an | belegt (Changelog) | **Support aus dem Produkt heraus**: Assistent meldet Fehlkonfiguration mit Kontext statt „Kontakt aufnehmen“ |
| Google AI Studio | Keine neue Primärquelle seit dem Vorbericht gefunden (letzter Stand I/O 05/2026) | — | — |
| Bolt | Keine Ankündigung im Zeitraum gefunden | — | — |

### B. Voice-Infrastruktur

| Anbieter | Neu bzw. bestätigt | Einstufung | Bedeutung |
|---|---|---|---|
| ElevenLabs Agents | 0,08 USD/Min. über Kontingent, Burst 0,16 USD; LLM separat; **keine eigene Telefoniegebühr**, Carrier zum Einkaufspreis | belegt (Preisseite) | Kostenbasis für AP 2 |
| ElevenLabs Agents | Changelog 17.11.2026: Werkzeug `whatsapp_send_image`, Filter nach WhatsApp-Nummer, `transfer_rules` für Weiterleitung an Menschen, Wissensdatenbank mit Website-Crawl („Discover now“) für alle; 02.11.: Standard-LLM für neue Agenten Gemini 3.5 Flash | belegt (Changelog) | Übergabe an Menschen und Website-Wissen sind **fertige Bausteine**; spricht für verwaltete Laufzeit statt Eigenbau |
| ElevenLabs Agents | EU-Datenresidenz: auf Preisseite nicht genannt | offen | vor Entscheidung klären (AVV, Region) |
| Vapi | 11.11.2026: „Agent Loop“ (Bewertung und Nachjustierung je Anruf) in Early Access, GA Anfang 2027; Plattform 0,05 USD/Min. zzgl. Durchreichung | Drittquelle | Muster „lernt aus jedem Anruf“ |
| Retell | 12.11.2026: nach eigener Angabe > 100 Mio. USD Jahresumsatzrate; DSGVO-AVV und EU-SCC im Self-Service | Drittquelle (Anbieterblog) | Markt für Voice-Agenten wächst schnell |
| Twilio | Keine neue Meldung zu ConversationRelay oder WhatsApp Calling im Zeitraum gefunden | — | — |

**Annahme (unverändert offen):** Bei 0,25 €/Min. bleibt nach ElevenLabs (0,08 USD/Min.), LLM und
Carrier-Kosten eine positive Marge. Fehlend: Carrier-Preis für deutsche Rufnummern, LLM-Kosten je
Minute, Wechselkurs.

### C. WhatsApp Business Platform

- **Korrektur Richtlinie:** Die EU-Kommission hat Meta am **09.06.2026** per einstweiliger Maßnahme
  verpflichtet, **allgemeine KI-Assistenten Dritter** wieder auf die Business-API zu lassen, bis das
  Kartellverfahren entschieden ist; Meta legt Rechtsmittel ein. *Belegt (Pressemitteilung
  EU-Kommission IP/26/1276) bzw. Drittquelle (Presse).* Metas eigene Seite für KI-Anbieter führt
  Deutschland und Österreich seit 13.05.2026 als gebührenfrei. *Belegt (Meta-Doku).*
  → Für uns ändert sich wenig: Ein **auf den Betrieb begrenztes** Sekretariat bleibt die sichere
  Auslegung, weil die EU-Lage vorläufig ist. Die Aussage „seit 15.01.2026 untersagt“ ist für die EU
  aber nicht mehr richtig.
- **Gebühren (belegt, Meta-Doku):** Seit 01.10.2026 werden Service-Nachrichten pro Nachricht zum
  Utility-Satz berechnet; **je Geschäftsnummer 1.000 Service-Nachrichten pro Monat frei**, ohne
  Übertrag. Utility-Nachrichten im offenen 24-Stunden-Fenster sind ebenfalls kostenpflichtig.
  Antworten auf Click-to-WhatsApp-Anzeigen sind bis zu 7 Tage frei. Deutscher Satz ca.
  0,0456 €/Nachricht: *Drittquelle*, EUR-Rate-Card prüfen.
- **Neu angekündigt (belegt):** Zum **01.01.2027** passt Meta die Sätze für Marketing, Utility,
  Authentifizierung und Service an; „für die meisten anderen Märkte steigen die Sätze“. Ob
  Deutschland betroffen ist, steht nur in der Rate-Card → vor Preisgesprächen prüfen.
- **Meta Business Agent** (Metas eigener KI-Agent): seit 01.08.2026 2,00 USD je Mio. Tokens, laut
  Meta ca. 4–5 Cent je Nachricht. *Belegt.* → Referenzpreis, gegen den sich ein Betrieb unsere
  Lösung rechnet.
- **WhatsApp Calling (belegt):** Vom Nutzer begonnene Anrufe sind **kostenlos**; vom Betrieb
  begonnene werden in 6-Sekunden-Takten berechnet. Mitschnitt und Transkription derzeit gratis,
  eigene Bepreisung angekündigt. Calling setzt laut Meta-Doku ein Messaging-Limit ≥ 2.000 voraus.
  → Ein Rückruf-Knopf in WhatsApp ist für den Betrieb günstig, wenn der Kunde anruft.

### D. Direkte Wettbewerber (DE/AT)

| Anbieter | Stand laut Anbieterseite (02.12.2026) | Einstufung | Bedeutung |
|---|---|---|---|
| HalloPetra | 7 Stufen von 149 €/150 Min. bis 2.599 €/8.000 Min.; **WhatsApp in jeder Stufe ohne Aufpreis**; 39 Integrationen u. a. Handwerkersoftware; monatlich kündbar. „Pausierbar“ steht **nicht** mehr auf der Preisseite | Anbieterangabe | Telefon + WhatsApp im Paket ist jetzt Marktstandard im Handwerk |
| fonio | Telefon: Solo 99 €/1.000 Min., Team 299 €/3.600 Min. (jährlich); **eigener WhatsApp-Chatbot** ab 67 €/300 Gespräche; Website-Inhalte als Wissen, selbstlernende Wissensbasis | Anbieterangabe | Kanäle werden getrennt verkauft → unsere **eine** Karte ist ein Unterschied |
| STRATO | „KI Telefonassistent“ fürs Handwerk: lernt Leistungen aus der Website, erkennt Notfälle (Wasserschaden, Heizungsausfall) und leitet weiter, Zusammenfassung per E-Mail, Kennzeichnung als digitaler Assistent; Preis auf der Seite nicht genannt | Anbieterangabe | **Massenhoster** treten in den Markt ein (IONOS mit ähnlichem Angebot laut Suchtreffer) |
| Zeeg | ab 49 €/250 Min., Paket M 199 €/1.550 Min., Terminbuchung getrennt | Drittquelle (meetergo, geprüft 16.11.) | Preisdruck im Einstieg |
| Famulor | 49–99 €/Monat für 100 Anrufe, Aufträge in Handwerkersoftware | Anbieterangabe | unverändert |
| Vokaro | keine auffindbare Quelle | offen | aus der Beobachtungsliste nehmen, falls auch nächster Lauf leer |

→ Unser Preispunkt (Add-on WhatsApp 99 €, Voice 150 € + 0,25 €/Min.) liegt **über** dem Einstieg der
Telefonanbieter (fonio 99 € inkl. 1.000 Min.). Das ist ein Befund, keine Preisempfehlung;
Preisänderungen brauchen Einzel-Freigabe.

### E. Regulierung (neu als Beobachtung)

- **Art. 50 Abs. 1 EU AI Act** (Hinweis an Personen, dass sie mit KI interagieren) gilt seit
  **02.08.2026**; der Digital Omnibus (VO (EU) 2026/1744) hat diese Pflicht **nicht** verschoben.
  Verschoben wurde nur Abs. 2 (maschinenlesbare Kennzeichnung) für Altsysteme; Datum in den
  Quellen uneinheitlich (02.12.2026 oder 02.02.2027). *Drittquelle (Kanzleien: Goodwin, Taylor
  Wessing, CMS); Wortlaut im Amtsblatt prüfen.*

## Vorschläge: drei Arbeitspakete (bewertet nach Methode)

| # | Arbeitspaket | Nutzen | Einf. | Monet. | Skal. | Umsetzb. | Gov. | Σ |
|---|---|---|---|---|---|---|---|---|
| 1 | **Eine Auftragskarte für Telefon + WhatsApp** (aus Vorbericht, jetzt Hauptunterschied zu fonio/HalloPetra): jede Anfrage wird eine Karte in „Mein Betrieb“ mit Rückrufnummer, Anliegen, Ort, Dringlichkeit, WhatsApp-Fotos | 3 | 3 | 2 | 3 | 2 | 3 | **16** |
| 2 | **Verwaltete Voice-Laufzeit: ADR + lokaler Spike** (ElevenLabs Agents vs. Twilio ConversationRelay vs. `apps/agent-runtime`). Aufgewertet: Übergabe (`transfer_rules`), Website-Crawl und WhatsApp-Werkzeuge sind beim Anbieter fertig | 3 | 2 | 3 | 3 | 3 | 2 | **16** |
| 3 | **KI-Hinweis und Themenbegrenzung in WhatsApp und Voice** (Art. 50 Abs. 1, Meta-Richtlinie): erste Antwort enthält Hinweis, Prompt begrenzt auf den Betrieb, Prüfpfad-Eintrag | 2 | 3 | 1 | 3 | 3 | 3 | **15** |

Zurückgestuft: **„Sekretariat aus der Website“** (Vorbericht 16 → jetzt 13). STRATO und fonio
bieten das Muster bereits, ElevenLabs liefert den Crawl als Baustein. Es bleibt Teil von AP 2
(Wissen aus der Website), aber kein eigenes Paket.

Weitere Kandidaten, nicht priorisiert: Notfallerkennung mit sofortiger Weiterleitung (Muster
STRATO), WhatsApp-Rückruf per Calling (für den Betrieb kostenlos, wenn der Kunde anruft),
Support-Ticket aus dem Produkt mit Diagnosedaten (Muster Replit), Partnerpaket für Agenturen.

### Arbeitspaket 1 — Auftragskarte (Top)

- **Bestand:** `whatsapp-webhook`, `bot-voice-webhook`, `/app/betrieb`, `features/governance/handoff`.
- **Umfang:** Gemeinsames Übergabe-Schema für alle Kanäle, Anzeige in „Mein Betrieb“, Status
  offen → erledigt, Eintrag im Prüfpfad; Bilder aus WhatsApp als Anhang.
- **Abnahme:** WhatsApp-Fixture erzeugt Karte; RLS-Test für Tenant-Isolation; Mandant nie aus dem
  Request-Body; Benachrichtigung an den Inhaber.
- **Freigabe nötig:** Migration (Einzel-Freigabe), Security-Review (`aios-security-audit`).

### Arbeitspaket 2 — ADR Voice-Laufzeit

- **Umfang:** Entscheidungsvorlage unter `docs/` (Kosten/Min. inkl. LLM und Carrier, Latenz,
  deutsche Rufnummern, EU-Datenresidenz, AVV, Übergabe an Menschen, Abhängigkeit) + lokaler Spike
  ohne Deploy; Margenrechnung gegen 0,25 €/Min. aus `shared/pricing.ts`.
- **Abnahme:** Vergleichstabelle mit Primärquellen, Empfehlung, offene Rechtsfragen; Telefonie-
  Status in `implementation-status.ts` bleibt `coming-soon`, bis produktiv verifiziert.
- **Freigabe nötig:** Testkonto oder kostenpflichtige Tests beim Anbieter (Einzel-Freigabe).

### Arbeitspaket 3 — KI-Hinweis und Themenbegrenzung

- **Bestand:** `AIDisclosureNotice.tsx` (Website), `_shared/bots.ts` (`buildBotPrompt`),
  `_shared/pdp/botmessage.ts`.
- **Umfang:** Erster Bot-Turn je Gespräch in WhatsApp und Voice trägt einen KI-Hinweis; System-Prompt
  begrenzt auf Leistungen, Termine, Übergabe des Betriebs; Hinweis wird im Prüfpfad vermerkt.
- **Abnahme:** Unit-Tests: erste Antwort enthält Hinweis, Folgeantworten nicht doppelt;
  themenfremde Anfrage → höfliche Ablehnung + Übergabeangebot. Kein neues Schema nötig (Annahme).
- **Freigabe nötig:** Wortlaut des Hinweises ist ein Rechtstext → Einzel-Freigabe Dominik;
  Security-Review, da Edge Function betroffen.

## Bewusst nicht verfolgt

- Eigener allgemeiner App-Builder oder „Geschäft betreiben“-Suite gegen Lovable: kein Vorteil im Handwerk.
- Allzweck-Chatbot auf WhatsApp: in der EU derzeit erlaubt, aber vorläufig und nicht unser Produkt.
- Preissenkung als Reaktion auf fonio/Zeeg: nur als Frage an Dominik, keine Änderung.

## Offene Fragen an Dominik

1. Freigabe für ein Testkonto bei einem Voice-Anbieter (AP 2, Kosten)? *(offen seit 25.11.)*
2. Welche Handwerkersoftware nutzen die ersten Zielkunden? *(offen seit 25.11.)*
3. Wortlaut des KI-Hinweises für WhatsApp und Telefon freigeben (AP 3, Rechtstext).
4. Soll die Preisstellung WhatsApp/Voice gegen fonio (99 € inkl. 1.000 Min.) und HalloPetra
   (WhatsApp inklusive) geprüft werden? (Preisentscheidung)

## Quellen

- Replit: [Changelog 06.11.2026](https://docs.replit.com/updates/2026/11/06/changelog)
- Lovable: [letsdatascience – Bericht zu WIRED 18.11.2026](https://letsdatascience.com/news/lovable-plans-tools-to-help-users-run-vibe-coded-businesses-b62cb960), [techbuzz.ai](https://techbuzz.ai/articles/lovable-pivots-from-vibe-coding-apps-to-business-automation), [Lovable News](https://lovable.dev/news)
- Google AI Studio: [I/O 2026](https://blog.google/innovation-and-ai/technology/developers-tools/google-ai-studio-io-2026/)
- ElevenLabs: [Preise Agents](https://elevenlabs.io/pricing/agents), [Changelog 17.11.2026](https://elevenlabs.io/docs/changelog/2026/11/17.md), [Changelog 02.11.2026](https://elevenlabs.io/docs/de/changelog/2026/11/2)
- Vapi/Retell: [Dupple – Vergleich](https://dupple.com/learn/vapi-vs-retell-ai), [Fora Soft](https://www.forasoft.com/blog/article/vapi-vs-retell-vs-custom), [Retell vs Vapi](https://www.retellai.com/comparison/retell-vs-vapi)
- Twilio: [WhatsApp Business Calling](https://www.twilio.com/docs/voice/whatsapp-business-calling)
- WhatsApp/Meta: [Pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing), [Service/Utility/Business Agent](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages/), [KI-Anbieter](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers), [Calling-Preise](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/pricing/), [Call Settings](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/call-settings/), [EU-Kommission IP/26/1276](https://europa.eu/newsroom/ecpc-failover/pdf/ip-26-1276_en.pdf), [The Next Web – Interim Order](https://thenextweb.com/news/eu-meta-whatsapp-ai-rivals-interim-order), [whautomate – Sätze DE](https://whautomate.com/whatsapp-business-api-pricing-germany)
- Wettbewerb: [HalloPetra Preise](https://hallopetra.de/preise), [fonio Preise](https://www.fonio.ai/de/preise), [STRATO – KI im Handwerk](https://www.strato.de/ki-agenten/ki-im-handwerk/), [IONOS Digital Guide](https://www.ionos.de/digitalguide/e-mail/e-mail-technik/ki-telefonassistent-handwerk/), [meetergo – Kostenvergleich](https://meetergo.com/blog/ki-telefonassistent-kosten), [Famulor Handwerk](https://www.famulor.io/de/industries/handwerker)
- AI Act: [Goodwin – Art. 50 in Kraft](https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force), [Taylor Wessing – Omnibus](https://www.taylorwessing.com/de/global-data-hub/2026/the-digital-omnibus-proposal/gdh---the-digital-omnibus-changes-to-the-ai-act), [CMS – Omnibus-Einigung](https://cms.law/en/esp/legal-updates/eu-ai-act-developments-key-political-agreement-on-the-digital-omnibus-on-ai-implementation-timeline-and-transparency-consultation)

## Verlauf

| Datum | Schwerpunkt | Vorgeschlagene Arbeitspakete |
|---|---|---|
| 25.11.2026 | Erstlauf: Builder, Voice, WhatsApp, Wettbewerb DE | Sekretariat aus Website · Auftragskarte · ADR Voice-Laufzeit |
| 02.12.2026 | Art. 50 AI Act, WhatsApp-Gebühren/EU-Maßnahme, Wettbewerb (WhatsApp inklusive, Massenhoster) | Auftragskarte · ADR Voice-Laufzeit · KI-Hinweis und Themenbegrenzung |
