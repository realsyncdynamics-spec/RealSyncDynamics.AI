# stripe-checkout/voice-agent

Checkout für das eigenständige Voice-Agent-Abo. Aktueller Neukundenkatalog: `VOICE_STANDALONE_OFFERS` in `shared/pricing.ts`. Alte Angebote bleiben ausschließlich für Altverträge im internen Lookup.

Läuft als Unterpfad der bestehenden Function `stripe-checkout`
(`POST /functions/v1/stripe-checkout/voice-agent`), weil auf dem
Supabase-Free-Plan kein neuer Function-Slot anlegbar ist (402
`function.max_count`; Entscheidung 14.12.2026). Code: `voice-agent.ts`,
Weiche am Anfang von `index.ts`.

Regeln: `../_shared/voice-agent-checkout.ts` · Freischaltung: `stripe-webhook`
(`syncVoiceAgentSubscription`) · Migrationen `20261118120000`, `20261213160000`.

## Ablauf

1. Kaufseite `/voice/checkout/:offerId` → `POST stripe-checkout/voice-agent { tenant_id, offer_id }`.
2. Server prüft: Schalter `VOICE_CHECKOUT_ENABLED`, Login, Rolle owner/admin,
   Angebot freigegeben, Stripe-Price passt zum SSoT-Betrag, kein aktives Voice-Abo.
3. Stripe-Checkout im Modus `subscription`, `metadata.product_type = voice_agent`.
4. `stripe-webhook`: Voice-Abos gehen **nicht** durch den Plan-Sync, sondern
   schreiben `entitlement_grants` (source `voice_subscription`) → `bots.voice`
   → `tenant_voice_agents` → `provision-voice-agent`.

## Stand und Aktivierung (jede Stufe braucht eine Freigabe des Eigentümers)

1. Versionierte Neukundenangebote stehen als Vorschau im Katalog (`checkoutReady: false`).
   Bestehende Stripe-Price-Secrets und historischen Produkte nicht umwidmen oder löschen.
2. Neue additive Migration mit sechs Sentinel-Produkten und Minuten-Entitlements
   vorbereiten und einzeln freigeben. Alte Migrationen und Altverträge unverändert.
3. Neue monatliche EUR-Prices im Testmodus, Betragsabgleich und versionierte
   Edge-Secrets (`voicePriceEnvName(offer.id)`). Keine Live-Prices in diesem PR.
4. Neukauf, Verlängerung, Erschöpfung, Fallback, Altvertrags-Webhook inklusive Kündigung,
   Wiederholung und verspätete Events in Staging testen.
5. Das Zusatzpaket ist separat: einmaliger Kauf, verifizierter Zahlungs-Webhook,
   idempotentes Zusatzguthaben, Erstattungen/Storno, Verbrauch über Monatsgrenzen,
   Bedingungen und Ablauf festlegen. Es ist derzeit ausschließlich eine Vorschau;
   kein Verkauf über den Abo-Checkout.
6. VVA, öffentliche Anzeigen und aktive Vertriebsunterlagen synchronisieren.
7. Erst nach Abnahme und separater Freigabe `checkoutReady` der sechs Angebote
   aktivieren; bestehende Schalter und Deploy-Regeln gelten weiterhin.
