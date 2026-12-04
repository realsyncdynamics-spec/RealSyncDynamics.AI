/**
 * Öffentliche Preisdarstellung — ein Schalter für Preispakete auf Public Pages.
 *
 * Entscheidung Owner 03.12.2026: Die Preispakete kommen vorerst komplett von
 * der Website. Die Preisstruktur wird anhand der Infrastruktur neu festgelegt.
 *
 * `false` blendet Paketkarten, Preis-Navigation und Preisfragen aus. Die Daten
 * in `shared/pricing.ts`, Stripe, Checkout und Entitlements bleiben unverändert;
 * bestehende Zugänge sind nicht betroffen. `true` erst nach Freigabe der neuen
 * Preisstruktur.
 *
 * Stand 03.12.2026: angebunden ist die Startseite v3 (`/`). Weitere Flächen
 * (`/pricing`, globale Navigation, JSON-LD in `index.html`, `public/llms.txt`)
 * folgen in eigenen Arbeitspaketen.
 */
export const PUBLIC_PRICING_VISIBLE: boolean = false;
