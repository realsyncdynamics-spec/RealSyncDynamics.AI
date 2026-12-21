# SYNC Voice Self-Service — Wirtschaftlichkeitsberechnung (Entwurf)

**Stand:** 2026-12-21  
**Status:** Offen · **Freigabe erforderlich** — keine Stripe-Live-Preise, keine Checkout-Aktivierung  
**SSoT:** `shared/pricing.ts` → Einstieg **49 € / 100 Min.**; übrige Paketpreise absichtlich `null`

## Zweck

Prüfgrundlage für den Owner, ob der Einstiegstarif bei realistischen Providerkosten
tragfähig ist. **Keine** erfundenen Listenpreise für 250 / 500 / 1.000 / 2.500 /
5.000 Minuten oder das Zusatzpaket 250 Minuten.

## Verbindlicher Einstieg

| Feld | Wert |
|---|---|
| Monatlicher Listenpreis | 49 € |
| Inklusivminuten | 100 |
| Zusatzabrechnung | keine (bis gesondert freigegeben) |
| Checkout | gesperrt (`checkoutReady: false`) |

## Kostenannahmen (Methodik, keine Verkaufszusage)

Herkunft der Minutenkosten-Methodik: historische Sammlung in
`docs/pricing/voice-k5-kalkulation.md` (ElevenLabs / Twilio / Stripe-Quellen
Stand Nov. 2026). Werte unten sind **Annahmen zur Prüfung**, keine Garantie.

| Baustein | Annahme | Hinweis |
|---|---|---|
| Variable Kosten / Gesprächsminute | ~0,10 € (Basis) · ~0,12 € (Stress +20 %) | Provider STT/TTS + LLM + Telefonie |
| Fixkosten / Kunde / Monat | ~15–20 € | Nummer, Infra, Support-Anteil — zu bestätigen |
| Zahlungsabwicklung | ~1,5–3,5 % + Fix | Stripe EWR vs. Premium |

### Deckungsbeitrag nur Einstieg (100 Min., 49 €)

| Nutzung der Inklusivminuten | Variable Kosten @ 0,10 € | DB grob vor Fix/Stripe |
|---|---:|---:|
| 25 % (25 Min.) | 2,50 € | ~46,50 € |
| 50 % (50 Min.) | 5,00 € | ~44,00 € |
| 75 % (75 Min.) | 7,50 € | ~41,50 € |
| 100 % (100 Min.) | 10,00 € | ~39,00 € |
| Stress 100 % @ 0,12 € | 12,00 € | ~37,00 € |

Nach Abzug Fixkosten und Stripe sinkt der DB deutlich. **Owner muss
Mindestmarge und Support-Budget festlegen**, bevor Checkout freigegeben wird.

## Offene Freigaben

1. Listenpreise für Minutenstufen 250–5.000  
2. Preis Zusatzpaket 250 Min.  
3. Telefonie-E2E und Minuten-Enforcement Migration für neue Produkt-IDs  
4. Stripe-Testmodus Price-IDs (keine Live-Änderungen in diesem Lauf)  
5. Steuer-/USt-Darstellung (aktuell `PRICING_TAX_MODE` im Repo)

## Nicht enthalten

- Altverträge 89 / 199 / 349 € (bleiben historisch)  
- Gewinnversprechen oder SLAs  
- Automatische Aktivierung von `VOICE_CHECKOUT_ENABLED`  
