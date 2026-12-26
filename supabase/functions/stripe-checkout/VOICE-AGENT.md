# stripe-checkout/voice-agent

Checkout für das eigenständige Voice-Agent-Abo (Starter / Professional /
Kanzlei-Praxis, `VOICE_STANDALONE_OFFERS` in `shared/pricing.ts`).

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

1. Leistungsumfang und Minuten: erledigt (#2677, in Prod seit 14.12.2026).
2. Stripe-Produktbeschreibungen auf 300 / 1.000 / 1.200 Min. angleichen.
3. Edge-Secrets setzen: `STRIPE_PRICE_VOICE_STARTER`,
   `STRIPE_PRICE_VOICE_PROFESSIONAL`, `STRIPE_PRICE_VOICE_KANZLEI_PRAXIS`
   (monatliche EUR-Prices, Betrag = `monthlyEur`).
4. `stripe-checkout` deployen (Update eines bestehenden Slots, kein neuer).
5. Testkauf im Stripe-Testmodus, dann `VOICE_CHECKOUT_ENABLED=true` (Server)
   und `VITE_VOICE_CHECKOUT_ENABLED=true` (Pages-Build).
