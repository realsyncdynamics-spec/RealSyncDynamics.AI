# Abnahmebericht — Phase 2 Preview (Pricing / Design / Triage)

**Branch:** `cursor/phase2-voice-pricing-design-3f5c`  
**Stand:** 2026-12-21  
**Deploy:** kein Apex · keine DNS · keine produktiven Stripe-Schalter · keine Migration angewendet

## Umgesetzt (Implementiert)

| Arbeitspaket | Nachweis |
|---|---|
| Voice-SSoT: Einstieg 49 € / 100 Min. | `shared/pricing.ts` → `VOICE_STANDALONE_OFFERS` |
| Größere Minutenpakete ohne erfundene Preise | `monthlyEur: null` → UI „Preis folgt“ |
| Zusatzpaket 250 Min. ohne Preis | `VOICE_STANDALONE_TOPUP.priceEur: null` |
| Altverträge geschützt | `LEGACY_VOICE_STANDALONE_OFFERS` + Webhook-Lookup |
| Webseite 499 € + Betreuung 49 € | `WEBSITE_PRODUCT_OFFERS` |
| Designrichtlinie Sync.AI | `docs/design/SYNC_AI_DESIGN_GUIDELINES.md`, `AGENTS.md` |
| Wirtschaftlichkeit Entwurf | `docs/pricing/voice-selfservice-wirtschaftlichkeit-2026-12-21.md` |
| PR-Triage P0–P4 | `docs/inventory/PR_TRIAGE_2026-12-21.md` |
| Pricing-Generator sync | `npm run sync:pricing` / `--check` |

## Getestet (dieser Lauf)

| Prüfung | Ergebnis |
|---|---|
| `node scripts/sync-shared-pricing.mjs --check` | synchron |
| `vitest run test/billing/voice-agent-checkout.test.ts` + `test/config/pricing-ssot.test.ts` | **69 passed** (lokal, 2026-12-21) |
| Voller Build / E2E / Cloudflare Preview-URL | **Offen** — nach Push CI + Pages Preview |

## Offen / Blockiert

| Thema | Status |
|---|---|
| Preise Minutenstufen 250–5.000 + Top-up | Freigabe erforderlich |
| Voice Checkout / Telefonie E2E | Blockiert (`checkoutReady: false`, Flags aus) |
| Additive Migration neue Produkt-IDs | Freigabe erforderlich (nicht angewendet) |
| Stripe-Test Price-IDs | Offen (kein Live) |
| Sync.AI Landing-Neuimplementierung (Phase 3 UI) | Offen — Guidelines + SSoT vorbereitet |
| Apex-Deploy | Freigabe erforderlich |

## Preview

Nach Push: Cloudflare Pages Preview für diesen Branch (Projekt `realsyncdynamics-ai`).  
Konkrete Preview-URL erscheint in den Pages-Checks des PRs — hier nicht erraten.

## Empfehlung an Owner

1. PR abnehmen (Draft)  
2. Pack-Preise freigeben oder bewusst „Preis folgt“ belassen  
3. Phase-3-Landing auf gleichem Preview-Branch oder Stack-PR  
4. #2701 als superseded schließen, sobald dieser PR die SSoT trägt  
